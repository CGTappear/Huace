import { LinkLines } from "./frame-links";
import { FrameBox } from "./frame-box";
import { frames } from "./frames";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import {
    Controls, Handle, Position, ReactFlow, ReactFlowProvider,
    ViewportPortal, useReactFlow, useViewportStore, type Connection, type Edge, type Node, type NodeProps, type OnNodesChange,
} from "@xyflow/react";
import { ArrowRight, CalendarDays, Diamond, GitBranch, TriangleAlert, UserRound } from "lucide-react";
import { getStroke } from "perfect-freehand";
import { dependencyKinds, dependencyLabel, edgeId, statuses, taskKind, taskKinds, taskLabel, taskProgress, type Annotation, type Dependency, type DependencyColor, type Project, type Shape, type Task } from "./model";
import { dependencyEdgeTypes, dependencyStroke, lineWidth, type CanvasDependency } from "./dependency-edge";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import type { schedule } from "./scheduler";
import "@xyflow/react/dist/style.css";

export const tools = { select: "选择", task: "放置任务", dependency: "依赖", pen: "画笔", erase: "橡皮", shape: "形状", text: "文字", note: "便签", frame: "分区" } as const;
export type Tool = keyof typeof tools;

const taskCardWidth = 224;
type TaskNode = Node<{
    task: Task;
    date?: { start: string; end: string };
    critical: boolean;
    conflict: boolean;
    muted: boolean;
    incoming: number;
    outgoing: number;
    onRename: (id: string, title: string) => void;
}, "task">;

function TaskCard({ data, selected }: NodeProps<TaskNode>) {
    const { task, date, critical, conflict, muted, incoming, outgoing } = data;
    const [editing, setEditing] = useState(false);
    const progress = taskProgress(task);
    const kind = taskKind(task);
    return <article className="huace-task" data-selected={selected} data-status={task.status} data-muted={muted} data-conflict={conflict}>
        <Handle type="target" position={Position.Left} aria-label="前置依赖连接点" title="前置任务连入这里" />
        <div className="huace-task-top">
            <span className="huace-task-code">{kind === "milestone" && <Diamond size={12} />}{task.wbs || taskKinds[kind]}</span>
            <span className="huace-task-status" data-status={task.status}>{statuses[task.status]}</span>
        </div>
        {editing ? <input className="nodrag nopan" aria-label="编辑任务标题" defaultValue={task.title} autoFocus
            onBlur={event => {
                setEditing(false);
                data.onRename(task.id, event.currentTarget.value.trim() || "未命名任务");
            }}
            onKeyDown={event => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                    event.currentTarget.value = task.title;
                    event.currentTarget.blur();
                }
            }} /> : <strong onDoubleClick={() => setEditing(true)}>{task.title || "未命名任务"}</strong>}
        <div className="huace-task-person"><UserRound size={13} /><span title={[task.department, task.assignee].filter(Boolean).join(" · ")}>
            {[task.department, task.assignee].filter(Boolean).join(" · ") || "未分配负责人"}
        </span><span>{task.estimate} 日</span></div>
        <div className="huace-task-meta">
            {date && <span title={`${date.start} → ${date.end}`}><CalendarDays size={13} />{date.start.slice(5)}<ArrowRight size={11} />{date.end.slice(5)}</span>}
            {conflict ? <span className="huace-task-warn" title="排期冲突"><TriangleAlert size={14} />冲突</span>
                : critical && <span className="huace-task-critical" title="关键路径"><GitBranch size={13} />关键</span>}
        </div>
        <div className="huace-task-footer">
            <span title={`前置 ${incoming} 项，后继 ${outgoing} 项`}><small>前</small> {incoming} <ArrowRight size={11} /> <small>后</small> {outgoing}</span>
            <div className="huace-task-progress"><progress aria-label="实际进度" value={progress} max={100} /><span>{progress}%</span></div>
        </div>
        <Handle type="source" position={Position.Right} aria-label="后继依赖连接点" title="从这里连向后继任务" />
    </article>;
}

