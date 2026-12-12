import { z } from "zod";

const date = z.string().date();
const point = z.object({ x: z.number().finite(), y: z.number().finite() });
export const statuses = { todo: "待办", active: "进行中", done: "已完成", blocked: "阻塞" } as const;
export const priorities = { high: "高", normal: "中", low: "低" } as const;

export const taskKinds = { stage: "阶段", package: "工作包", task: "任务", milestone: "里程碑" } as const;
export const dependencyKinds = {
    FS: { name: "完成后开始", source: "end", target: "start" },
    SS: { name: "开始后开始", source: "start", target: "start" },
    FF: { name: "完成后完成", source: "end", target: "end" },
    SF: { name: "开始后完成", source: "start", target: "end" },
} as const;
export type DependencyKind = keyof typeof dependencyKinds;

const task = z.object({
    id: z.string().min(1),
    title: z.string(),
    status: z.enum(["todo", "active", "done", "blocked"]),
    assignee: z.string(),
    estimate: z.number().int().nonnegative().safe(),
    pinnedStart: date.optional(),
    pinnedEnd: date.optional(),
    due: date.optional(),
    priority: z.enum(["high", "normal", "low"]),
    tags: z.array(z.string()),
    notes: z.string(),
    frameId: z.string().optional(),
    wbs: z.string().optional(),
    kind: z.enum(["stage", "package", "task", "milestone"]).optional(),
    parentId: z.string().optional(),
    department: z.string().optional(),
    progress: z.number().int().min(0).max(100).optional(),
    risk: z.string().optional(),
    excel: z.object({
        cells: z.record(z.union([z.string(), z.number().finite(), z.boolean()])),
        linkedParent: z.boolean(),
        estimate: z.number().int().nonnegative().safe(),
    }).optional(),
});
export const dependencyColors = ["blue", "teal", "green", "amber", "pink", "violet"] as const;
export type DependencyColor = (typeof dependencyColors)[number];

export const lineShapes = { curve: "曲线", straight: "直线", step: "直角折线" } as const;
export const lineSizes = { thin: "细", normal: "标准", thick: "粗" } as const;

export const dependencyArrows = [
    "solid", "solid-both", "open", "open-both", "hollow", "slim",
    "bar-both", "wide", "wide-both", "capped-both",
] as const;
export type DependencyArrow = (typeof dependencyArrows)[number];

const edge = z.object({
    arrow: z.enum(dependencyArrows).optional(),
    shape: z.enum(["curve", "straight", "step"]).optional(),
    size: z.enum(["thin", "normal", "thick"]).optional(),
    source: z.string(),
    target: z.string(),
    type: z.enum(["FS", "SS", "FF", "SF"]).optional(),
    lag: z.number().int().safe().optional(),
    color: z.enum(dependencyColors).optional(),
});
export const shapes = { rectangle: "矩形", ellipse: "椭圆", line: "直线", arrow: "箭头" } as const;
export type Shape = keyof typeof shapes;

const annotation = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("stroke"), id: z.string(), points: z.array(z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])), color: z.string(), width: z.number().positive().finite() }),
    z.object({ kind: z.literal("note"), id: z.string(), text: z.string(), position: point }),
    z.object({ kind: z.literal("text"), id: z.string(), text: z.string(), position: point }),
    z.object({ kind: z.literal("shape"), id: z.string(), shape: z.enum(["rectangle", "ellipse", "line", "arrow"]), start: point, end: point, color: z.string(), width: z.number().positive().finite() }),
    z.object({ kind: z.literal("frame"), locked: z.boolean().optional(), collapsed: z.boolean().optional(), id: z.string(), text: z.string(), position: point, width: z.number().positive(), height: z.number().positive() }),
]);

export const projectSchema = z.object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    title: z.string().min(1),
    start: date,
    workdays: z.array(z.number().int().min(0).max(6)).min(1),
    holidays: z.array(date),
    weekStart: z.union([z.literal(0), z.literal(1)]),
    tasks: z.array(task),
    frameLinks: z.array(edge.pick({ source: true, target: true, type: true })).optional(),
    edges: z.array(edge),
    positions: z.record(point),
    annotations: z.array(annotation),
});

export type Project = z.infer<typeof projectSchema>;
export type Task = z.infer<typeof task>;
export type Dependency = z.infer<typeof edge>;
export type Annotation = z.infer<typeof annotation>;

const chinaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", dateStyle: "short" });

export function localDate(value = new Date()) {
    return chinaDate.format(value);
}

export function newProject(): Project {
    return {
        schemaVersion: 1, id: crypto.randomUUID(), title: "未命名项目", start: localDate(),
        workdays: [1, 2, 3, 4, 5], holidays: [], weekStart: 1,
        tasks: [], edges: [], positions: {}, annotations: [],
    };
}

export function newTask(): Task {
    return {
        id: crypto.randomUUID(), title: "新任务", status: "todo", assignee: "", estimate: 1,
        priority: "normal", tags: [], notes: "",
    };
}

export function taskKind(task: Task) {
    return task.kind ?? (task.estimate === 0 ? "milestone" : "task");
}

export function taskProgress(task: Task) {
    return task.status === "done" ? 100 : task.progress ?? 0;
}

export function taskLabel(task: Task) {
    return [task.wbs, task.title || "未命名任务"].filter(Boolean).join(" · ");
}

