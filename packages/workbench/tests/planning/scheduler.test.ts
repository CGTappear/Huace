import assert from "node:assert/strict";
import test from "node:test";
import { dependencyError, edgeId, newProject, newTask, readProject, type Project } from "../../src/pages/planning/model";
import { schedule, weeklyTasks, workCalendar } from "../../src/pages/planning/scheduler";

function example(): Project {
    return {
        ...newProject(), start: "2026-12-07",
        tasks: ["a", "b", "c"].map(id => ({ ...newTask(), id, title: id })),
        positions: { a: { x: 0, y: 0 }, b: { x: 10, y: 20 }, c: { x: 10, y: 40 } },
        edges: [{ source: "a", target: "b" }],
    };
}

test("FS waits for the next workday and ignores layout and annotations", () => {
    const project = example();
    project.holidays = ["2026-12-08"];
    const result = schedule(project);
    assert.equal(result.dates.get("a")?.end, "2026-12-07");
    assert.equal(result.dates.get("b")?.start, "2026-12-09");
    assert.equal(result.finish, "2026-12-09");
    assert.deepEqual(result.critical, new Set(["b", "a"]));
    assert.deepEqual(result.criticalEdges, new Set([edgeId(project.edges[0])]));
    project.positions.a = { x: -5000, y: 320 };
    project.annotations.push({ kind: "note", id: "note", text: "调研", position: { x: 0, y: 0 } });
    assert.deepEqual(schedule(project), result);
    project.tasks[0].estimate = 4;
    assert.equal(schedule(project).dates.get("b")?.start, "2026-12-14");
});

test("working day shifts and counts agree in both directions across holidays", () => {
    const calendar = workCalendar({ workdays: [1, 2, 3, 4, 5], holidays: ["2026-12-07", "2026-12-08", "2026-12-14"] });
    const monday = "2026-11-30";
    const end = calendar.shift(monday, 10);
    assert.equal(end, "2026-12-17");
    assert.equal(calendar.shift(end, -10), monday);
    assert.equal(calendar.count(monday, end), 11);
});

test("locked dates are preserved and identify dependency and due-date conflicts", () => {
    const project = example();
    project.tasks[0].estimate = 4;
    Object.assign(project.tasks[1], { estimate: 2, pinnedStart: "2026-12-08", pinnedEnd: "2026-12-09", due: "2026-12-08" });
    const result = schedule(project);
    assert.equal(result.dates.get("b")?.start, "2026-12-08");
    assert.equal(result.dates.get("b")?.end, "2026-12-09");
    assert.equal(result.dates.get("b")?.conflicts.length, 2);
    assert.ok(result.conflictingEdges.has(edgeId(project.edges[0])));
});

test("dependencies reject missing tasks, self links, duplicates and transitive cycles", () => {
    const { tasks, edges } = example();
    edges.push({ source: "b", target: "c" });
    for (const edge of [
        { source: "x", target: "a" }, { source: "a", target: "a" },
        { source: "a", target: "b" }, { source: "c", target: "a" },
    ]) assert.ok(dependencyError(tasks, edges, edge));
    assert.equal(dependencyError(tasks, edges, { source: "a", target: "c" }), undefined);
    assert.throws(() => readProject({ ...example(), edges: [...edges, { source: "c", target: "a" }] }), /循环依赖/);
});

test("weekly tasks surface overdue and unlocked work and omit completed tasks", () => {
    const project = example();
    project.tasks[0].status = "done";
    project.tasks[1].due = "2026-12-06";
    const week = weeklyTasks(project, schedule(project), "2026-12-08");
    assert.ok(!week.some(item => item.task.id === "a"));
    assert.deepEqual(week.find(item => item.task.id === "b")?.labels, ["应开始", "逾期", "已解锁"]);
    assert.equal(week.find(item => item.task.id === "b")?.day, "2026-12-08");
    assert.deepEqual(readProject(JSON.parse(JSON.stringify(project))), project);
});

