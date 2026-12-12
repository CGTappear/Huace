import { useRef, type PointerEvent } from "react";
import { ContextMenu } from "radix-ui";
import { useReactFlow } from "@xyflow/react";
import { arrange, collect, replaceFrame, transform, type Frame } from "./frames";
import { taskProgress, type Project } from "./model";

type Props = {
    project: Project;
    frame: Frame;
    summary: string;
    active: boolean;
    select: () => void;
    erase: () => void;
    tool: string;
    preview: (value?: Project) => void;
    save: (value: Project) => void;
};

export function FrameBox({ project, frame: f, summary, active, select, erase, tool, preview, save }: Props) {
    const { getZoom } = useReactFlow();
    const gesture = useRef<{ x: number; y: number; side: string; zoom: number } | null>(null);
    const members = project.tasks.filter(t => t.frameId === f.id);
    const progress = Math.round(members.reduce((sum, t) => sum + taskProgress(t), 0) / (members.length || 1));
    const rename = () => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.huace-inspector textarea[aria-label="分区名称"]')?.select());
    function start(event: PointerEvent<HTMLElement>, side = "") {
        if (event.button !== 0 || tool !== "select") return;
        select();
        if (f.locked) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture.current = { x: event.clientX, y: event.clientY, side, zoom: getZoom() };
    }
    function change(event: PointerEvent, finish = false) {
        const g = gesture.current;
        if (!g) return;
        const dx = event.clientX - g.x, dy = event.clientY - g.y;
        const next = Math.hypot(dx, dy) > 3 ? transform(project, project.annotations.find(a => a.id === f.id) as Frame, g.side, dx / g.zoom, dy / g.zoom) : undefined;
        if (!finish) return preview(next);
        gesture.current = null;
        preview();
        if (next) save(next);
    }
    const fit = () => !f.locked && save(arrange(project, f, "适应任务"));
    const toggle = () => save(replaceFrame(project, { ...f, collapsed: !f.collapsed }));
    return <ContextMenu.Root>
        <ContextMenu.Trigger asChild disabled={tool !== "select"}>
            <div className="huace-annotation huace-frame nodrag nopan" data-active={active}
                style={{ left: f.position.x, top: f.position.y, width: f.collapsed ? 260 : f.width, height: f.collapsed ? 96 : f.height }}
                onPointerMove={event => change(event)} onPointerUp={event => change(event, true)}
                onLostPointerCapture={() => { gesture.current = null; preview(); }}
                onContextMenu={select} onClick={() => tool === "erase" ? erase() : select()}>
                <button type="button" style={{ cursor: f.locked ? "pointer" : "grab", maxWidth: "100%", touchAction: "none" }}
                    onPointerDown={event => start(event)} onDoubleClick={rename} title="拖动移动分区，双击改名，右键更多操作">
                    {f.text || "未命名分区"}{f.locked && " · 已锁定"}
                </button>
                {f.collapsed && <button type="button" onClick={toggle} className="absolute bottom-1 left-2 text-xs">
                    展开 · 已完成 {members.filter(t => t.status === "done").length}/{members.length} · {progress}%<br />{summary}</button>}
                {["n", "e", "s", "w"].map(side => <span key={side} className={'frame-hit ' + side}
                    onPointerDown={event => start(event)} onDoubleClick={fit} />)}
                {active && !f.locked && !f.collapsed && tool === "select" &&
                    ["nw","n","ne","e","se","s","sw","w"].map(side => <span key={side} className="frame-grip"
                        style={{ left: side.includes("w") ? 0 : side.includes("e") ? "100%" : "50%",
                            top: side.includes("n") ? 0 : side.includes("s") ? "100%" : "50%", cursor: side + "-resize" }}
                        onPointerDown={event => start(event, side)} />)}
            </div>
        </ContextMenu.Trigger>
        <ContextMenu.Portal><ContextMenu.Content className="z-50 min-w-40 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg [&>*]:rounded [&>*]:px-3 [&>*]:py-2 [&>*:focus]:bg-accent [&>*:focus]:outline-none">
            <ContextMenu.Item onSelect={rename}>重命名</ContextMenu.Item>
            <ContextMenu.Item onSelect={toggle}>{f.collapsed ? "展开" : "折叠"}</ContextMenu.Item>
            <ContextMenu.Item onSelect={() => save(replaceFrame(project, { ...f, locked: !f.locked }))}>{f.locked ? "解锁" : "锁定位置"}</ContextMenu.Item>
            {!f.locked && <>
                <ContextMenu.Item onSelect={() => save(collect(project, f))}>收纳框内未分区任务</ContextMenu.Item>
                <ContextMenu.Item onSelect={fit}>适应任务</ContextMenu.Item>
                <ContextMenu.Item onSelect={() => save(arrange(project, f, "依赖"))}>按依赖整理</ContextMenu.Item>
                <ContextMenu.Item onSelect={erase}>解散分区，保留任务</ContextMenu.Item>
            </>}
        </ContextMenu.Content></ContextMenu.Portal>
    </ContextMenu.Root>;
}