const nodeTypes = { task: TaskCard };
type Props = {
    project: Project;
    annotation: string | null;
    saveFrame: (value: Project) => void;
    plan: ReturnType<typeof schedule> | null;
    selected: string | null;
    selectedEdge: string | null;
    tool: Tool;
    pen: { color: string; width: number };
    shape: Shape;
    focusRequest: { id: string } | null;
    onSelect: (id: string | null) => void;
    onRename: (id: string, title: string) => void;
    onSelectEdge: (id: string | null) => void;
    onEdgeColorChange: (id: string, color?: DependencyColor) => void;
    onCreate: (point: { x: number; y: number }) => void;
    onMove: (id: string, point: { x: number; y: number }) => void;
    onConnect: (connection: Connection, prior?: string) => void;
    onAnnotate: (annotation: Annotation) => void;
    onErase: (id: string) => void;
    onEditAnnotation: (id: string) => void;
};

function strokePath(points: [number, number, number][], width: number) {
    const outline = getStroke(points, { size: width, simulatePressure: false });
    return outline.length ? `M ${outline.map(([x, y]) => `${x},${y}`).join(" L ")} Z` : undefined;
}

function graphRelations(edges: Dependency[], selected: string | null, selectedEdge: string | null) {
    const incoming = new Map<string, Dependency[]>();
    const outgoing = new Map<string, Dependency[]>();
    for (const edge of edges) {
        const predecessors = incoming.get(edge.target) ?? [];
        const successors = outgoing.get(edge.source) ?? [];
        predecessors.push(edge);
        successors.push(edge);
        incoming.set(edge.target, predecessors);
        outgoing.set(edge.source, successors);
    }

    const related = new Set<string>();
    const emphasized = new Set<string>();
    const chosen = selectedEdge && edges.find(edge => edgeId(edge) === selectedEdge);
    if (chosen) {
        related.add(chosen.source);
        related.add(chosen.target);
        emphasized.add(edgeId(chosen));
    }
    if (selected) {
        related.add(selected);
        for (const [graph, endpoint] of [[incoming, "source"], [outgoing, "target"]] as const) {
            const visited = new Set([selected]);
            const queue = [selected];
            for (const current of queue) {
                for (const edge of graph.get(current) ?? []) {
                    const id = edge[endpoint];
                    related.add(id);
                    emphasized.add(edgeId(edge));
                    if (visited.has(id)) continue;
                    visited.add(id);
                    queue.push(id);
                }
            }
        }
    }
    return { incoming, outgoing, related, emphasized };
}

