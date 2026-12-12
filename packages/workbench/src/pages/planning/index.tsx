import { FrameActions } from "./frame-actions";
import { FrameLinks } from "./frame-links";
import { arrange, collect, frames, layouts, owner, replaceFrame } from "./frames";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import localforage from "localforage";
import { toast } from "sonner";
import {
    CalendarDays, ChartGantt, CircleCheck, Download, Eraser, GitBranch, LayoutGrid, ListChecks, MousePointer2, PenLine,
    Plus, Redo2, Shapes, SlidersHorizontal, SquareDashed, StickyNote, TriangleAlert, Type, Undo2, Upload, Workflow,
} from "lucide-react";
import type { Connection } from "@xyflow/react";
import { PlanningCanvas, tools, type Tool } from "./canvas";
import { combineChinaDays, loadChinaCalendarYear, projectCalendarYears, type ChinaYearResult } from "./china-calendar";
import { ProjectCalendar } from "./project-calendar";
import { Gantt } from "./gantt";
import { DependencyDetails, Field, TaskDetails } from "./details";
import { validateLinks, scheduledEdges, dependencyError, edgeId, localDate, newProject, newTask, readProject, shapes, type Shape, type Annotation, type Dependency, type Project, type Task } from "./model";
import { schedule, weeklyTasks } from "./scheduler";
import "./planning.css";

const storage = localforage.createInstance({ name: "huace", storeName: "planning", driver: localforage.INDEXEDDB });
const storageKey = "projects-v1";
let pendingSave = Promise.resolve();
const views = { canvas: "画布", gantt: "甘特图", week: "本周", settings: "项目设置" } as const;
const viewIcons = { canvas: LayoutGrid, gantt: ChartGantt, week: ListChecks, settings: SlidersHorizontal };
const toolIcons = { select: MousePointer2, task: LayoutGrid, dependency: GitBranch, pen: PenLine, erase: Eraser, shape: Shapes, text: Type, note: StickyNote, frame: SquareDashed };
type Workspace = { projects: Project[]; active: string };
type StoredWorkspace = Workspace & { revision?: string };
type History = { past: Workspace[]; current: Workspace; future: Workspace[] };
const makeHistory = (current: Workspace): History => ({ past: [], current, future: [] });

