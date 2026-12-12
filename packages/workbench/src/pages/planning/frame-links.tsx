import { useState } from "react";
import { dependencyKinds, edgeId, taskLabel, type DependencyKind, type Project } from "./model";
import { frames, type Frame } from "./frames";

export function FrameLinks({ project, frame, save }: { project: Project; frame: Frame; save: (p: Project) => void }) {
    const [reverse, setReverse] = useState(false);
    const [endpoint, setEndpoint] = useState("");
    const [type, setType] = useState<DependencyKind | "">("");
    const names = new Map(frames(project).map((f, i) => [f.id, "分区 " + (i + 1) + " · " + f.text]));
    for (const t of project.tasks) names.set(t.id, "任务 · " + taskLabel(t));
    names.delete(frame.id);
    const links = project.frameLinks ?? [];
    return <>
        <h2>分区关联</h2>
        {links.filter(l => l.source === frame.id || l.target === frame.id).map(l =>
            <div key={edgeId(l)} className="flex items-center justify-between gap-2">
                <span>{l.source === frame.id ? "指向" : "来自"} {names.get(l.source === frame.id ? l.target : l.source)} · {l.type ?? "普通"}</span>
                <button className="shrink-0" onClick={() => save({ ...project, frameLinks: links.filter(item => item !== l) })}>解除</button>
            </div>)}
        <select aria-label="关联方向" value={Number(reverse)} onChange={e => setReverse(e.target.value === "1")}>
            <option value="0">本分区指向</option><option value="1">本分区来自</option>
        </select>
        <select aria-label="关联对象" value={endpoint} onChange={e => setEndpoint(e.target.value)}>
            <option value="">选择分区或任务</option>
            {[...names].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="关联方式" value={type} onChange={e => setType(e.target.value as typeof type)}>
            <option value="">普通关联 · 不影响排期</option>
            {Object.entries(dependencyKinds).map(([key, name]) => <option key={key} value={key}>{key} · {name.name}</option>)}
        </select>
        {type && <small>每个前置任务都会约束每个后继任务，空分区加入任务后生效。</small>}
        <button disabled={!names.has(endpoint)} onClick={() => save({ ...project, frameLinks: [...links, {
            source: reverse ? endpoint : frame.id, target: reverse ? frame.id : endpoint, type: type || undefined,
        }] })}>添加关联</button>
    </>;
}

export function LinkLines({ project }: { project: Project }) {
    const boxes = new Map(frames(project).map(f => [f.id, { ...f.position, width: f.collapsed ? 260 : f.width, height: f.collapsed ? 96 : f.height }]));
    const hidden = new Map<string, string>();
    for (const t of project.tasks) {
        if (t.frameId && project.annotations.some(a => a.kind === "frame" && a.id === t.frameId && a.collapsed)) hidden.set(t.id, t.frameId);
        boxes.set(t.id, { ...project.positions[t.id], width: 224, height: 152 });
    }
    const links = [...project.frameLinks ?? [], ...project.edges.filter(e => hidden.has(e.source) || hidden.has(e.target)).map(e => ({ ...e, type: e.type ?? "FS" }))];
    return <svg className="huace-ink" width="1" height="1">
        <defs><marker id="frame-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6Z" fill="var(--primary)" /></marker></defs>
        {links.map(l => {
            const a = boxes.get(hidden.get(l.source) ?? l.source), b = boxes.get(hidden.get(l.target) ?? l.target);
            if (!a || !b || a === b) return null;
            const x = a.x + a.width / 2, y = a.y + a.height / 2;
            const dx = b.x + b.width / 2 - x, dy = b.y + b.height / 2 - y;
            const offset = (w: number, h: number) => 0.5 / Math.max(Math.abs(dx) / w, Math.abs(dy) / h);
            const start = offset(a.width, a.height), end = 1 - offset(b.width, b.height);
            if (end <= start) return null;
            const mid = (start + end) / 2;
            return <g key={edgeId(l)}>
                <line x1={x + dx * start} y1={y + dy * start} x2={x + dx * end} y2={y + dy * end}
                    stroke="var(--primary)" strokeWidth="2" strokeDasharray={l.type ? undefined : "6 4"} markerEnd="url(#frame-arrow)" />
                <text x={x + dx * mid} y={y + dy * mid - 6} fill="var(--foreground)" textAnchor="middle">{l.type ?? "关联"}</text>
            </g>;
        })}
    </svg>;
}
