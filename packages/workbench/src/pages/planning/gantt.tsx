import { useRef, useState } from "react";
import { edgeId, localDate, statuses, type Project, type Task } from "./model";
import { addDays, dayDistance, workCalendar, type schedule } from "./scheduler";

type Props = {
    project: Project;
    plan: ReturnType<typeof schedule>;
    selected: string | null;
    onLocate: (id: string) => void;
    onUpdate: (id: string, changes: Partial<Task>) => void;
};

export function Gantt({ project, plan, selected, onLocate, onUpdate }: Props) {
    const [zoom, setZoom] = useState("week");
    const [drag, setDrag] = useState<{ id: string; days: number; mode: "move" | "start" | "end" }>();
    const origin = useRef(0);
    const displayed = [...plan.dates.values()];
    const first = displayed.reduce((start, item) => item.start < start ? item.start : start, project.start);
    const last = displayed.reduce((end, item) => item.end > end ? item.end : end, addDays(first, 6));
    const days = dayDistance(first, last) + 1;
    const daySize = { day: 48, week: 24, month: 10 }[zoom] ?? 24;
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
    const calendar = workCalendar(project);
    const rows = new Map(project.tasks.map((task, index) => [task.id, index]));
    const rowHeight = 42;
    const header = 36;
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
            <label>缩放 <select value={zoom} onChange={event => setZoom(event.target.value)}>
                <option value="day">日</option><option value="week">周</option><option value="month">月</option>
            </select></label>
        </div>
        {project.tasks.length === 0 ? <p>在画布中创建任务后，排期将在这里显示。</p> : <div className="huace-gantt">
            <div className="huace-gantt-labels">
                <div style={{ height: header }}>任务</div>
                {project.tasks.map(task => <button key={task.id} type="button" style={{ height: rowHeight }}
                    data-selected={task.id === selected} title={`${task.title} · ${statuses[task.status]}`} onClick={() => onLocate(task.id)}>{task.title} · {statuses[task.status]}</button>)}
            </div>
            <div className="huace-gantt-grid" style={{ width: days * daySize, height: header + rows.size * rowHeight }}>
                {ticks.map(({ date, offset }, index) => <div key={date} className="huace-gantt-tick"
                    style={{ left: offset * daySize, width: ((ticks[index + 1]?.offset ?? days) - offset) * daySize }}>
                    {zoom === "month" ? date.slice(0, 7) : date.slice(5)}
                </div>)}
                {todayDate >= first && todayDate <= last && <div className="huace-today" style={{ left: x(todayDate) + daySize / 2 }} title="今天" />}
                <svg className="huace-gantt-lines" aria-hidden="true" width="100%" height="100%">
                    {project.edges.map(edge => {
                        const id = edgeId(edge);
                        const from = x(range(edge.source).end) + daySize;
                        const to = x(range(edge.target).start);
                        const y1 = header + (rows.get(edge.source)! + 0.5) * rowHeight;
                        const y2 = header + (rows.get(edge.target)! + 0.5) * rowHeight;
                        const turn = from + 8;
                        return <path key={id} d={`M${from} ${y1} H${turn} V${y2} H${to} m-4 -4 l4 4 -4 4`}
                            stroke={plan.conflictingEdges.has(id) ? "#ef4444" : plan.criticalEdges.has(id) ? "#a855f7" : "#64748b"} fill="none" />;
                    })}
                </svg>
                {project.tasks.map((task, index) => {
                    const date = range(task.id);
                    const left = x(date.start);
                    const width = Math.max(daySize, x(date.end) - left + daySize);
                    return <div key={task.id} className="huace-gantt-bar" data-critical={plan.critical.has(task.id)}
                        data-conflict={Boolean(date.conflicts.length)} data-milestone={!task.estimate}
                        data-selected={selected === task.id} data-done={task.status === "done"}
                        style={{ left, top: header + index * rowHeight + 8, width }}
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