test("a zero-duration milestone occupies its date and the next task skips the weekend", () => {
    const project = example();
    project.start = "2026-12-11";
    project.tasks[0].estimate = 0;
    const result = schedule(project);
    assert.equal(result.dates.get("a")?.start, "2026-12-11");
    assert.equal(result.dates.get("a")?.end, "2026-12-11");
    assert.equal(result.dates.get("b")?.start, "2026-12-14");
});

test("work scheduled on Sunday is included only when it falls inside the configured week", () => {
    const project = example();
    project.start = "2026-12-06";
    project.workdays = [0, 1, 2, 3, 4, 5];
    project.tasks = project.tasks.slice(0, 1);
    project.edges = [];
    const result = schedule(project);
    assert.deepEqual(weeklyTasks(project, result, "2026-12-06"), [{
        task: project.tasks[0], due: "2026-12-06", day: "2026-12-06", labels: ["应开始", "应完成"],
    }]);
    assert.equal(weeklyTasks({ ...project, weekStart: 0 }, result, "2026-12-07")[0].day, "2026-12-06");
    assert.deepEqual(weeklyTasks(project, result, "2026-12-07")[0].labels, ["逾期"]);
});

test("dependency types constrain the correct endpoints using the project work calendar", () => {
    const project = example();
    project.start = "2026-12-09";
    project.holidays = ["2026-12-11"];
    project.tasks[0].estimate = 3; // Wed, Thu, then Mon after the holiday and weekend.
    project.tasks[1].estimate = 2;
    const cases = [
        { type: "FS", lag: 0, start: "2026-12-15", end: "2026-12-16", endpoint: "start", limit: "2026-12-15" },
        { type: "FS", lag: -1, start: "2026-12-14", end: "2026-12-15", endpoint: "start", limit: "2026-12-14" },
        { type: "SS", lag: 2, start: "2026-12-14", end: "2026-12-15", endpoint: "start", limit: "2026-12-14" },
        { type: "FF", lag: 1, start: "2026-12-14", end: "2026-12-15", endpoint: "end", limit: "2026-12-15" },
        { type: "SF", lag: 3, start: "2026-12-14", end: "2026-12-15", endpoint: "end", limit: "2026-12-15" },
    ] as const;
    for (const { type, lag, start, end, endpoint, limit } of cases) {
        project.edges = [{ source: "a", target: "b", type, lag }];
        const result = schedule(project);
        assert.equal(result.dates.get("b")?.start, start, type);
        assert.equal(result.dates.get("b")?.end, end, type);
        assert.deepEqual(result.constraints.get(edgeId(project.edges[0])), { date: limit, target: endpoint }, type);
        assert.ok(result.criticalEdges.has(edgeId(project.edges[0])), type);
    }
});

test("finish constraints check the locked finish independently of the locked start", () => {
    const project = example();
    project.tasks[0].estimate = 4;
    Object.assign(project.tasks[1], { pinnedStart: "2026-12-08", pinnedEnd: "2026-12-09", estimate: 2 });
    project.edges = [{ source: "a", target: "b", type: "FF" }];
    const result = schedule(project);
    assert.ok(result.conflictingEdges.has(edgeId(project.edges[0])));
    assert.match(result.dates.get("b")!.conflicts[0], /FF 要求完成不早于 2026-12-10/);
    assert.equal(result.dates.get("b")!.end, "2026-12-09");
});

test("old records stay valid and WBS hierarchy does not create schedule dependencies", () => {
    const legacy = example();
    const project = readProject(JSON.parse(JSON.stringify(legacy)));
    assert.equal(project.edges[0].type, undefined);
    assert.equal(schedule(project).dates.get("b")?.start, "2026-12-08");
    project.tasks[1].parentId = "a";
    project.tasks[1].wbs = "1.2";
    project.tasks[1].department = "测试";
    project.tasks[1].progress = 20;
    project.edges[0].type = "SS";
    project.edges[0].lag = 1;
    const plan = schedule(project);
    project.edges[0].color = "teal";
    assert.deepEqual(readProject(JSON.parse(JSON.stringify(project))), project);
    assert.deepEqual(schedule(project), plan);
    project.edges = [];
    assert.equal(schedule(project).dates.get("b")?.start, project.start);
    project.tasks[0].parentId = "b";
    assert.throws(() => readProject(project), /父级关系不能形成循环/);
});
