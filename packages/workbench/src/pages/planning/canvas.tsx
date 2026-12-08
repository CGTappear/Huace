import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import {
    Background, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider,
    ViewportPortal, useReactFlow, useViewportStore, type Connection, type Node, type NodeProps,
} from "@xyflow/react";
import { getStroke } from "perfect-freehand";
import { edgeId, statuses, type Annotation, type Project, type Shape, type Task } from "./model";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import type { schedule } from "./scheduler";
import "@xyflow/react/dist/style.css";

export const tools = { select: "选择", task: "任务", dependency: "依赖", pen: "画笔", erase: "橡皮", shape: "形状", text: "文字", note: "便签", frame: "分区" } as const;
export type Tool = keyof typeof tools;

type TaskNode = Node<{ task: Task; date?: { start: string; end: string }; critical: boolean; conflict: boolean; onRename: (id: string, title: string) => void }, "task">;

function TaskCard({ data, selected }: NodeProps<TaskNode>) {
    const { task, date, critical, conflict } = data;
    const [editing, setEditing] = useState(false);
    return <article className="huace-task" data-selected={selected} data-done={task.status === "done"}>
        <Handle type="target" position={Position.Left} aria-label="前置依赖连接点" />
        <div className="huace-task-status">{statuses[task.status]}{critical && " · 关键路径"}{conflict && " · 排期冲突"}</div>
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
        <small>{task.assignee || "未分配"} · {task.estimate ? `${task.estimate} 工作日` : "里程碑"}</small>
        {date && <small>{date.start} → {date.end}</small>}
        <Handle type="source" position={Position.Right} aria-label="后继依赖连接点" />
    </article>;
}

const nodeTypes = { task: TaskCard };
type Props = {
    project: Project;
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

function Board({ project, plan, selected, selectedEdge, tool, pen, shape, focusRequest, ...actions }: Props) {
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
            void setCenter(position.x + 110, position.y + 50, { zoom: 1 });
        }
    }, [focusRequest, project.positions, setCenter, viewportInitialized]);
    const [drag, setDrag] = useState<{ id: string; position: { x: number; y: number } }>();
    const [draft, setDraft] = useState<{ kind: "stroke" | "frame" | "shape"; points: [number, number, number][] }>();
    const drawing = useRef<typeof draft>(undefined);
    const frame = (points: [number, number, number][]) => {
        const [x, y] = points[0];
        const [endX, endY] = points.at(-1)!;
        return { position: { x: Math.min(x, endX), y: Math.min(y, endY) }, width: Math.abs(endX - x), height: Math.abs(endY - y) };
    };
    const rename = useRef(actions.onRename);
    useEffect(() => { rename.current = actions.onRename; }, [actions.onRename]);
    const nodes = useMemo<TaskNode[]>(() => project.tasks.map(task => ({
        id: task.id, type: "task", position: drag?.id === task.id ? drag.position : project.positions[task.id],
        selected: task.id === selected, ariaLabel: task.title,
        data: { task, date: plan?.dates.get(task.id), critical: Boolean(plan?.critical.has(task.id)), conflict: Boolean(plan?.dates.get(task.id)?.conflicts.length), onRename: (id, title) => rename.current(id, title) },
    })), [project, selected, drag, plan]);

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

    return <div className="huace-board" data-tool={tool} data-detail={detail} style={{ background: theme.canvas.background }} onDoubleClick={event => {
        if (tool === "select" && event.target instanceof Element && event.target.matches(".react-flow__pane")) {
            actions.onCreate(screenToFlowPosition({ x: event.clientX, y: event.clientY }));
        }
    }}>
        <ReactFlow nodes={nodes} nodeTypes={nodeTypes}
            edges={project.edges.map(edge => {
                const id = edgeId(edge);
                const color = plan?.conflictingEdges.has(id) ? "#ef4444" : plan?.criticalEdges.has(id) ? "#a855f7" : "#64748b";
                return { ...edge, id, selected: selectedEdge === id, style: { stroke: color, strokeWidth: selectedEdge === id ? 4 : 2 }, markerEnd: { type: MarkerType.ArrowClosed, color } };
            })}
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
            <Background gap={24} color={theme.canvas.dot} />
            <Controls position="bottom-left" />
            <ViewportPortal>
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
                    if (item.kind === "frame") return <div key={item.id} className="huace-annotation huace-frame"
                        style={{ ...position, width: item.width, height: item.height }}>
                        <button className="nodrag nopan" type="button" onClick={activate}>{item.text}</button>
                    </div>;
                    return <button key={item.id} type="button" className={`huace-annotation huace-${item.kind} nodrag nopan`}
                        style={position} onClick={activate}>{item.text}</button>;
                })}
                {draft?.kind === "frame" && (() => {
                    const { position, width, height } = frame(draft.points);
                    return <div className="huace-annotation huace-frame" style={{ left: position.x, top: position.y, width, height, pointerEvents: "none" }} />;
                })()}
            </ViewportPortal>
        </ReactFlow>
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