export function dependencyLabel(edge: Dependency) {
    const type = edge.type ?? "FS";
    const lag = edge.lag ?? 0;
    return lag ? `${type} ${lag > 0 ? "+" : ""}${lag} 工作日` : type;
}

export function taskOutline(tasks: Task[]) {
    const children = new Map<string | undefined, Task[]>();
    for (const task of tasks) {
        const list = children.get(task.parentId) ?? [];
        list.push(task);
        children.set(task.parentId, list);
    }
    const ordered: { task: Task; depth: number }[] = [];
    const pending = (children.get(undefined) ?? []).map(task => ({ task, depth: 0 })).reverse();
    while (pending.length) {
        const row = pending.pop()!;
        ordered.push(row);
        const nested = children.get(row.task.id) ?? [];
        for (let i = nested.length - 1; i >= 0; i--) pending.push({ task: nested[i], depth: row.depth + 1 });
    }
    return ordered;
}

export function parentError(id: string, parentId: string, parents: ReadonlyMap<string, string | undefined>) {
    if (!parents.has(parentId)) return "找不到父级任务。";
    const visited = new Set([id]);
    let current: string | undefined = parentId;
    while (current) {
        if (visited.has(current)) return "父级关系不能形成循环。";
        visited.add(current);
        current = parents.get(current);
    }
}

export function edgeId({ source, target }: Dependency) {
    return JSON.stringify([source, target]);
}

export function dependencyError(tasks: Pick<Task, "id">[], edges: Dependency[], { source, target }: Dependency) {
    if (!tasks.some(task => task.id === source) || !tasks.some(task => task.id === target)) return "依赖两端必须是任务。";
    if (source === target) return "任务不能依赖自身。";
    const outgoing = new Map<string, string[]>();
    for (const edge of edges) {
        if (edge.source === source && edge.target === target) return "这条依赖已存在。";
        const targets = outgoing.get(edge.source) ?? [];
        targets.push(edge.target);
        outgoing.set(edge.source, targets);
    }
    const visited = new Set<string>();
    const pending = [target];
    while (pending.length) {
        const current = pending.pop()!;
        if (current === source) return "该连线会形成循环依赖。";
        if (visited.has(current)) continue;
        visited.add(current);
        pending.push(...(outgoing.get(current) ?? []));
    }
}

export function readProject(value: unknown): Project {
    const project = projectSchema.parse(value);
    const ids = new Set(project.tasks.map(task => task.id));
    if (ids.size !== project.tasks.length || project.tasks.some(task => !Object.hasOwn(project.positions, task.id))) {
        throw new Error("任务 ID 重复或缺少画布位置。");
    }
    const parents = new Map(project.tasks.map(task => [task.id, task.parentId]));
    const codes = new Set<string>();
    for (const task of project.tasks) {
        if (task.wbs && codes.has(task.wbs)) throw new Error("WBS 编码重复。");
        if (task.wbs) codes.add(task.wbs);
        const error = task.parentId && parentError(task.id, task.parentId, parents);
        if (error) throw new Error(error);
        if (task.kind === "milestone" && task.estimate !== 0) throw new Error("里程碑工期必须为零。");
    }
    if (new Set(project.annotations.map(item => item.id)).size !== project.annotations.length) throw new Error("标注 ID 重复。");
    const edges: Dependency[] = [];
    for (const edge of project.edges) {
        const error = dependencyError(project.tasks, edges, edge);
        if (error) throw new Error(error);
        edges.push(edge);
    }
    validateLinks(project);
    return project;
}

// A scheduled frame link constrains every member pair, including future members.
export function scheduledEdges(p: Pick<Project, "tasks" | "edges" | "frameLinks">): Dependency[] {
    if (!p.frameLinks?.length) return p.edges;
    const members = new Map<string, string[]>();
    for (const task of p.tasks) {
        members.set(task.id, [task.id]);
        if (task.frameId) {
            const group = members.get(task.frameId) ?? [];
            group.push(task.id);
            members.set(task.frameId, group);
        }
    }
    const result = [...p.edges];
    const seen = new Set(result.map(edgeId));
    for (const link of p.frameLinks) {
        if (!link.type) continue;
        for (const source of members.get(link.source) ?? []) {
            for (const target of members.get(link.target) ?? []) {
                const edge = { source, target, type: link.type };
                if (seen.has(edgeId(edge))) throw new Error("分区依赖与已有任务依赖重复。");
                seen.add(edgeId(edge));
                result.push(edge);
            }
        }
    }
    return result;
}

export function validateLinks(p: Project) {
    if (!p.frameLinks?.length) return;
    const groups = new Set(p.annotations.filter(a => a.kind === "frame").map(a => a.id));
    const ids = new Set([...groups, ...p.tasks.map(t => t.id)]);
    const visited = new Set<string>();
    const network: Dependency[] = [];
    const endpoints = [...ids].map(id => ({ id }));
    for (const link of p.frameLinks) {
        if (!groups.has(link.source) && !groups.has(link.target) || !ids.has(link.source) || !ids.has(link.target)
            || link.source === link.target || visited.has(edgeId(link))) throw new Error("分区关联无效或已存在。");
        visited.add(edgeId(link));
        if (link.type) {
            const error = dependencyError(endpoints, network, link);
            if (error) throw new Error(error);
            network.push(link);
        }
    }
}
