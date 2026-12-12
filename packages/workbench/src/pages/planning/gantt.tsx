import { useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { dependencyKinds, dependencyLabel, edgeId, localDate, priorities, statuses, taskLabel, taskOutline, taskProgress, type Project, type Task } from "./model";
import type { ChinaDays } from "./china-calendar";
import { DependencyMarker, dependencyMarkerUrls } from "./dependency-arrow";
import { dependencyStroke, lineWidth } from "./dependency-edge";
import { weekday, addDays, dayDistance, workCalendar, type schedule } from "./scheduler";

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
    const scroll = useRef<HTMLDivElement>(null);
    const [focus, setFocus] = useState(selected);
    const [filter, setFilter] = useState("全部");
    const [zoom, setZoom] = useState<"day" | "week" | "month">("day");
    const [drag, setDrag] = useState<{ id: string; days: number; mode: "move" | "start" | "end" }>();
    const origin = useRef(0);
    const displayed = [...plan.dates.values()];
    const todayDate = localDate();
    const start = displayed.reduce((min, d) => d.start < min ? d.start : min, project.start);
    const first = addDays(start, -Math.min(dayDistance("0000-01-01", start), zoom === "week" ? (weekday(start) - project.weekStart + 7) % 7 : 1));
    const sizes = { day: 44, week: 22, month: 9 };
    const daySize = sizes[zoom];
    const finish = displayed.reduce((end, d) => d.start > end ? d.start : end, plan.finish || start);
    const horizon = Math.max(Math.ceil(1120 / daySize), dayDistance(first, finish) + 1 + Math.ceil(200 / daySize));
    const days = Math.min(dayDistance(first, "9999-12-31") + 1, horizon);
    const last = addDays(first, days - 1);
    const interval = Math.max(zoom === "month" ? 7 : 1, Math.ceil(days / 1500));
    const ticks: { date: string; offset: number }[] = [];
    const bands: typeof ticks = [];
    for (let offset = 0; offset < days; offset += interval) {
        const date = addDays(first, offset);
        ticks.push({ date, offset });
        if (!offset || (zoom === "week" && interval === 1 ? offset % 7 === 0 : bands.at(-1)?.date.slice(0, 7) !== date.slice(0, 7))) {
            bands.push({ date, offset });
        }
    }
    const calendar = workCalendar(project, chinaDays);
    const numbers = new Map(outline.map(({ task }, index) => [task.id, task.wbs || String(index + 1)]));
    const late = (t: Task) => t.status !== "done" && (plan.dates.get(t.id)!.end < todayDate || Boolean(t.due && t.due < todayDate));
    const conflict = (t: Task) => Boolean(plan.dates.get(t.id)!.conflicts.length);
    const filters: Record<string, (task: Task) => boolean> = {
        全部: () => true, 关键路径: t => plan.critical.has(t.id), 逾期: late, 排期冲突: conflict,
        受阻: t => t.status === "blocked", 里程碑: t => !t.estimate,
    };
    const visible = outline.filter(({ task }) => filters[filter](task));
    const rows = new Map(visible.map(({ task }, index) => [task.id, index]));
    const current = visible.find(({ task }) => task.id === focus)?.task;
    const rowHeight = 56;
    const header = 60;
    const x = (date: string) => dayDistance(first, date) * daySize;
    const tasks = new Map(project.tasks.map(t => [t.id, t]));
    const incoming = new Map<string, Project["edges"]>();
    for (const edge of project.edges) {
        const list = incoming.get(edge.target) ?? [];
        list.push(edge);
        incoming.set(edge.target, list);
    }
    const refLabel = (id: string) => "#" + numbers.get(id);
    const done = project.tasks.filter(t => t.status === "done").length;
    const progress = Math.round(project.tasks.reduce((sum, t) => sum + taskProgress(t), 0) / (project.tasks.length || 1));

    function jump(date: string, row?: number) {
        const el = scroll.current;
        if (!el) return;
        el.scrollLeft = Math.max(0, x(date) - 72);
        if (row !== undefined) el.scrollTop = Math.max(0, row * rowHeight - rowHeight);
    }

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
            setFocus(id);
        }
        setDrag(undefined);
    }

    return <div className="huace-view gantt-view">
        <div className="huace-view-header">
            <strong>甘特图</strong>
            <span>{project.start} 至 {plan.finish || "待排期"}</span>
            {tasks.size > 0 && <>
                <span title="所有任务完成百分比的算术平均值">平均进度 <b>{progress}%</b></span>
                <span>已完成 <b>{done}/{tasks.size}</b></span>
                <span title="未完成且超过计划完成日或截止日" className={project.tasks.some(t => late(t) || conflict(t)) ? "gantt-risk" : ""}>逾期 {project.tasks.filter(late).length} · 冲突 {project.tasks.filter(conflict).length}</span>
            </>}
            <div className="huace-actions">
                <select aria-label="筛选任务" value={filter} onChange={e => { setFilter(e.target.value); scroll.current?.scrollTo(0, 0); }}>
                    {Object.keys(filters).map(name => <option key={name}>{name}</option>)}
                </select>
                <button onClick={() => jump(start)}>项目开始</button>
                <button disabled={todayDate < first || todayDate > last} onClick={() => jump(todayDate)}>今天</button>
                <select aria-label="时间刻度" value={zoom} onChange={e => {
                    const anchor = (scroll.current?.scrollLeft ?? 0) / daySize;
                    const next = e.target.value as typeof zoom;
                    setZoom(next);
                    requestAnimationFrame(() => { if (scroll.current) scroll.current.scrollLeft = anchor * sizes[next]; });
                }}>
                    <option value="day">日视图</option><option value="week">周视图</option><option value="month">月视图</option>
                </select>
            </div>
        </div>
        {!tasks.size ? <p>在画布中创建任务后，排期将在这里显示。</p> : !visible.length ? <p>没有符合筛选条件的任务。</p> : <>
        <div className="huace-gantt" ref={scroll}>
            <div className="huace-gantt-labels">
                <div className="gantt-fields" style={{ height: header }}>
                    <span>编号 / 任务</span><span>负责人</span><span>进度</span><span>工期</span><span>开始 / 完成</span><span>前置关系</span>
                </div>
                {visible.map(({ task, depth }) => {
                    const date = range(task.id);
                    const deps = incoming.get(task.id) ?? [];
                    const predecessors = deps.map(e => refLabel(e.source) + " " + dependencyLabel(e)).join("、");
                    return <button key={task.id} type="button" className="gantt-fields" style={{ height: rowHeight }}
                        data-selected={task.id === focus} title={[taskLabel(task), task.assignee, date.start, date.end, predecessors, ...date.conflicts].filter(Boolean).join(" · ")}
                        onClick={() => { setFocus(task.id); jump(date.start); }}>
                        <span style={{ paddingLeft: Math.min(depth, 4) * 10 }}>
                            <strong>{refLabel(task.id)}　{task.title || "未命名任务"}</strong>
                            <small className={late(task) || conflict(task) ? "gantt-risk" : ""}>{statuses[task.status]}{late(task) && " · 逾期"}{conflict(task) && " · 冲突"}{plan.critical.has(task.id) && " · 关键"}</small>
                        </span>
                        <span>{task.assignee || "未分配"}<small>{task.department}</small></span>
                        <span>{taskProgress(task)}%<progress max="100" value={taskProgress(task)} /></span>
                        <span>{task.estimate ? task.estimate + "日" : "里程碑"}</span>
                        <span>{date.start}<small>{date.end}</small></span>
                        <span title={predecessors}>{predecessors || "—"}</span>
                    </button>;
                })}
            </div>
            <div className="huace-gantt-grid" style={{ width: days * daySize, height: header + rows.size * rowHeight }}>
                <div className="gantt-axis" style={{ height: header }}>
                    {bands.map(({date, offset}, i) => {
                        const width = ((bands[i + 1]?.offset ?? days) - offset) * daySize;
                        return <strong key={date} style={{ left: offset * daySize, width }}>
                            {width < 68 ? "" : zoom === "week" && interval === 1 ? date + " 起" : date.slice(0, 7)}
                        </strong>;
                    })}
                    {ticks.map(({date, offset}) => {
                        const day = chinaDays.get(date);
                        const resting = !calendar.isWorking(date);
                        const marker = day ? resting ? "休" : "班" : "日一二三四五六"[weekday(date)];
                        return <span key={date} data-today={date === todayDate} data-resting={resting}
                            title={[date, day?.name, resting ? "休息日" : "工作日"].filter(Boolean).join(" · ")}
                            style={{ left: offset * daySize, width: daySize * interval }}>
                            {interval > 1 ? date.slice(5) : date.slice(8) + (zoom === "day" ? " " + marker : "")}
                        </span>;
                    })}
                </div>
                {ticks.map(({date, offset}) => <div key={date} className="huace-gantt-tick" data-resting={interval === 1 && !calendar.isWorking(date)}
                    style={{ left: offset * daySize, width: daySize * interval }} />)}
                {todayDate >= first && todayDate <= last && <div className="huace-today" style={{ top: header, left: x(todayDate) + daySize / 2 }} title="今天" />}
                {current && <div className="gantt-highlight" style={{ top: header + rows.get(current.id)! * rowHeight, height: rowHeight }} />}
                <svg className="huace-gantt-lines" aria-hidden="true" width="100%" height="100%">
                    {project.edges.map((edge, index) => {
                        if (!rows.has(edge.source) || !rows.has(edge.target)) return null;
                        const related = current && (edge.source === current.id || edge.target === current.id);
                        const id = edgeId(edge);
                        const relation = dependencyKinds[edge.type ?? "FS"];
                        const from = x(range(edge.source)[relation.source]) + (relation.source === "end" ? daySize : 0);
                        const to = x(range(edge.target)[relation.target]) + (relation.target === "end" ? daySize : 0);
                        const y1 = header + rows.get(edge.source)! * rowHeight + rowHeight / 2;
                        const y2 = header + rows.get(edge.target)! * rowHeight + rowHeight / 2;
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
                        return <g key={id} opacity={current && !related ? 0.2 : 1}>
                            <DependencyMarker id={marker} arrow={arrow} color={stroke} size={8} />
                            <path d={`M${from} ${y1} ${segment}`} {...dependencyMarkerUrls(marker, arrow)}
                                strokeWidth={lineWidth(edge.size, related ? 2.75 : 1.75)} strokeDasharray={conflict ? "4 3" : undefined}
                                stroke={stroke} fill="none">
                                <title>{`${taskLabel(tasks.get(edge.source)!)} 至 ${taskLabel(tasks.get(edge.target)!)} · ${dependencyLabel(edge)} · ${relation.name}`}</title>
                            </path>
                            {related && Math.abs(y1 - y2) === rowHeight && <text className="gantt-relation"
                                x={(from + to) / 2} y={midY + 4} textAnchor="middle" fill={stroke}>{edge.type ?? "FS"}</text>}
                        </g>;
                    })}
                </svg>
                {visible.map(({ task }, index) => {
                    const date = range(task.id);
                    const left = x(date.start);
                    const width = Math.max(daySize, x(date.end) - left + daySize);
                    return <div key={task.id} className="huace-gantt-bar" data-critical={plan.critical.has(task.id)}
                        data-conflict={Boolean(date.conflicts.length)} data-milestone={!task.estimate}
                        data-selected={focus === task.id} data-done={task.status === "done"}
                        style={{ left, top: header + index * rowHeight + 15, width, "--huace-gantt-progress": `${taskProgress(task)}%` } as CSSProperties}
                        onPointerDown={event => {
                            if (event.button !== 0) return;
                            setFocus(task.id);
                            origin.current = event.clientX;
                            const mode = (event.target as HTMLElement).dataset.resize;
                            setDrag({ id: task.id, days: 0, mode: mode === "start" || mode === "end" ? mode : "move" });
                            event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerMove={event => {
                            if (drag?.id !== task.id) return;
                            const base = plan.dates.get(task.id)!;
                            const delta = Math.round((event.clientX - origin.current) / daySize);
                            setDrag({ ...drag, days: Math.max(dayDistance(base.start, "0000-01-01"), Math.min(delta, dayDistance(base.end, "9999-12-31"))) });
                        }}
                        onPointerUp={() => applyDrag(task.id)}
                        onPointerCancel={() => setDrag(undefined)}>
                        {task.estimate > 0 && width >= 22 && <span className="huace-resize" data-resize="start" />}
                        <button type="button" onClick={event => { if (event.detail === 0) setFocus(task.id); }} aria-label={taskLabel(task)} title={[taskLabel(task), statuses[task.status], date.start, date.end, ...date.conflicts].join(" · ")}>
                            {!task.estimate && "◆"}
                        </button>
                        {task.estimate > 0 && width >= 22 && <span className="huace-resize" data-resize="end" />}
                        <span className="gantt-caption">{task.title || "未命名任务"} · {taskProgress(task)}%</span>
                    </div>;
                })}
            </div>
        </div>
        {current ? <section className="gantt-detail" key={current.id}>
            <div className="flex flex-wrap items-center gap-3">
                <strong>{taskLabel(current)}</strong>
                <span>{current.assignee || "未分配"} · {priorities[current.priority]}优先级 · {current.estimate ? current.estimate + " 工作日" : "里程碑"}</span>
                <span>{current.risk && "风险 · " + current.risk}</span>
                <label>进度 <input type="number" min="0" max="100" key={taskProgress(current)} defaultValue={taskProgress(current)}
                    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    onBlur={e => {
                        const progress = e.target.valueAsNumber;
                        if (!Number.isInteger(progress) || progress < 0 || progress > 100 || progress === taskProgress(current)) {
                            e.target.value = String(taskProgress(current));
                            return;
                        }
                        const status = progress === 100 ? "done" : current.status === "blocked" ? "blocked" : progress ? "active" : "todo";
                        onUpdate(current.id, { progress, status });
                    }} /> %</label>
                <button onClick={() => onLocate(current.id)}>在画布编辑</button>
                <button className="ml-auto" onClick={() => setFocus(null)}>收起</button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
                {(["start", "end"] as const).map(key => {
                    const field = key === "start" ? "pinnedStart" : "pinnedEnd";
                    const date = range(current.id);
                    return <label key={key}>{key === "start" ? "开始" : "完成"}{current[field] && "（锁定）"} <input type="date"
                        value={date[key]} onChange={e => {
                            if (!e.target.value) return;
                            const value = e.target.value;
                            if (!current.estimate) return onUpdate(current.id, { pinnedStart: value, pinnedEnd: value });
                            const other = key === "start" ? current.pinnedEnd : current.pinnedStart;
                            const changes: Partial<Task> = { [field]: value };
                            if (other) {
                                const start = key === "start" ? value : other;
                                const end = key === "end" ? value : other;
                                if (end >= start) changes.estimate = Math.max(1, calendar.count(start, end));
                            }
                            onUpdate(current.id, changes);
                        }} /></label>;
                })}
                <label>截止 <input type="date" value={current.due ?? ""} onChange={e => onUpdate(current.id, { due: e.target.value || undefined })} /></label>
                <button disabled={!current.pinnedStart && !current.pinnedEnd} onClick={() => onUpdate(current.id, { pinnedStart: undefined, pinnedEnd: undefined })}>恢复自动排期</button>
            </div>
            {plan.dates.get(current.id)!.conflicts.map((message, i) => <span key={i} className="gantt-risk">{message}</span>)}
            <div className="flex flex-wrap items-center gap-2">
                <b>关联任务</b>
                {!incoming.has(current.id) && !project.edges.some(e => e.source === current.id) && <span>暂无依赖</span>}
                {project.edges.filter(e => e.source === current.id || e.target === current.id).map(e => {
                    const before = e.target === current.id;
                    const other = tasks.get(before ? e.source : e.target)!;
                    const constraint = plan.constraints.get(edgeId(e))!;
                    return <button key={edgeId(e)} title={dependencyKinds[e.type ?? "FS"].name} onClick={() => {
                        setFilter("全部");
                        setFocus(other.id);
                        requestAnimationFrame(() => jump(plan.dates.get(other.id)!.start, outline.findIndex(r => r.task.id === other.id)));
                    }}>
                        {before ? "前置" : "后继"} {refLabel(other.id)} {other.title} · {taskProgress(other)}% · {dependencyLabel(e)} · 后继{constraint.target === "start" ? "开始" : "完成"}不早于 {constraint.date}
                    </button>;
                })}
            </div>
        </section> : <div className="gantt-legend">
            <span>普通任务</span><span>关键路径</span><span>已完成</span><span>今日 / 冲突</span>
            <small>选择任务查看依赖与日期，拖动任务条锁定排期。工期按工作日计。</small>
        </div>}
        </>}
    </div>;
}