export default function PlanningPage({ excel = false }: { excel?: boolean }) {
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
    const [excelBusy, setExcelBusy] = useState(false);
    const [excelMessage, setExcelMessage] = useState("");
    const [excelError, setExcelError] = useState("");
    const [exportSelection, setExportSelection] = useState("");
    const excelInput = useRef<HTMLInputElement>(null);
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

    const [calendarYears, setCalendarYears] = useState<Record<number, ChinaYearResult>>({});
    const [calendarBrowse, setCalendarBrowse] = useState<{ projectId: string; month: string }>();
    const calendarMonth = calendarBrowse && calendarBrowse.projectId === project?.id
        ? calendarBrowse.month : project?.start.slice(0, 7);
    const calendarYear = Number(calendarMonth?.slice(0, 4));
    const chinaDays = useMemo(() => combineChinaDays(Object.values(calendarYears)), [calendarYears]);
    const today = localDate();
    const tasks = project?.tasks;
    const edges = project?.edges;
    const frameLinks = project?.frameLinks;
    const projectStart = project?.start;
    const workdays = project?.workdays;
    const holidays = project?.holidays;
    const planning = useMemo(() => {
        try {
            const inputs = tasks && edges && projectStart && workdays && holidays;
            return { plan: inputs ? schedule({ tasks, edges, frameLinks, start: projectStart, workdays, holidays }, chinaDays) : null, error: "" };
        } catch (error) {
            return { plan: null, error: error instanceof Error ? error.message : "无法计算排期。" };
        }
    }, [tasks, edges, frameLinks, projectStart, workdays, holidays, chinaDays]);
    const plan = planning.plan;
    const otherPlans = useMemo(() => {
        const plans = new Map<string, ReturnType<typeof schedule>>();
        if (view !== "week" && !excel) return plans;
        for (const item of current?.projects ?? []) {
            if (item.id === project?.id) continue;
            try { plans.set(item.id, schedule(item, chinaDays)); }
            catch { continue; }
        }
        return plans;
    }, [view, excel, current?.projects, project?.id, chinaDays]);
    const missingYears = new Set<number>();
    for (const item of current?.projects ?? []) {
        const dates = item.id === project?.id ? plan?.dates : otherPlans.get(item.id)?.dates;
        for (const year of projectCalendarYears(item, today, dates)) {
            if (!calendarYears[year]) missingYears.add(year);
        }
    }
    if (view === "settings" && calendarMonth && !calendarYears[calendarYear]) missingYears.add(calendarYear);
    const requestedYears = [...missingYears].join(",");
    useEffect(() => {
        if (!requestedYears) return;
        let active = true;
        for (const year of requestedYears.split(",").map(Number)) {
            void loadChinaCalendarYear(year).then(result => {
                if (active) setCalendarYears(previous => ({ ...previous, [year]: result }));
            });
        }
        return () => { active = false; };
    }, [requestedYears]);
    const week = useMemo(() => {
        if (view !== "week" || !current) return [];
        const rank = { high: 0, normal: 1, low: 2 };
        return current.projects.flatMap(item => {
            try {
                const dates = item.id === project?.id ? plan : otherPlans.get(item.id);
                return dates ? weeklyTasks(item, dates, today).map(entry => ({
                    ...entry, project: item, critical: dates.critical.has(entry.task.id),
                })) : [];
            } catch {
                return [];
            }
        }).sort((a, b) => a.day.localeCompare(b.day) || rank[a.task.priority] - rank[b.task.priority] ||
            a.due.localeCompare(b.due) || Number(b.critical) - Number(a.critical));
    }, [view, current, project?.id, plan, otherPlans, today]);

    function commit(update: (workspace: Workspace) => Workspace) {
        setHistory(previous => {
            if (!previous) return previous;
            const next = update(previous.current);
            return next === previous.current ? previous : { current: next, past: [...previous.past, previous.current], future: [] };
        });
    }

    function validLinks(next: Project) {
        if (!next.frameLinks?.length) return true;
        try {
            validateLinks(next);
            schedule(next, chinaDays);
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "分区依赖无效");
            return false;
        }
    }

    function edit(update: (value: Project) => Project) {
        if (!project) return false;
        const next = update(project);
        if (next === project || !validLinks(next)) return false;
        commit(workspace => ({
            ...workspace, projects: workspace.projects.map(item => item === project ? next : item),
        }));
        return true;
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
        edit(value => ({ ...value, tasks: [...value.tasks, { ...task, frameId: task.frameId ?? owner(value, position) }], positions: { ...value.positions, [task.id]: position } }));
        setSelected(task.id);
        setSelectedEdge(null);
        setAnnotation(null);
        setTool("select");
    }

    function updateTask(id: string, changes: Partial<Task>, projectId = project?.id) {
        if ("frameId" in changes && project && projectId === project.id &&
            !validLinks({ ...project, tasks: project.tasks.map(t => t.id === id ? { ...t, ...changes } : t) })) return;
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
            return { ...value, frameLinks: value.frameLinks?.filter(l => l.source !== id && l.target !== id), positions, tasks: value.tasks.filter(item => item.id !== id).map(item => item.parentId === id ? { ...item, parentId: undefined } : item), edges: value.edges.filter(item => item.source !== id && item.target !== id) };
        });
        resetSelection();
    }

    function connect(connection: Connection, prior?: string) {
        if (!project) return;
        const original = project.edges.find(item => edgeId(item) === prior);
        const edge = { ...original, source: connection.source, target: connection.target };
        const edges = project.edges.filter(item => edgeId(item) !== prior);
        const error = dependencyError(project.tasks, edges, edge);
        if (error) return toast.error(error);
        if (prior === edgeId(edge)) return;
        if (edit(value => ({ ...value, edges: [...edges, edge] }))) openEdge(edgeId(edge));
    }

    function openEdge(id: string) {
        setSelectedEdge(id);
        setSelected(null);
        setAnnotation(null);
    }

    function updateEdge(id: string, changes: Pick<Dependency, "type" | "lag" | "color" | "shape" | "size" | "arrow">) {
        if (!project) return false;
        const edge = project.edges.find(item => edgeId(item) === id);
        if (!edge) return false;
        const next = { ...edge, ...changes };
        const scheduleChanged = (next.type ?? "FS") !== (edge.type ?? "FS") || (next.lag ?? 0) !== (edge.lag ?? 0);
        if (!scheduleChanged && next.color === edge.color && next.shape === edge.shape
            && next.size === edge.size && next.arrow === edge.arrow) return true;
        const edges = project.edges.map(item => item === edge ? next : item);
        try {
            if (plan && scheduleChanged) schedule({ ...project, edges }, chinaDays);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "无法计算排期。");
            return false;
        }
        edit(value => ({ ...value, edges }));
        return true;
    }

    function removeEdge(id: string) {
        edit(value => ({ ...value, edges: value.edges.filter(item => edgeId(item) !== id) }));
        setSelectedEdge(null);
    }

    function addAnnotation(item: Annotation) {
        edit(value => {
            const next = { ...value, annotations: [...value.annotations, item] };
            return item.kind === "frame" ? collect(next, item) : next;
        });
        setSelectedEdge(null);
        if (item.kind === "note" || item.kind === "frame" || item.kind === "text") {
            setSelected(null);
            setAnnotation(item.id);
            setTool("select");
        }
    }

    function removeAnnotation(id: string) {
        if (project && frames(project).some(f => f.id === id && f.locked)) return toast.error("请先解锁分区");
        edit(value => ({ ...value, annotations: value.annotations.filter(item => item.id !== id),
            frameLinks: value.frameLinks?.filter(l => l.source !== id && l.target !== id),
            tasks: value.tasks.map(task => task.frameId === id ? { ...task, frameId: undefined } : task),
        }));
        setAnnotation(null);
    }

    function chooseProject(id: string) {
        setHistory(previous => previous && ({ ...previous, current: { ...previous.current, active: id } }));
    }

    function locate(id: string, projectId = project?.id) {
        if (projectId && projectId !== project?.id) chooseProject(projectId);
        const target = current?.projects.find(p => p.id === projectId);
        if (target) {
            const frameId = target.tasks.find(t => t.id === id)?.frameId;
            const frame = frames(target).find(f => f.id === frameId && f.collapsed);
            if (frame) commit(w => ({ ...w, projects: w.projects.map(p => p === target ? replaceFrame(p, { ...frame, collapsed: false }) : p) }));
        }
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
            schedule(imported, chinaDays);
            addProject({ ...imported, id: crypto.randomUUID() });
        } catch (error) {
            toast.error(`导入失败：${error instanceof Error ? error.message : "项目格式无效"}`);
        }
    }

    async function importExcel(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file || excelBusy) return;
        setExcelBusy(true);
        setExcelMessage("");
        setExcelError("");
        try {
            const { readTasksExcel } = await import("./excel");
            const { projects, linkedParents, unlinkedParents } = await readTasksExcel(await file.arrayBuffer());
            commit(workspace => ({ projects: [...workspace.projects, ...projects], active: projects[0].id }));
            resetSelection();
            setView("canvas");
            setExportSelection("");
            const count = projects.reduce((total, item) => total + item.tasks.length, 0);
            const warning = unlinkedParents ? ` ${unlinkedParents} 条父记录未能关联，原值已保留。` : "";
            const undated = projects.reduce((total, item) => total + item.tasks.filter(task => !task.pinnedStart || !task.pinnedEnd).length, 0);
            const estimated = undated ? ` ${undated} 项任务的日期由画策补算。` : "";
            setExcelMessage(`已导入 ${projects.length} 个项目、${count} 项任务、${linkedParents} 条父子关系。画布和甘特图已生成。${estimated}${warning}`);
        } catch (error) {
            setExcelError(`导入失败：${error instanceof Error ? error.message : "无法读取 Excel 工作簿。"}`);
        } finally {
            setExcelBusy(false);
        }
    }

    async function exportExcel(projects: Project[]) {
        setExcelBusy(true);
        setExcelError("");
        try {
            const { writeTasksExcel } = await import("./excel");
            const buffer = await writeTasksExcel(projects, chinaDays);
            const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
            const { saveAs } = await import("file-saver");
            saveAs(blob, "项目与任务管理.xlsx");
        } catch (error) {
            setExcelError(`导出失败：${error instanceof Error ? error.message : "无法生成 Excel 工作簿。"}`);
        } finally {
            setExcelBusy(false);
        }
    }

    if (!project || !current || !history) return <p className="huace-view" role="status">{loadError ? "无法读取本地项目。请检查浏览器的存储权限后重新加载。" : "正在读取项目…"}</p>;
    if (excel) {
        const exportable = current.projects.filter(item => item.tasks.length > 0);
        const selectedId = exportable.some(item => item.id === exportSelection) ? exportSelection : "";
        const output = selectedId ? exportable.filter(item => item.id === selectedId) : exportable;
        return <section className="h-full overflow-auto bg-background p-6 text-foreground sm:p-8" aria-labelledby="project-tasks-title">
            <div className="mx-auto max-w-3xl space-y-6">
                <h1 id="project-tasks-title" className="text-2xl font-semibold">项目任务</h1>
                {saveError && <p className="text-sm text-destructive" role="alert">{saveError}</p>}
                {excelError && <p className="text-sm text-destructive" role="alert">{excelError}</p>}
                <section className="space-y-4 rounded-lg border border-border p-5" aria-labelledby="import-tasks-title">
                    <div className="space-y-1">
                        <h2 id="import-tasks-title" className="font-medium">导入 Excel</h2>
                        <p className="text-sm text-muted-foreground">导入《项目与任务管理》格式的 .xlsx 文件，按「所属项目」创建画策项目，生成任务流程图和甘特图。「父记录」用于关联同项目的父子任务。</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button type="button" disabled={excelBusy} onClick={() => excelInput.current?.click()}>
                            <Upload size={16} />选择 Excel 文件
                        </Button>
                        <Button asChild variant="outline"><Link to="/planning">打开画策</Link></Button>
                        <input ref={excelInput} hidden type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={importExcel} />
                    </div>
                    <p role="status" className="text-sm text-muted-foreground">{excelBusy ? "正在处理 Excel…" : excelMessage}</p>
                </section>
                <section className="space-y-4 rounded-lg border border-border p-5" aria-labelledby="export-tasks-title">
                    <div className="space-y-1">
                        <h2 id="export-tasks-title" className="font-medium">导出 Excel</h2>
                        <p className="text-sm text-muted-foreground">按「✅ 任务」工作表的 18 列导出，可选单个项目或全部项目。</p>
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                            导出范围
                            <select className="h-9 rounded-md border border-input bg-background px-2" value={selectedId} disabled={excelBusy || !exportable.length}
                                onChange={event => setExportSelection(event.target.value)}>
                                <option value="">全部项目</option>
                                {exportable.map(item => <option key={item.id} value={item.id}>{item.title}（{item.tasks.length} 项）</option>)}
                            </select>
                        </label>
                        <Button type="button" variant="outline" disabled={excelBusy || !output.length} onClick={() => void exportExcel(output)}>
                            <Download size={16} />下载 Excel
                        </Button>
                    </div>
                    {!exportable.length && <p className="text-sm text-muted-foreground">暂无可导出的任务。</p>}
                </section>
            </div>
        </section>;
    }
    const task = project.tasks.find(item => item.id === selected);
    const chosenAnnotation = project.annotations.find(item => item.id === annotation);
    const edge = project.edges.find(item => edgeId(item) === selectedEdge);
    const done = project.tasks.filter(item => item.status === "done").length;
    const conflicts = plan ? [...plan.dates.values()].filter(item => item.conflicts.length).length : 0;

    function createTask() {
        const item = newTask();
        const last = project!.tasks.at(-1);
        const position = last ? project!.positions[last.id] : { x: 64, y: 0 };
        addTask({ x: position.x, y: position.y + 180 }, item);
        setFocus({ id: item.id });
    }

    return <section className="huace" tabIndex={-1} onKeyDown={event => {
        const target = event.target;
        if (target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable || target.closest(".huace-edge-menu"))) return;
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
                ...copied.task, id: crypto.randomUUID(), frameId: undefined, parentId: undefined, wbs: undefined,
            });
            event.preventDefault();
        } else if (event.key === "Escape" && view === "canvas") {
            resetSelection();
            setTool("select");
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
            <div className="huace-project-picker">
                <span className="huace-project-icon" aria-hidden="true"><Workflow size={19} /></span>
                <label><span>画策</span><select aria-label="当前项目" value={project.id} onChange={event => {
                    chooseProject(event.target.value);
                    resetSelection();
                }}>
                    {current.projects.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                </select></label>
                <button className="huace-icon-button" type="button" aria-label="新建项目" title="新建项目" onClick={() => addProject()}><Plus size={17} /></button>
            </div>
            <nav aria-label="项目视图">
                {(Object.keys(views) as (keyof typeof views)[]).map(key => {
                    const Icon = viewIcons[key];
                    return <button key={key} type="button" aria-pressed={view === key}
                        onClick={() => { setView(key); setFocus(null); }}><Icon size={16} />{views[key]}</button>;
                })}
            </nav>
            <div className="huace-actions">
                <button className="huace-icon-button" type="button" title="撤销" aria-label="撤销" disabled={!history.past.length} onClick={undo}><Undo2 size={17} /></button>
                <button className="huace-icon-button" type="button" title="重做" aria-label="重做" disabled={!history.future.length} onClick={redo}><Redo2 size={17} /></button>
                <button className="huace-icon-button" type="button" title="导入项目 JSON" aria-label="导入项目 JSON" onClick={() => fileInput.current?.click()}><Upload size={17} /></button>
                <button className="huace-icon-button" type="button" title="导出项目 JSON" aria-label="导出项目 JSON" onClick={exportProject}><Download size={17} /></button>
                <input ref={fileInput} hidden type="file" accept=".json,application/json" onChange={importProject} />
            </div>
        </header>
        {(saveError || planning.error) && <div className="huace-alert" role="alert">{saveError || planning.error}</div>}
        {view === "canvas" && <>
            <div className="huace-project-summary" aria-label="项目概况">
                <span><ListChecks size={15} /><strong>{project.tasks.length}</strong> 项任务</span>
                <span><GitBranch size={15} /><strong>{project.edges.length + (frameLinks?.filter(l => l.type).length ?? 0)}</strong> 条依赖</span>
                <span><CircleCheck size={15} /><strong>{done}</strong> 项已完成</span>
                {conflicts > 0 && <span className="huace-summary-conflict"><TriangleAlert size={15} /><strong>{conflicts}</strong> 项冲突</span>}
                {plan?.finish && <span className="huace-project-finish"><CalendarDays size={15} />预计完工 <strong>{plan.finish}</strong></span>}
            </div>
            <div className="huace-toolbar" role="group" aria-label="画布工具">
                <button className="huace-primary" type="button" onClick={createTask}><Plus size={17} />新建任务</button>
                {([["select", "task", "dependency"], ["pen", "erase", "shape", "text", "note", "frame"]] as const).map((group, index) =>
                    <div className="huace-tool-group" key={index}>{group.map(key => {
                        const Icon = toolIcons[key];
                        return <button key={key} type="button" aria-pressed={tool === key} onClick={() => setTool(key)}><Icon size={15} />{tools[key]}</button>;
                    })}</div>)}
                {tool === "dependency" && <span className="huace-tool-hint">从前置任务右侧拖到后继任务左侧</span>}
                {tool === "shape" && <label>形状 <select value={shape} onChange={event => setShape(event.target.value as Shape)}>
                    {Object.entries(shapes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select></label>}
                {(tool === "pen" || tool === "shape") && <><label>颜色 <input aria-label="笔迹颜色" type="color" value={pen.color} onChange={event => setPen({ ...pen, color: event.target.value })} /></label>
                    <label>粗细 <input aria-label="笔迹粗细" type="range" min="1" max="24" value={pen.width}
                        onChange={event => setPen({ ...pen, width: Number(event.target.value) })} /></label></>}
            </div>
            <div className="huace-editor">
                {!project.tasks.length && !project.annotations.length && tool === "select" && <div className="huace-empty">
                    <span><Workflow size={25} /></span>
                    <h2>创建第一项任务</h2>
                    <p>拖动任务右侧连接点，建立前置与后继关系。</p>
                    <button className="huace-primary" type="button" onClick={createTask}><Plus size={17} />新建任务</button>
                </div>}
                <PlanningCanvas annotation={annotation} saveFrame={next => edit(() => next)} key={project.id} project={project} plan={plan} selected={selected} selectedEdge={selectedEdge} tool={tool} pen={pen} shape={shape} focusRequest={focus}
                    onSelect={id => { setSelected(id); setSelectedEdge(null); setAnnotation(null); }}
                    onSelectEdge={id => { setSelectedEdge(id); if (id) { setSelected(null); setAnnotation(null); } }}
                    onEdgeColorChange={(id, color) => updateEdge(id, { color })}
                    onCreate={addTask} onMove={(id, position) => edit(value => ({ ...value,
                        tasks: value.tasks.map(t => t.id === id ? { ...t, frameId: owner(value, position) } : t),
                        positions: { ...value.positions, [id]: position } }))}
                    onRename={(id, title) => updateTask(id, { title })} onConnect={connect} onAnnotate={addAnnotation} onErase={removeAnnotation}
                    onEditAnnotation={id => { setAnnotation(id); setSelected(null); setSelectedEdge(null); }} />
                {task && <TaskDetails key={task.id} task={task} project={project} plan={plan}
                    onUpdate={changes => updateTask(task.id, changes)} onDelete={() => removeTask(task.id)}
                    onConnect={(id, direction) => connect({
                        source: direction === "incoming" ? id : task.id, target: direction === "incoming" ? task.id : id,
                        sourceHandle: null, targetHandle: null,
                    })} onOpen={openEdge} onClose={resetSelection} />}
                {edge && <DependencyDetails key={edgeId(edge)} edge={edge} project={project} plan={plan}
                    onUpdate={changes => updateEdge(edgeId(edge), changes)}
                    onReconnect={target => connect({ source: edge.source, target, sourceHandle: null, targetHandle: null }, edgeId(edge))}
                    onLocate={locate} onDelete={() => removeEdge(edgeId(edge))} onClose={resetSelection} />}
                {chosenAnnotation && chosenAnnotation.kind !== "stroke" && chosenAnnotation.kind !== "shape" && <aside className="huace-inspector">
                    <Field label={chosenAnnotation.kind === "note" ? "便签" : chosenAnnotation.kind === "text" ? "文字" : "分区名称"}><textarea aria-label={chosenAnnotation.kind === "note" ? "便签" : chosenAnnotation.kind === "text" ? "文字" : "分区名称"} value={chosenAnnotation.text} onChange={event => {
                        const text = event.target.value;
                        edit(value => ({ ...value, annotations: value.annotations.map(item =>
                            item.id === chosenAnnotation.id && item.kind !== "stroke" && item.kind !== "shape" ? { ...item, text } : item) }));
                    }} /></Field>
                    {chosenAnnotation.kind === "frame" && <>
                        <div>{project.tasks.filter(t => t.frameId === chosenAnnotation.id).length} 项任务 · 拖动标题整体移动</div>
                        <div className="flex flex-wrap gap-2">
                            <button onClick={() => edit(p => replaceFrame(p, { ...chosenAnnotation, collapsed: !chosenAnnotation.collapsed }))}>{chosenAnnotation.collapsed ? "展开" : "折叠"}</button>
                            <button onClick={() => edit(p => replaceFrame(p, { ...chosenAnnotation, locked: !chosenAnnotation.locked }))}>{chosenAnnotation.locked ? "解锁" : "锁定位置"}</button>
                        </div>
                        {!chosenAnnotation.locked && <>
                            <button onClick={() => {
                                const task = { ...newTask(), frameId: chosenAnnotation.id };
                                edit(p => {
                                    const members = p.tasks.filter(t => t.frameId === chosenAnnotation.id);
                                    const x = chosenAnnotation.position.x + 32;
                                    const y = Math.max(chosenAnnotation.position.y + 64, ...members.map(t => p.positions[t.id].y + 200));
                                    return arrange({ ...p, tasks: [...p.tasks, task], positions: { ...p.positions, [task.id]: { x, y } } }, chosenAnnotation, "适应任务");
                                });
                            }}>在分区内添加任务</button>
                            <button onClick={() => edit(p => collect(p, chosenAnnotation))}>收纳框内未分区任务</button>
                            <FrameActions key={chosenAnnotation.id} frame={chosenAnnotation} project={project} save={next => edit(() => next)} />
                            <h2>整理任务</h2>
                            <div className="flex flex-wrap gap-2">{layouts.map(mode => <button key={mode}
                                onClick={() => edit(p => arrange(p, chosenAnnotation, mode))}>{mode}</button>)}</div>
                        </>}
                        <FrameLinks key={chosenAnnotation.id} frame={chosenAnnotation} project={project} save={next => edit(() => next)} />
                    </>}
                    <button className="huace-delete" type="button" onClick={() => removeAnnotation(chosenAnnotation.id)}>{chosenAnnotation.kind === "frame" ? "解散分区，保留任务" : "删除"}</button>
                </aside>}
            </div>
        </>}
        {view === "gantt" && plan && <Gantt key={project.id} project={{ ...project, edges: scheduledEdges(project) }} chinaDays={chinaDays} plan={plan} selected={selected} onLocate={locate} onUpdate={updateTask} />}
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
                if (start) {
                    edit(value => ({ ...value, start }));
                    setCalendarBrowse({ projectId: project.id, month: start.slice(0, 7) });
                }
            }} /></Field>
            <ProjectCalendar project={project} month={calendarMonth ?? project.start.slice(0, 7)} chinaDays={chinaDays}
                result={calendarYears[calendarYear]}
                onMonthChange={month => setCalendarBrowse({ projectId: project.id, month })}
                onSelect={start => { if (start !== project.start) edit(value => ({ ...value, start })); }}
                onRetry={() => setCalendarYears(previous => {
                    const next = { ...previous };
                    delete next[calendarYear];
                    return next;
                })} />
            <fieldset><legend>常规工作日</legend>
                {["日", "一", "二", "三", "四", "五", "六"].map((label, day) => <label key={day}>
                    <input type="checkbox" checked={project.workdays.includes(day)} onChange={event => {
                        const workdays = event.target.checked ? [...project.workdays, day] : project.workdays.filter(item => item !== day);
                        if (workdays.length) edit(value => ({ ...value, workdays }));
                        else toast.error("至少保留一个工作日。");
                    }} /> 周{label}
                </label>)}
            </fieldset>
            <Field label="自定义休息日（每行一个 YYYY-MM-DD）"><textarea key={`${project.id}:${project.holidays.join(",")}`} defaultValue={project.holidays.join("\n")} onBlur={event => {
                const holidays = [...new Set(event.target.value.split(/\s+/).filter(Boolean))];
                try { readProject({ ...project, holidays }); }
                catch { toast.error("请输入有效的休息日日期。"); return; }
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
