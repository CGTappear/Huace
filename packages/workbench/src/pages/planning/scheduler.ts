import { edgeId, type Project } from "./model";

const DAY = 86_400_000;
const toDay = (date: string) => Date.parse(date + "T00:00:00Z") / DAY;
function toDate(day: number) {
    const date = new Date(day * DAY);
    if (!(date.getUTCFullYear() >= 0 && date.getUTCFullYear() <= 9999)) throw new Error("排期超出可用的日期范围。");
    return date.toISOString().slice(0, 10);
}

export const addDays = (date: string, days: number) => toDate(toDay(date) + days);
export const dayDistance = (from: string, to: string) => toDay(to) - toDay(from);
export const weekday = (date: string) => new Date(toDay(date) * DAY).getUTCDay();

export function workCalendar(project: Pick<Project, "workdays" | "holidays">) {
    const weekdays = new Set(project.workdays);
    if (!weekdays.size) throw new Error("工作日历至少需要一个工作日。");
    const holidays = [...new Set(project.holidays.map(toDay))].sort((a, b) => a - b);
    const isWorkday = (day: number) => weekdays.has(new Date(day * DAY).getUTCDay());
    const holidaySet = new Set(holidays);
    const working = (day: number) => isWorkday(day) && !holidaySet.has(day);

    function shift(date: string, days: number) {
        let day = toDay(date);
        const direction = days < 0 ? -1 : 1;
        while (!working(day)) day += direction;
        let left = Math.abs(days);
        const weeks = Math.floor(Math.max(0, left - 1) / weekdays.size);
        const end = day + direction * weeks * 7;
        left -= weeks * weekdays.size;
        toDate(end);
        for (const holiday of holidays) {
            const distance = (holiday - day) * direction;
            if (distance > 0 && distance <= weeks * 7 && isWorkday(holiday)) left++;
        }
        day = end;
        while (left > 0) {
            day += direction;
            toDate(day);
            if (working(day)) left--;
        }
        return toDate(day);
    }
    function count(start: string, end: string) {
        const first = toDay(start);
        const last = toDay(end);
        const length = last - first + 1;
        if (length <= 0) return 0;
        const weeks = Math.floor(length / 7);
        let count = weeks * weekdays.size;
        for (let day = first + weeks * 7; day <= last; day++) if (isWorkday(day)) count++;
        for (const holiday of holidays) if (holiday >= first && holiday <= last && isWorkday(holiday)) count--;
        return count;
    }
    return { shift, count, isWorking: (date: string) => working(toDay(date)) };
}

export function schedule(project: Pick<Project, "tasks" | "edges" | "start" | "workdays" | "holidays">) {
    const calendar = workCalendar(project);
    const tasks = new Map(project.tasks.map(task => [task.id, task]));
    const incoming = new Map(project.tasks.map(task => [task.id, [] as string[]]));
    const outgoing = new Map(project.tasks.map(task => [task.id, [] as string[]]));
    for (const { source, target } of project.edges) {
        incoming.get(target)!.push(source);
        outgoing.get(source)!.push(target);
    }
    const remaining = new Map([...incoming].map(([id, sources]) => [id, sources.length]));
    const queue = project.tasks.filter(task => !remaining.get(task.id)).map(task => task.id);
    const dates = new Map<string, { start: string; end: string; conflicts: string[]; driving: string[] }>();
    const conflictingEdges = new Set<string>();
    let finish = "";
    const projectStart = calendar.shift(project.start, 0);
    for (const id of queue) {
        const task = tasks.get(id)!;
        const offsets = Math.max(0, task.estimate - 1);
        const prerequisites = incoming.get(id)!.map(source => ({
            source, date: calendar.shift(addDays(dates.get(source)!.end, 1), 0),
        }));
        const earliest = prerequisites.reduce((latest, item) => item.date > latest ? item.date : latest, projectStart);
        const start = task.pinnedStart ?? (task.pinnedEnd && offsets ? calendar.shift(task.pinnedEnd, -offsets) : task.pinnedEnd) ?? earliest;
        const end = task.pinnedEnd ?? (offsets ? calendar.shift(start, offsets) : start);
        const conflicts: string[] = [];
        for (const dependency of prerequisites) {
            if (start >= dependency.date) continue;
            conflictingEdges.add(edgeId({ source: dependency.source, target: id }));
            conflicts.push(`早于前置任务「${tasks.get(dependency.source)!.title}」允许的开始日`);
        }
        if (start < projectStart) conflicts.push("早于项目开始日");
        if (end < start) conflicts.push("结束日早于开始日");
        if (task.due && end > task.due) conflicts.push("晚于截止日");
        if (!calendar.isWorking(start) || !calendar.isWorking(end)) conflicts.push("锁定日期落在非工作日");
        const driving = prerequisites.filter(item => item.date === start).map(item => item.source);
        dates.set(id, { start, end, conflicts, driving });
        if (end > finish) finish = end;
        for (const target of outgoing.get(id)!) {
            const count = remaining.get(target)! - 1;
            remaining.set(target, count);
            if (!count) queue.push(target);
        }
    }

    if (dates.size !== tasks.size) throw new Error("项目包含循环依赖。");

    const critical = new Set<string>();
    const criticalEdges = new Set<string>();
    const longest = [...dates].filter(([, date]) => date.end === finish).map(([id]) => id);
    for (const id of longest) {
        if (critical.has(id)) continue;
        critical.add(id);
        for (const source of dates.get(id)!.driving) {
            criticalEdges.add(edgeId({ source, target: id }));
            longest.push(source);
        }
    }
    return { dates, finish, critical, criticalEdges, conflictingEdges };
}

export function weeklyTasks(project: Project, plan: ReturnType<typeof schedule>, today: string) {
    const start = addDays(today, -((weekday(today) - project.weekStart + 7) % 7));
    const end = addDays(start, 6);
    const tasks = new Map(project.tasks.map(task => [task.id, task]));
    const predecessors = new Map<string, string[]>();
    for (const edge of project.edges) {
        const sources = predecessors.get(edge.target) ?? [];
        sources.push(edge.source);
        predecessors.set(edge.target, sources);
    }
    const rank = { high: 0, normal: 1, low: 2 };
    return project.tasks.flatMap(task => {
        if (task.status === "done") return [];
        const date = plan.dates.get(task.id)!;
        const due = task.due ?? date.end;
        const sources = predecessors.get(task.id) ?? [];
        const reasons = [
            { label: "应开始", day: date.start },
            { label: "应完成", day: due },
            ...(due < today ? [{ label: "逾期", day: today }] : []),
            ...(sources.length && sources.every(id => tasks.get(id)?.status === "done") ? [{ label: "已解锁", day: today }] : []),
        ].filter(reason => reason.day >= start && reason.day <= end);
        return reasons.length ? [{ task, due, day: reasons.map(reason => reason.day).sort()[0], labels: reasons.map(reason => reason.label) }] : [];
    }).sort((a, b) => a.day.localeCompare(b.day) || rank[a.task.priority] - rank[b.task.priority] ||
        a.due.localeCompare(b.due) || Number(plan.critical.has(b.task.id)) - Number(plan.critical.has(a.task.id)));
}