function Board({ project: original, plan, selected, selectedEdge, tool, pen, shape, focusRequest, onEdgeColorChange, ...actions }: Props) {
    const [preview, setPreview] = useState<Project>();
    const project = preview ?? original;
    const collapsed = useMemo(() => new Set(frames(project).filter(f => f.collapsed).map(f => f.id)), [project.annotations]);
    const summaries = useMemo(() => {
        const spans = new Map<string, { start: string; end: string }>();
        for (const t of original.tasks) {
            const date = plan?.dates.get(t.id);
            if (!t.frameId || !date || !collapsed.has(t.frameId)) continue;
            const span = spans.get(t.frameId);
            spans.set(t.frameId, {
                start: span && span.start < date.start ? span.start : date.start,
                end: span && span.end > date.end ? span.end : date.end,
            });
        }
        return new Map([...spans].map(([id, span]) => [id, span.start + " 至 " + span.end]));
    }, [original.tasks, plan, collapsed]);
    const { screenToFlowPosition, setCenter, viewportInitialized } = useReactFlow();
    const detail = useViewportStore(state => state.transform[2] < 0.23 ? "block" : state.transform[2] < 0.55 ? "title" : "full");
    const mode = useThemeStore(state => state.theme);
    const theme = canvasThemes[mode];
    const fitOnMount = useRef(Boolean(project.tasks.length));
    const focused = useRef<typeof focusRequest>(null);
    useEffect(() => {
        if (!focusRequest || focused.current === focusRequest || !viewportInitialized) return;
        const position = project.positions[focusRequest.id];
        if (position) {
            focused.current = focusRequest;
            void setCenter(position.x + taskCardWidth / 2, position.y + 76, { zoom: 1 });
        }
    }, [focusRequest, project.positions, setCenter, viewportInitialized]);
    const [drag, setDrag] = useState<{ id: string; position: TaskNode["position"] }>();
    // React Flow needs the measured size to retain connection handles when a node moves.
    const [measurements, setMeasurements] = useState(() => new Map<string, NonNullable<TaskNode["measured"]>>());
    const onNodesChange = useCallback<OnNodesChange<TaskNode>>(changes => {
        const measured = changes.getByType("dimensions");
        if (!measured.length) return;
        setMeasurements(previous => {
            const next = new Map(previous);
            for (const { id, dimensions } of measured) {
                if (dimensions) next.set(id, dimensions);
            }
            return next;
        });
    }, []);
    const [draft, setDraft] = useState<{ kind: "stroke" | "frame" | "shape"; points: [number, number, number][] }>();
    const drawing = useRef<typeof draft>(undefined);
    const frame = (points: [number, number, number][]) => {
        const [x, y] = points[0];
        const [endX, endY] = points.at(-1)!;
        return { position: { x: Math.min(x, endX), y: Math.min(y, endY) }, width: Math.abs(endX - x), height: Math.abs(endY - y) };
    };
    const rename = useRef(actions.onRename);
    useEffect(() => { rename.current = actions.onRename; }, [actions.onRename]);
    const relations = useMemo(() => graphRelations(project.edges, selected, selectedEdge), [project.edges, selected, selectedEdge]);
    const taskNodes = useMemo<TaskNode[]>(() => project.tasks.map(task => ({
        id: task.id, hidden: !!task.frameId && collapsed.has(task.frameId), type: "task", position: project.positions[task.id], measured: measurements.get(task.id),
        selected: task.id === selected, ariaLabel: taskLabel(task),
        data: {
            task, date: plan?.dates.get(task.id), critical: Boolean(plan?.critical.has(task.id)),
            conflict: Boolean(plan?.dates.get(task.id)?.conflicts.length),
            muted: relations.related.size > 0 && !relations.related.has(task.id),
            incoming: relations.incoming.get(task.id)?.length ?? 0, outgoing: relations.outgoing.get(task.id)?.length ?? 0,
            onRename: (id, title) => rename.current(id, title),
        },
    })), [collapsed, project.tasks, project.positions, measurements, selected, plan, relations]);
    const nodes = useMemo(() => drag ? taskNodes.map(node =>
        node.id === drag.id ? { ...node, position: drag.position } : node) : taskNodes, [taskNodes, drag]);
    const dependencies = useMemo<CanvasDependency[]>(() => {
        const tasks = new Map(project.tasks.map(task => [task.id, task]));
        return project.edges.map(edge => {
            const id = edgeId(edge);
            const conflict = plan?.conflictingEdges.has(id);
            const highlighted = relations.emphasized.has(id);
            const faded = relations.related.size > 0 && !highlighted;
            const color = dependencyStroke(edge.color, Boolean(conflict), Boolean(plan?.criticalEdges.has(id)));
            const labelColor = conflict ? "var(--huace-danger)" : color;
            return {
                id, source: edge.source, target: edge.target, type: "dependency", selected: selectedEdge === id,
                data: { arrow: edge.arrow, shape: edge.shape, color: edge.color, flow: !faded && detail !== "block", onColorChange: onEdgeColorChange },
                className: faded ? "huace-edge-muted" : undefined,
                label: detail === "full" ? `${dependencyLabel(edge)}${conflict ? " · 冲突" : ""}` : undefined,
                ariaLabel: `${taskLabel(tasks.get(edge.source)!)} → ${taskLabel(tasks.get(edge.target)!)}：${dependencyKinds[edge.type ?? "FS"].name}，${dependencyLabel(edge)}`,
                labelShowBg: true,
                labelStyle: { fill: labelColor, fontSize: 11, fontWeight: 650 },
                labelBgStyle: { fill: "var(--huace-surface)", stroke: labelColor, strokeWidth: 0.7 },
                labelBgPadding: [6, 4], labelBgBorderRadius: 6,
                style: { stroke: color, strokeWidth: lineWidth(edge.size, 2) + (highlighted ? 1 : 0), strokeDasharray: conflict ? "5 3" : undefined },
                interactionWidth: 22,
            };
        });
    }, [project.tasks, project.edges, relations, detail, selectedEdge, plan, onEdgeColorChange]);

    const hierarchyEdges = useMemo<Edge[]>(() => project.tasks.flatMap(task => task.parentId ? [{
        id: `parent:${task.id}`, source: task.parentId, target: task.id,
        type: "smoothstep", selectable: false, reconnectable: false, focusable: false,
        className: "huace-parent-edge", interactionWidth: 0,
        ariaLabel: `${taskLabel(task)}的父级关系`,
        style: { stroke: "var(--muted-foreground)", strokeDasharray: "2 4" },
    }] : []), [project.tasks]);
    const edges = useMemo(() => [...hierarchyEdges, ...dependencies], [hierarchyEdges, dependencies]);

    function addDrawingPoint(event: PointerEvent<HTMLDivElement>) {
        const active = drawing.current;
        if (!active) return;
        const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
        const point: [number, number, number] = [position.x, position.y, event.pressure || 0.5];
        const next = { ...active, points: active.kind === "stroke" ? [...active.points, point] : [active.points[0], point] };
        drawing.current = next;
        setDraft(next);
    }

    function shapeFromPoints(id: string, points: [number, number, number][]): Extract<Annotation, { kind: "shape" }> {
        const [x, y] = points[0];
        const [endX, endY] = points.at(-1)!;
        return { id, kind: "shape", shape, start: { x, y }, end: { x: endX, y: endY }, ...pen };
    }

    function drawShape(item: Extract<Annotation, { kind: "shape" }>, erase = false) {
        const { start, end, color, width } = item;
        const w = Math.abs(end.x - start.x);
        const h = Math.abs(end.y - start.y);
        const x = Math.min(start.x, end.x);
        const y = Math.min(start.y, end.y);
        const props = { fill: "none", stroke: color, strokeWidth: width,
            className: erase ? "huace-erasable" : undefined,
            onPointerDown: (event: PointerEvent<SVGElement>) => {
                if (erase) { event.stopPropagation(); actions.onErase(item.id); }
            },
        };
        if (item.shape === "rectangle") return <rect key={item.id} {...props} x={x} y={y} width={w} height={h} />;
        if (item.shape === "ellipse") return <ellipse key={item.id} {...props} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} />;
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const arrow = (offset: number) => `${end.x - Math.cos(angle + offset) * width * 3} ${end.y - Math.sin(angle + offset) * width * 3}`;
        const head = item.shape === "arrow" ? ` M ${arrow(-0.5)} L ${end.x} ${end.y} L ${arrow(0.5)}` : "";
        return <path key={item.id} {...props} d={`M ${start.x} ${start.y} L ${end.x} ${end.y}${head}`} />;
    }

    return <div className="huace-board" data-tool={tool} data-detail={detail} style={{ background: mode === "dark" ? theme.canvas.background : "#fff" }} onDoubleClick={event => {
        if (tool === "select" && event.target instanceof Element && event.target.matches(".react-flow__pane")) {
            actions.onCreate(screenToFlowPosition({ x: event.clientX, y: event.clientY }));
        }
    }}>
        <ReactFlow nodes={nodes} nodeTypes={nodeTypes} edges={edges} edgeTypes={dependencyEdgeTypes} onNodesChange={onNodesChange}
            fitView={fitOnMount.current} fitViewOptions={{ maxZoom: 1 }} minZoom={0.1} maxZoom={4} panOnScroll zoomOnPinch
            zoomOnDoubleClick={false} zoomActivationKeyCode="Control" panActivationKeyCode="Space" deleteKeyCode={null} nodesDraggable={tool === "select"}
            nodesConnectable={tool === "select" || tool === "dependency"}
            onlyRenderVisibleElements
            onNodeClick={(_, node) => actions.onSelect(node.id)}
            onEdgeClick={(_, edge) => actions.onSelectEdge(edge.id)}
            onConnect={actions.onConnect} onReconnect={(edge, connection) => actions.onConnect(connection, edge.id)}
            onNodeDrag={(_, node) => setDrag({ id: node.id, position: node.position })}
            onNodeDragStop={(_, node) => { actions.onMove(node.id, node.position); setDrag(undefined); }}
            onPaneClick={() => { actions.onSelect(null); actions.onSelectEdge(null); }}>
            <Controls position="bottom-left" />
            <ViewportPortal>
                <LinkLines project={project} />
                <svg className="huace-ink" aria-hidden="true">
                    {project.annotations.map(item => item.kind === "shape" ? drawShape(item, tool === "erase") : item.kind === "stroke" && <path key={item.id}
                        d={strokePath(item.points, item.width)} fill={item.color} className={tool === "erase" ? "huace-erasable" : undefined}
                        onPointerDown={event => { if (tool === "erase") { event.stopPropagation(); actions.onErase(item.id); } }} />)}
                    {draft?.kind === "stroke" && <path d={strokePath(draft.points, pen.width)} fill={pen.color} />}
                    {draft?.kind === "shape" && drawShape(shapeFromPoints("draft", draft.points))}
                </svg>
                {project.annotations.map(item => {
                    if (item.kind === "stroke" || item.kind === "shape") return null;
                    const activate = () => tool === "erase" ? actions.onErase(item.id) : actions.onEditAnnotation(item.id);
                    const position = { left: item.position.x, top: item.position.y };
                    if (item.kind === "frame") return <FrameBox key={item.id} frame={item} summary={summaries.get(item.id) ?? ""} project={original}
                        active={actions.annotation === item.id} tool={tool} preview={setPreview} save={actions.saveFrame}
                        select={() => actions.onEditAnnotation(item.id)} erase={() => actions.onErase(item.id)} />;
                    return <button key={item.id} type="button" className={`huace-annotation huace-${item.kind} nodrag nopan`}
                        style={position} onClick={activate}>{item.text}</button>;
                })}
                {draft?.kind === "frame" && (() => {
                    const { position, width, height } = frame(draft.points);
                    return <div className="huace-annotation huace-frame" style={{ left: position.x, top: position.y, width, height, pointerEvents: "none" }} />;
                })()}
            </ViewportPortal>
        </ReactFlow>
        {(project.edges.length > 0 || hierarchyEdges.length > 0) && <div className="huace-legend" aria-label="连线图例">
            {project.edges.length > 0 && <><span><i />普通依赖</span><span><i />关键路径</span><span><i />排期冲突</span></>}
            {hierarchyEdges.length > 0 && <span className="huace-parent-legend"><i />父子关系</span>}
        </div>}
        {(tool === "task" || tool === "note" || tool === "pen" || tool === "frame" || tool === "shape" || tool === "text") && <div className="huace-drawing-layer"
            onPointerDown={event => {
                if (event.button !== 0) return;
                const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
                if (tool === "task") return actions.onCreate(position);
                if (tool === "note" || tool === "text") return actions.onAnnotate({
                    id: crypto.randomUUID(), kind: tool, position, text: tool === "note" ? "新便签" : "文字",
                });
                event.currentTarget.setPointerCapture(event.pointerId);
                const point: [number, number, number] = [position.x, position.y, event.pressure || 0.5];
                drawing.current = { kind: tool === "pen" ? "stroke" : tool, points: [point] };
                setDraft(drawing.current);
            }}
            onPointerMove={addDrawingPoint}
            onPointerCancel={() => { drawing.current = undefined; setDraft(undefined); }}
            onPointerUp={event => {
                if (!drawing.current) return;
                addDrawingPoint(event);
                const active = drawing.current;
                drawing.current = undefined;
                setDraft(undefined);
                const id = crypto.randomUUID();
                if (active.kind === "stroke") actions.onAnnotate({ id, kind: "stroke", points: active.points, ...pen });
                else if (active.kind === "shape") actions.onAnnotate(shapeFromPoints(id, active.points));
                else {
                    const rectangle = frame(active.points);
                    if (rectangle.width > 0 && rectangle.height > 0) actions.onAnnotate({ id, kind: "frame", text: "新分区", ...rectangle });
                }
            }} />}
    </div>;
}

export function PlanningCanvas(props: Props) {
    return <ReactFlowProvider><Board {...props} /></ReactFlowProvider>;
}
