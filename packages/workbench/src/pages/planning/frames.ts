import type { Annotation, Project } from "./model";

export type Frame = Extract<Annotation, { kind: "frame" }>;
type Point = Frame["position"];
export const frames = (p: Project) => p.annotations.filter((a): a is Frame => a.kind === "frame");
function contains(f: Frame, { x, y }: Point) {
    return x >= f.position.x && x <= f.position.x + f.width && y >= f.position.y && y <= f.position.y + f.height;
}
const center = ({ x, y }: Point) => ({ x: x + 112, y: y + 76 });
export function owner(p: Project, position: Point) {
    return frames(p).reverse().find(f => !f.collapsed && contains(f, center(position)))?.id;
}
export function replaceFrame(p: Project, f: Frame): Project {
    return { ...p, annotations: p.annotations.map(a => a.id === f.id ? f : a) };
}
export function collect(p: Project, f: Frame): Project {
    return { ...p, tasks: p.tasks.map(t => !t.frameId && contains(f, center(p.positions[t.id])) ? { ...t, frameId: f.id } : t) };
}

export function transform(p: Project, f: Frame, side: string, dx: number, dy: number): Project {
    const { x, y } = f.position;
    if (side) {
        const width = Math.max(160, f.width + (side.includes("w") ? -dx : side.includes("e") ? dx : 0));
        const height = Math.max(80, f.height + (side.includes("n") ? -dy : side.includes("s") ? dy : 0));
        return replaceFrame(p, { ...f, width, height, position: {
            x: side.includes("w") ? x + f.width - width : x,
            y: side.includes("n") ? y + f.height - height : y,
        } });
    }
    const move = (v: Point) => ({ x: v.x + dx, y: v.y + dy });
    const positions = { ...p.positions };
    for (const t of p.tasks) if (t.frameId === f.id) positions[t.id] = move(positions[t.id]);
    const annotations = p.annotations.map((a): Annotation => {
        if (a.kind === "frame") return a.id === f.id ? { ...f, position: move(f.position) } : a;
        if (a.kind === "shape") return contains(f, a.start) && contains(f, a.end) ? { ...a, start: move(a.start), end: move(a.end) } : a;
        if (a.kind === "stroke") return a.points.every(([x,y]) => contains(f, { x,y }))
            ? { ...a, points: a.points.map(([x,y,w]) => [x + dx, y + dy, w]) } : a;
        return contains(f, a.position) ? { ...a, position: move(a.position) } : a;
    });
    return { ...p, positions, annotations };
}

export const layouts = ["适应任务", "横向", "纵向", "网格", "依赖", "负责人", "状态"];
export function arrange(p: Project, f: Frame, layout: string): Project {
    const members = p.tasks.filter(t => t.frameId === f.id);
    if (!members.length) return p;
    const positions = { ...p.positions };
    const columns = new Map<string, number>();
    const rows = new Map<number, number>();
    const depth = new Map(members.map(t => [t.id, 0]));
    if (layout === "依赖") {
        const internal = p.edges.filter(e => depth.has(e.source) && depth.has(e.target));
        for (let i = 0; i < members.length; i++) {
            let changed = false;
            for (const e of internal) if (depth.get(e.target)! <= depth.get(e.source)!) {
                depth.set(e.target, depth.get(e.source)! + 1);
                changed = true;
            }
            if (!changed) break;
        }
    }
    const count = Math.ceil(Math.sqrt(members.length));
    const points = members.map((t, i) => {
        if (layout === "适应任务") return positions[t.id];
        const key = layout === "负责人" ? t.assignee : t.status;
        if (!columns.has(key)) columns.set(key, columns.size);
        const col = layout === "横向" ? i : layout === "纵向" ? 0 : layout === "网格" ? i % count
            : layout === "依赖" ? depth.get(t.id)! : columns.get(key)!;
        const row = rows.get(col) ?? 0;
        rows.set(col, row + 1);
        return positions[t.id] = { x: f.position.x + 32 + col * 312, y: f.position.y + 64 + row * 200 };
    });
    const xs = points.map(v => v.x), ys = points.map(v => v.y);
    const x = Math.min(...xs) - 32, y = Math.min(...ys) - 64;
    return replaceFrame({ ...p, positions }, { ...f, collapsed: false, position: { x, y },
        width: Math.max(...xs) + 256 - x, height: Math.max(...ys) + 192 - y });
}

export function duplicate(p: Project, f: Frame): Project {
    const id = crypto.randomUUID();
    const shift = ({ x, y }: Point) => ({ x: x + f.width + 64, y });
    const members = p.tasks.filter(t => t.frameId === f.id);
    const ids = new Map(members.map(t => [t.id, crypto.randomUUID()]));
    const positions = { ...p.positions };
    const copies = members.map(t => {
        const copy = ids.get(t.id)!;
        positions[copy] = shift(p.positions[t.id]);
        return { ...t, id: copy, frameId: id, parentId: t.parentId && ids.get(t.parentId), wbs: undefined, excel: undefined };
    });
    const internal = p.edges.filter(e => ids.has(e.source) && ids.has(e.target));
    return { ...p, positions, tasks: [...p.tasks, ...copies],
        annotations: [...p.annotations, { ...f, id, text: f.text + " 副本", position: shift(f.position) }],
        edges: [...p.edges, ...internal.map(e => ({ ...e, source: ids.get(e.source)!, target: ids.get(e.target)! }))] };
}

export function removeGroup(p: Project, f: Frame, target?: Frame): Project {
    const removed = new Set(p.tasks.filter(t => t.frameId === f.id && !target).map(t => t.id));
    const positions = { ...p.positions };
    for (const id of removed) delete positions[id];
    const tasks = p.tasks.filter(t => !removed.has(t.id)).map(t => {
        if (t.frameId === f.id) return { ...t, frameId: target?.id };
        return t.parentId && removed.has(t.parentId) ? { ...t, parentId: undefined } : t;
    });
    const next = { ...p, tasks, positions, annotations: p.annotations.filter(a => a.id !== f.id),
        edges: p.edges.filter(e => !removed.has(e.source) && !removed.has(e.target)),
        frameLinks: p.frameLinks?.filter(l => !removed.has(l.source) && !removed.has(l.target)).map(l => ({
            ...l, source: l.source === f.id ? target?.id : l.source, target: l.target === f.id ? target?.id : l.target,
        })).flatMap(l => l.source && l.target && l.source !== l.target ? [{ ...l, source: l.source, target: l.target }] : []) };
    return target ? arrange(next, target, "适应任务") : next;
}

export function split(p: Project, f: Frame, ids: Set<string>): Project {
    const other = { ...f, text: f.text + " · 拆分", id: crypto.randomUUID(), collapsed: false,
        position: { ...f.position, x: f.position.x + f.width + 64 } };
    const tasks = p.tasks.map(t => t.frameId === f.id && ids.has(t.id) ? { ...t, frameId: other.id } : t);
    return arrange({ ...p, tasks, annotations: [...p.annotations, other] }, other, "网格");
}
