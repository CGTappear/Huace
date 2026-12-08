import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import localforage from "localforage";
import { toast } from "sonner";
import { Plus, Redo2, Undo2, Upload, Download } from "lucide-react";
import type { Connection } from "@xyflow/react";
import { PlanningCanvas, tools, type Tool } from "./canvas";
import { Gantt } from "./gantt";
import { dependencyError, edgeId, localDate, newProject, newTask, priorities, readProject, shapes, statuses, type Shape, type Annotation, type Project, type Task } from "./model";
import { schedule, weeklyTasks } from "./scheduler";
import "./planning.css";

const storage = localforage.createInstance({ name: "huace", storeName: "planning", driver: localforage.INDEXEDDB });
const storageKey = "projects-v1";
let pendingSave = Promise.resolve();
const views = { canvas: "画布", gantt: "甘特图", week: "本周", settings: "项目设置" } as const;
type Workspace = { projects: Project[]; active: string };
type StoredWorkspace = Workspace & { revision?: string };
type History = { past: Workspace[]; current: Workspace; future: Workspace[] };
const makeHistory = (current: Workspace): History => ({ past: [], current, future: [] });

function Field({ label, children }: { label: string; children: ReactNode }) {
    return <label className="huace-field"><span>{label}</span>{children}</label>;
}

