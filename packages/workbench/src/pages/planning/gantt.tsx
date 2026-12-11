import { useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { dependencyKinds, dependencyLabel, edgeId, localDate, statuses, taskLabel, taskOutline, taskProgress, type Project, type Task } from "./model";
import type { ChinaDays } from "./china-calendar";
import { DependencyMarker, dependencyMarkerUrls } from "./dependency-arrow";
import { dependencyStroke, lineWidth } from "./dependency-edge";
import { addDays, dayDistance, workCalendar, type schedule } from "./scheduler";

type Props = {
    project: Project;
    chinaDays: ChinaDays;
    plan: ReturnType<typeof schedule>;
    selected: string | null;
    onLocate: (id: string) => void;
    onUpdate: (id: string, changes: Partial<Task>) => void;
};

export function Gantt({ project, chinaDays, plan, selected, onLocate, onUpdate }: Props) {
    const markerId = useId();
    const outline = useMemo(() => taskOutline(project.tasks), [project.tasks]);
    const [zoom, setZoom] = useState<"day" | "week" | "month">("week");
    const [drag, setDrag] = useState<{ id: string; days: number; mode: "move" | "start" | "end" }>();
    const origin = useRef(0);
    const displayed = [...plan.dates.values()];
    const first = displayed.reduce((start, item) => item.start < start ? item.start : start, project.start);
    const visibleDays = { day: 14, week: 28, month: 84 }[zoom];
    const distanceToLastDate = dayDistance(first, "9999-12-31");
    const last = displayed.reduce((end, item) => item.end > end ? item.end : end, addDays(first, Math.min(visibleDays - 1, distanceToLastDate)));
    const days = dayDistance(first, last) + 1;
    const daySize = { day: 48, week: 24, month: 10 }[zoom];
    const interval = Math.max(zoom === "week" ? 7 : 1, Math.ceil(days / 1000));
    const ticks: { date: string; offset: number }[] = [];
    for (let offset = 0; offset < days;) {
        const date = addDays(first, offset);
        ticks.push({ date, offset });
        if (zoom === "month") {
            const monthStart = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
            monthStart.setUTCMonth(monthStart.getUTCMonth() + 1);
            offset += Math.max(interval, Math.round((monthStart.getTime() - Date.parse(date)) / 86_400_000));
        } else offset += interval;
    }
    const calendar = workCalendar(project, chinaDays);
    const rows = new Map(outline.map(({ task }, index) => [task.id, index]));
    const rowHeight = 52;
    const header = 40;
    const x = (date: string) => dayDistance(first, date) * daySize;
    const todayDate = localDate();

    function range(id: string) {
        const date = plan.dates.get(id)!;
        if (drag?.id !== id || !drag.days) return date;
        const start = addDays(date.start, drag.days);
        if (drag.mode === "start") return { ...date, start: start > date.end ? date.end : start };
        if (drag.mode === "end") {
            const end = addDays(date.end, drag.days);
            return { ...date, end: end < date.start ? date.start : end };
        }
        return { ...date, start, end: addDays(date.end, drag.days) };
    }

    function applyDrag(id: string) {
        const date = range(id);
        if (drag?.id === id && drag.days) {
            const task = project.tasks.find(task => task.id === id)!;
            const estimate = drag.mode === "move" ? task.estimate : Math.max(1, calendar.count(date.start, date.end));
            onUpdate(id, { pinnedStart: date.start, pinnedEnd: date.end, estimate });
        } else if (drag?.id === id && drag.mode === "move") {
            onLocate(id);
        }
        setDrag(undefined);
    }

    return <div className="huace-view">
        <div className="huace-view-header">
            <strong>甘特图</strong>
            {plan.finish && <span>预计完工 {plan.finish}</span>}
            <label>缩放 <select value={zoom} onChange={event => setZoom(event.target.value as typeof zoom)}>
                <option value="day">日</option><option value="week">周</option><option value="month">月</option>
            </select></label>
        </div>
        {project.tasks.length === 0 ? <p>在画布中创建任务后，排期将在这里显示。</p> : <div className="huace-gantt">
            <div className="huace-gantt-labels">
                <div style={{ height: header }}>任务</div>
                {outline.map(({ task, depth }) => <button key={task.id} type="button" style={{ height: rowHeight, paddingInlineStart: 12 + Math.min(depth, 6) * 13 }}
                    data-selected={task.id === selected} title={taskLabel(task)} onClick={() => onLocate(task.id)}>
                    <strong>{taskLabel(task)}</strong>
                    <small>{[statuses[task.status], task.department, task.assignee, `${taskProgress(task)}%`].filter(Boolean).join(" · ")}</small>
                </button>)}
            </div>
            <div className="huace-gantt-grid" style={{ width: days * daySize, height: header + rows.size * rowHeight }}>
                {ticks.map(({ date, offset }, index) => {
                    const day = zoom === "day" ? chinaDays.get(date) : undefined;
                    const resting = zoom === "day" && !calendar.isWorking(date);
                    const makeup = day && !day.isOffDay && !resting;
                    const marker = makeup ? "班" : day && resting ? "休" : undefined;
                    const title = day ? `${day.name} · ${resting ? "休息日" : "调休上班"}` : resting ? "休息日" : undefined;
                    return <div key={date} className="huace-gantt-tick" data-resting={resting}
                        title={title} style={{ left: offset * daySize, width: ((ticks[index + 1]?.offset ?? days) - offset) * daySize }}>
                        {zoom === "month" ? date.slice(0, 7) : date.slice(5)}{marker && <small>{marker}</small>}
                    </div>;
                })}
                {todayDate >= first && todayDate <= last && <div className="huace-today" style={{ left: x(todayDate) + daySize / 2 }} title="今天" />}
                <svg className="huace-gantt-lines" aria-hidden="true" width="100%" height="100%">
                    {project.edges.map((edge, index) => {
                        const id = edgeId(edge);
                        const relation = dependencyKinds[edge.type ?? "FS"];
                        const from = x(range(edge.source)[relation.source]) + (relation.source === "end" ? daySize : 0);
                        const to = x(range(edge.target)[relation.target]) + (relation.target === "end" ? daySize : 0);
                        const y1 = header + rows.get(edge.source)! * rowHeight + 26;
                        const y2 = header + rows.get(edge.target)! * rowHeight + 26;
                        const a = relation.source === "end" ? from + 19 : from - 19;
                        const b = relation.target === "end" ? to + 19 : to - 19;
                        const conflict = plan.conflictingEdges.has(id);
                        const midY = (y1 + y2) / 2;
                        const segment = edge.shape === "straight" ? `L${to} ${y2}`
                            : edge.shape === "step" ? `H${a} V${midY} H${b} V${y2} H${to}`
                            : `C${a} ${y1} ${b} ${y2} ${to} ${y2}`;
                        const arrow = edge.arrow ?? "solid";
                        const marker = `${markerId}-${index}`;
                        const stroke = dependencyStroke(edge.color, conflict, plan.criticalEdges.has(id));
                        return <g key={id}>
                            <DependencyMarker id={marker} arrow={arrow} color={stroke} size={8} />
                            <path d={`M${from} ${y1} ${segment}`} {...dependencyMarkerUrls(marker, arrow)}
                                strokeWidth={lineWidth(edge.size, 1.75)} strokeDasharray={conflict ? "4 3" : undefined}
                                stroke={stroke} fill="none">
                                <title>{dependencyLabel(edge)} · {relation.name}</title>
                            </path>
                        </g>;
                    })}
                </svg>
                {outline.map(({ task }, index) => {
                    const date = range(task.id);
                    const left = x(date.start);
                    const width = Math.max(daySize, x(date.end) - left + daySize);
                    return <div key={task.id} className="huace-gantt-bar" data-critical={plan.critical.has(task.id)}
                        data-conflict={Boolean(date.conflicts.length)} data-milestone={!task.estimate}
                        data-selected={selected === task.id} data-done={task.status === "done"}
                        style={{ left, top: header + index * rowHeight + 13, width, "--huace-gantt-progress": `${taskProgress(task)}%` } as CSSProperties}
                        onPointerDown={event => {
                            if (event.button !== 0) return;
                            origin.current = event.clientX;
                            const mode = (event.target as HTMLElement).dataset.resize;
                            setDrag({ id: task.id, days: 0, mode: mode === "start" || mode === "end" ? mode : "move" });
                            event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerMove={event => {
                            if (drag?.id !== task.id) return;
                            setDrag({ ...drag, days: Math.round((event.clientX - origin.current) / daySize) });
                        }}
                        onPointerUp={() => applyDrag(task.id)}
                        onPointerCancel={() => setDrag(undefined)}>
                        {task.estimate > 0 && <span className="huace-resize" data-resize="start" />}
                        <button type="button" onClick={event => { if (event.detail === 0) onLocate(task.id); }} title={[statuses[task.status], date.start, date.end, ...date.conflicts].join(" · ")}>
                            {task.estimate ? task.title : "◆"}
                        </button>
                        {task.estimate > 0 && <span className="huace-resize" data-resize="end" />}
                    </div>;
                })}
            </div>
        </div>}
    </div>;
}