function TaskDetails({ task, project, date, onUpdate, onDelete, onConnect }: {
    task: Task; project: Project; date?: { start: string; end: string; conflicts: string[] };
    onUpdate: (changes: Partial<Task>) => void; onDelete: () => void; onConnect: (target: string) => void;
}) {
    return <aside className="huace-inspector" aria-label="任务详情">
        <h2>任务详情</h2>
        <Field label="标题"><input value={task.title} onChange={event => onUpdate({ title: event.target.value })} /></Field>
        <Field label="状态"><select value={task.status} onChange={event => onUpdate({ status: event.target.value as Task["status"] })}>
            {Object.entries(statuses).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select></Field>
        <Field label="负责人"><input value={task.assignee} onChange={event => onUpdate({ assignee: event.target.value })} /></Field>
        <Field label="工期（工作日）"><input type="number" min="0" step="1" key={task.estimate} defaultValue={task.estimate}
            onBlur={event => {
                const estimate = event.target.valueAsNumber;
                if (Number.isSafeInteger(estimate) && estimate >= 0) onUpdate({ estimate });
                else event.target.value = String(task.estimate);
            }}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></Field>
        <Field label="优先级"><select value={task.priority} onChange={event => onUpdate({ priority: event.target.value as Task["priority"] })}>
            {Object.entries(priorities).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select></Field>
        <Field label="分区"><select value={task.frameId ?? ""} onChange={event => onUpdate({ frameId: event.target.value || undefined })}>
            <option value="">未分组</option>
            {project.annotations.map(item => item.kind === "frame" && <option key={item.id} value={item.id}>{item.text}</option>)}
        </select></Field>
        <Field label="标签（逗号分隔）"><input key={task.tags.join(",")} defaultValue={task.tags.join(", ")} onBlur={event =>
            onUpdate({ tags: event.target.value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean) })} /></Field>
        <Field label="锁定开始"><input type="date" value={task.pinnedStart ?? ""} onChange={event => onUpdate({ pinnedStart: event.target.value || undefined })} /></Field>
        <Field label="锁定结束"><input type="date" value={task.pinnedEnd ?? ""} onChange={event => onUpdate({ pinnedEnd: event.target.value || undefined })} /></Field>
        <Field label="截止日期"><input type="date" value={task.due ?? ""} onChange={event => onUpdate({ due: event.target.value || undefined })} /></Field>
        {date && <output>计划 {date.start} → {date.end}</output>}
        {date?.conflicts.map(message => <p key={message} className="huace-error">{message}</p>)}
        <Field label="备注"><textarea aria-label="备注" value={task.notes} onChange={event => onUpdate({ notes: event.target.value })} /></Field>
        <Field label="添加后继任务"><select value="" onChange={event => { if (event.target.value) onConnect(event.target.value); }}>
            <option value="">选择任务</option>
            {project.tasks.filter(item => item.id !== task.id).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></Field>
        <button className="huace-delete" type="button" onClick={onDelete}>删除任务</button>
    </aside>;
}

export default function PlanningPage() {
    const [history, setHistory] = useState<History>();
    const [loadError, setLoadError] = useState(false);
    const [saveError, setSaveError] = useState("");
    const revision = useRef<string | undefined>(undefined);
    const lastSaved = useRef<Workspace | undefined>(undefined);
    const [view, setView] = useState<keyof typeof views>("canvas");
    const [tool, setTool] = useState<Tool>("select");
    const [shape, setShape] = useState<Shape>("rectangle");
    const [pen, setPen] = useState({ color: "#8b5cf6", width: 4 });
    const [selected, setSelected] = useState<string | null>(null);
    const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
    const [annotation, setAnnotation] = useState<string | null>(null);
    const [focus, setFocus] = useState<{ id: string } | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const taskClipboard = useRef<{ task: Task; position: { x: number; y: number } }>(null);
    const current = history?.current;
    const project = current?.projects.find(item => item.id === current.active);

    useEffect(() => {
        let cancelled = false;
        void pendingSave.then(() => storage.getItem<StoredWorkspace>(storageKey)).then(saved => {
            if (cancelled) return;
            revision.current = saved?.revision;
            const projects = saved?.projects.map(readProject) ?? [newProject()];
            const initial = projects[0] ?? newProject();
            const workspace = { projects: projects.length ? projects : [initial], active: projects.some(item => item.id === saved?.active) ? saved!.active : initial.id };
            if (saved) lastSaved.current = workspace;
            setHistory(makeHistory(workspace));
        }).catch(() => { if (!cancelled) setLoadError(true); });
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        if (!current || lastSaved.current === current) return;
        pendingSave = pendingSave.then(async () => {
            const save = async () => {
                const stored = await storage.getItem<StoredWorkspace>(storageKey);
                if (stored?.revision !== revision.current) {
                    setSaveError("另一个标签页已保存较新的数据。请导出当前项目备份，再刷新页面。");
                    return;
                }
                const next = crypto.randomUUID();
                await storage.setItem(storageKey, { ...current, revision: next });
                revision.current = next;
                lastSaved.current = current;
                setSaveError("");
            };
            try {
                if (navigator.locks) await navigator.locks.request("huace-planning-save", save);
                else await save();
            } catch {
                setSaveError("自动保存失败，请导出 JSON 备份当前项目。");
            }
        });
    }, [current]);

    const tasks = project?.tasks;
    const edges = project?.edges;
    const projectStart = project?.start;
    const workdays = project?.workdays;
    const holidays = project?.holidays;
    const planning = useMemo(() => {
        try {
            const inputs = tasks && edges && projectStart && workdays && holidays;
            return { plan: inputs ? schedule({ tasks, edges, start: projectStart, workdays, holidays }) : null, error: "" };
        } catch (error) {
            return { plan: null, error: error instanceof Error ? error.message : "无法计算排期。" };
        }
    }, [tasks, edges, projectStart, workdays, holidays]);
    const plan = planning.plan;
    const today = localDate();
    const week = useMemo(() => {
        if (view !== "week" || !current) return [];
        const rank = { high: 0, normal: 1, low: 2 };
        return current.projects.flatMap(item => {
            try {
                const dates = item.id === project?.id ? plan : schedule(item);
                return dates ? weeklyTasks(item, dates, today).map(entry => ({
                    ...entry, project: item, critical: dates.critical.has(entry.task.id),
                })) : [];
            } catch {
                return [];
            }
        }).sort((a, b) => a.day.localeCompare(b.day) || rank[a.task.priority] - rank[b.task.priority] ||
            a.due.localeCompare(b.due) || Number(b.critical) - Number(a.critical));
    }, [view, current, project?.id, plan, today]);

    function commit(update: (workspace: Workspace) => Workspace) {
        setHistory(previous => {
            if (!previous) return previous;
            const next = update(previous.current);
            return next === previous.current ? previous : { current: next, past: [...previous.past, previous.current], future: [] };
        });
    }

    function edit(update: (value: Project) => Project) {
        commit(workspace => ({
            ...workspace, projects: workspace.projects.map(item => item.id === workspace.active ? update(item) : item),
        }));
    }

    function undo() {
        setHistory(previous => {
            const target = previous?.past.at(-1);
            return previous && target ? { current: target, past: previous.past.slice(0, -1), future: [previous.current, ...previous.future] } : previous;
        });
    }

    function redo() {
        setHistory(previous => {
            const target = previous?.future[0];
            return previous && target ? { current: target, past: [...previous.past, previous.current], future: previous.future.slice(1) } : previous;
        });
    }

    function resetSelection() {
        setSelected(null);
        setSelectedEdge(null);
        setAnnotation(null);
        setFocus(null);
    }

    function addProject(item = newProject()) {
        commit(workspace => ({ projects: [...workspace.projects, item], active: item.id }));
        resetSelection();
        setView("canvas");
    }

    function addTask(position: { x: number; y: number }, task = newTask()) {
        edit(value => ({ ...value, tasks: [...value.tasks, task], positions: { ...value.positions, [task.id]: position } }));
        setSelected(task.id);
        setSelectedEdge(null);
        setAnnotation(null);
        setTool("select");
    }

    function updateTask(id: string, changes: Partial<Task>, projectId = project?.id) {
        commit(workspace => {
            const target = workspace.projects.find(item => item.id === projectId);
            const task = target?.tasks.find(item => item.id === id);
            if (!target || !task || Object.entries(changes).every(([key, value]) => JSON.stringify(task[key as keyof Task]) === JSON.stringify(value))) return workspace;
            const next = { ...target, tasks: target.tasks.map(item => item.id === id ? { ...item, ...changes } : item) };
            return { ...workspace, projects: workspace.projects.map(item => item.id === projectId ? next : item) };
        });
    }

    function removeTask(id: string) {
        edit(value => {
            const positions = { ...value.positions };
            delete positions[id];
            return { ...value, positions, tasks: value.tasks.filter(item => item.id !== id), edges: value.edges.filter(item => item.source !== id && item.target !== id) };
        });
        resetSelection();
    }

    function connect(connection: Connection, prior?: string) {
        if (!project) return;
        const edge = { source: connection.source, target: connection.target };
        const edges = project.edges.filter(item => edgeId(item) !== prior);
        const error = dependencyError(project.tasks, edges, edge);
        if (error) return toast.error(error);
        if (prior === edgeId(edge)) return;
        edit(value => ({ ...value, edges: [...edges, edge] }));
        setSelectedEdge(edgeId(edge));
        setSelected(null);
    }

    function removeEdge(id: string) {
        edit(value => ({ ...value, edges: value.edges.filter(item => edgeId(item) !== id) }));
        setSelectedEdge(null);
    }

    function addAnnotation(item: Annotation) {
        edit(value => ({ ...value, annotations: [...value.annotations, item] }));
        if (item.kind === "note" || item.kind === "frame" || item.kind === "text") {
            setSelected(null);
            setAnnotation(item.id);
            setTool("select");
        }
    }

    function removeAnnotation(id: string) {
        edit(value => ({ ...value, annotations: value.annotations.filter(item => item.id !== id),
            tasks: value.tasks.map(task => task.frameId === id ? { ...task, frameId: undefined } : task),
        }));
        setAnnotation(null);
    }

    function chooseProject(id: string) {
        setHistory(previous => previous && ({ ...previous, current: { ...previous.current, active: id } }));
    }

    function locate(id: string, projectId = project?.id) {
        if (projectId && projectId !== project?.id) chooseProject(projectId);
        setSelected(id);
        setSelectedEdge(null);
        setAnnotation(null);
        setFocus({ id });
        setView("canvas");
    }

    function exportProject() {
        if (!project) return;
        const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `${project.title}.json`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
    }

    async function importProject(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        try {
            const imported = readProject(JSON.parse(await file.text()));
            schedule(imported);
            addProject({ ...imported, id: crypto.randomUUID() });
        } catch (error) {
            toast.error(`导入失败：${error instanceof Error ? error.message : "项目格式无效"}`);
        }
    }

    if (!project || !current || !history) return <p className="huace-view" role="status">{loadError ? "无法读取本地项目。请检查浏览器的存储权限后重新加载。" : "正在读取项目…"}</p>;
    const task = project.tasks.find(item => item.id === selected);
    const chosenAnnotation = project.annotations.find(item => item.id === annotation);
    const edge = project.edges.find(item => edgeId(item) === selectedEdge);

    return <section className="huace" tabIndex={-1} onKeyDown={event => {
        const target = event.target;
        if (target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable)) return;
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
            event.preventDefault();
            if (event.shiftKey) redo(); else undo();
        } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
            event.preventDefault();
            redo();
        } else if ((event.metaKey || event.ctrlKey) && view === "canvas" && event.key.toLowerCase() === "c" && task) {
            taskClipboard.current = { task, position: project.positions[task.id] };
            event.preventDefault();
        } else if ((event.metaKey || event.ctrlKey) && view === "canvas" && event.key.toLowerCase() === "v" && taskClipboard.current) {
            const copied = taskClipboard.current;
            addTask({ x: copied.position.x + 24, y: copied.position.y + 24 }, {
                ...copied.task, id: crypto.randomUUID(), frameId: undefined,
            });
            event.preventDefault();
        } else if (event.key === "Delete" && view === "canvas") {
            if (task) removeTask(task.id);
            else if (edge) removeEdge(edgeId(edge));
            else if (chosenAnnotation) removeAnnotation(chosenAnnotation.id);
        } else if (!event.metaKey && !event.ctrlKey && !event.altKey && view === "canvas") {
            const shortcut: Record<string, Tool> = { v: "select", t: "task", d: "dependency", p: "pen", e: "erase", n: "note", f: "frame", s: "shape", x: "text" };
            const next = shortcut[event.key.toLowerCase()];
            if (next) setTool(next);
        }
    }}>
        <header className="huace-header">
            <strong className="huace-brand">画策</strong>
            <select aria-label="当前项目" value={project.id} onChange={event => {
                const id = event.target.value;
                chooseProject(id);
                resetSelection();
            }}>
                {current.projects.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
            <button type="button" aria-label="新建项目" title="新建项目" onClick={() => addProject()}><Plus size={17} /></button>
            <nav aria-label="项目视图">
                {Object.entries(views).map(([key, label]) => <button key={key} type="button" aria-pressed={view === key}
                    onClick={() => { setView(key as keyof typeof views); setFocus(null); }}>{label}</button>)}
            </nav>
            <div className="huace-actions">
                <button type="button" title="撤销" aria-label="撤销" disabled={!history.past.length} onClick={undo}><Undo2 size={17} /></button>
                <button type="button" title="重做" aria-label="重做" disabled={!history.future.length} onClick={redo}><Redo2 size={17} /></button>
                <button type="button" title="导入项目 JSON" aria-label="导入项目 JSON" onClick={() => fileInput.current?.click()}><Upload size={17} /></button>
                <button type="button" title="导出项目 JSON" aria-label="导出项目 JSON" onClick={exportProject}><Download size={17} /></button>
                <input ref={fileInput} hidden type="file" accept=".json,application/json" onChange={importProject} />
            </div>
        </header>
        {(saveError || planning.error) && <div className="huace-alert" role="alert">{saveError || planning.error}</div>}
        {view === "canvas" && <>
            <div className="huace-toolbar" role="group" aria-label="画布工具">
                <button type="button" onClick={() => {
                    const item = newTask();
                    const last = project.tasks.at(-1);
                    const position = last ? project.positions[last.id] : { x: 48, y: 0 };
                    addTask({ x: position.x, y: position.y + 144 }, item);
                    setFocus({ id: item.id });
                }}>新建任务</button>
                {Object.entries(tools).map(([key, label]) => <button key={key} type="button" aria-pressed={tool === key}
                    onClick={() => setTool(key as Tool)}>{label}</button>)}
                {tool === "shape" && <label>形状 <select value={shape} onChange={event => setShape(event.target.value as Shape)}>
                    {Object.entries(shapes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select></label>}
                {(tool === "pen" || tool === "shape") && <><label>颜色 <input aria-label="笔迹颜色" type="color" value={pen.color} onChange={event => setPen({ ...pen, color: event.target.value })} /></label>
                    <label>粗细 <input aria-label="笔迹粗细" type="range" min="1" max="24" value={pen.width}
                        onChange={event => setPen({ ...pen, width: Number(event.target.value) })} /></label></>}
            </div>
            <div className="huace-editor">
                <PlanningCanvas key={project.id} project={project} plan={plan} selected={selected} selectedEdge={selectedEdge} tool={tool} pen={pen} shape={shape} focusRequest={focus}
                    onSelect={id => { setSelected(id); setSelectedEdge(null); setAnnotation(null); }}
                    onSelectEdge={id => { setSelectedEdge(id); if (id) { setSelected(null); setAnnotation(null); } }}
                    onCreate={addTask} onMove={(id, position) => edit(value => ({ ...value, positions: { ...value.positions, [id]: position } }))}
                    onRename={(id, title) => updateTask(id, { title })} onConnect={connect} onAnnotate={addAnnotation} onErase={removeAnnotation}
                    onEditAnnotation={id => { setAnnotation(id); setSelected(null); setSelectedEdge(null); }} />
                {task && <TaskDetails key={task.id} task={task} project={project} date={plan?.dates.get(task.id)}
                    onUpdate={changes => updateTask(task.id, changes)} onDelete={() => removeTask(task.id)}
                    onConnect={target => connect({ source: task.id, target, sourceHandle: null, targetHandle: null })} />}
                {edge && <aside className="huace-inspector"><h2>完成后开始</h2>
                    <p>{project.tasks.find(item => item.id === edge.source)?.title} → {project.tasks.find(item => item.id === edge.target)?.title}</p>
                    <Field label="重连到"><select value={edge.target} onChange={event =>
                        connect({ source: edge.source, target: event.target.value, sourceHandle: null, targetHandle: null }, edgeId(edge))}>
                        {project.tasks.filter(item => item.id !== edge.source).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                    </select></Field>
                    <button className="huace-delete" type="button" onClick={() => removeEdge(edgeId(edge))}>删除依赖</button>
                </aside>}
                {chosenAnnotation && chosenAnnotation.kind !== "stroke" && chosenAnnotation.kind !== "shape" && <aside className="huace-inspector">
                    <Field label={chosenAnnotation.kind === "note" ? "便签" : chosenAnnotation.kind === "text" ? "文字" : "分区名称"}><textarea aria-label={chosenAnnotation.kind === "note" ? "便签" : chosenAnnotation.kind === "text" ? "文字" : "分区名称"} value={chosenAnnotation.text} onChange={event => {
                        const text = event.target.value;
                        edit(value => ({ ...value, annotations: value.annotations.map(item =>
                            item.id === chosenAnnotation.id && item.kind !== "stroke" && item.kind !== "shape" ? { ...item, text } : item) }));
                    }} /></Field>
                    <button className="huace-delete" type="button" onClick={() => removeAnnotation(chosenAnnotation.id)}>删除</button>
                </aside>}
            </div>
        </>}
        {view === "gantt" && plan && <Gantt project={project} plan={plan} selected={selected} onLocate={locate} onUpdate={updateTask} />}
        {view === "week" && <div className="huace-view">
            <div className="huace-view-header"><strong>本周待办</strong><span>{week.length} 项</span></div>
            {!week.length && <p>本周没有待办任务。</p>}
            {[...new Set(week.map(item => item.day))].map(day => <section className="huace-week" key={day}>
                <h2>{day}</h2>
                {week.filter(item => item.day === day).map(item => <div className="huace-week-item" key={`${item.project.id}:${item.task.id}`}>
                    <input type="checkbox" aria-label={`完成 ${item.task.title}（${item.project.title}）`} checked={false}
                        onChange={() => updateTask(item.task.id, { status: "done" }, item.project.id)} />
                    <button type="button" onClick={() => locate(item.task.id, item.project.id)}>{item.task.title}</button>
                    <span>{item.project.title}</span><span>{item.task.estimate} 工作日</span><span>{item.labels.join(" · ")}</span>
                </div>)}
            </section>)}
        </div>}
        {view === "settings" && <div className="huace-view huace-settings">
            <Field label="项目名称"><input key={project.id} defaultValue={project.title} onBlur={event => {
                const title = event.target.value.trim();
                if (title && title !== project.title) edit(value => ({ ...value, title }));
                else event.target.value = project.title;
            }} /></Field>
            <Field label="项目开始"><input type="date" value={project.start} onChange={event => {
                const start = event.target.value;
                if (start) edit(value => ({ ...value, start }));
            }} /></Field>
            <fieldset><legend>工作日</legend>
                {["日", "一", "二", "三", "四", "五", "六"].map((label, day) => <label key={day}>
                    <input type="checkbox" checked={project.workdays.includes(day)} onChange={event => {
                        const workdays = event.target.checked ? [...project.workdays, day] : project.workdays.filter(item => item !== day);
                        if (workdays.length) edit(value => ({ ...value, workdays }));
                        else toast.error("至少保留一个工作日。");
                    }} /> 周{label}
                </label>)}
            </fieldset>
            <Field label="节假日（每行一个 YYYY-MM-DD）"><textarea key={`${project.id}:${project.holidays.join(",")}`} defaultValue={project.holidays.join("\n")} onBlur={event => {
                const holidays = [...new Set(event.target.value.split(/\s+/).filter(Boolean))];
                try { readProject({ ...project, holidays }); }
                catch { toast.error("请输入有效的节假日日期。"); return; }
                if (JSON.stringify(holidays) !== JSON.stringify(project.holidays)) edit(value => ({ ...value, holidays }));
            }} /></Field>
            <Field label="一周起始日"><select value={project.weekStart} onChange={event => {
                const weekStart = event.target.value === "1" ? 1 : 0;
                edit(value => ({ ...value, weekStart }));
            }}><option value="1">周一</option><option value="0">周日</option></select></Field>
            <button type="button" className="huace-delete" onClick={() => {
                if (!window.confirm(`删除项目「${project.title}」？`)) return;
                const projects = current.projects.filter(item => item.id !== project.id);
                const next = projects[0] ?? newProject();
                commit(() => ({ projects: projects.length ? projects : [next], active: next.id }));
                resetSelection();
                setView("canvas");
            }}>删除项目</button>
        </div>}
    </section>;
}
