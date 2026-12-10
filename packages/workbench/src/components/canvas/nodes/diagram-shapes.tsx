import { Diamond, RectangleHorizontal, Pill, Type } from "lucide-react";
import type { CanvasNodeContentProps, CanvasNodeDefinition } from "@infinite-canvas/plugin-sdk";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { useState } from "react";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";

export const diagramShapeDragType = "application/x-huace-diagram-shape";

export const diagramShapes = [
    { type: "builtin:diagram-process", title: "处理", Icon: RectangleHorizontal, width: 146, height: 64, radius: 6 },
    { type: "builtin:diagram-terminal", title: "开始／结束", Icon: Pill, width: 146, height: 56, radius: 999 },
    { type: "builtin:diagram-decision", title: "判断", Icon: Diamond, width: 140, height: 98, diamond: true },
    { type: "builtin:diagram-label", title: "文字", Icon: Type, width: 130, height: 46, textOnly: true },
] as const;

export const diagramNodeDefinitions: CanvasNodeDefinition[] = diagramShapes.map(({ type, title, Icon, width, height }) => ({
    type, title, defaultSize: { width, height }, icon: <Icon className="size-4" />,
    appearance: { background: "transparent", border: "none", bottomGradient: false },
    Content: DiagramShape, contentOverflow: "visible", hidePanel: true, showInCreateMenu: false,
}));

function DiagramShape({ ctx }: CanvasNodeContentProps) {
    const { node, theme, scope } = ctx;
    const [draft, setDraft] = useState<string | null>(null);
    const shape = diagramShapes.find(({ type }) => type === node.type);
    if (!shape) return null;

    const diamond = "diamond" in shape;
    const textOnly = "textOnly" in shape;
    const labelWidth = diamond ? "54%" : "90%";
    const editLabel = () => setDraft(node.title);
    const saveLabel = (value: string) => {
        setDraft(null);
        const title = value.trim();
        if (title && title !== node.title) {
            void ctx.updateNode({ title }).catch((error) => {
                if (!scope.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
            });
        }
    };

    return <div className="relative grid size-full place-items-center text-center text-sm font-medium" style={{ color: theme.node.text }}
        onDoubleClick={(event) => { event.stopPropagation(); editLabel(); }}>
        {!textOnly && <div aria-hidden className="pointer-events-none absolute inset-0" style={diamond ? {
            background: theme.node.label, clipPath: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)",
        } : {
            border: `1.5px solid ${theme.node.label}`, borderRadius: "radius" in shape ? shape.radius : undefined, background: theme.node.panel,
        }}>
            {diamond && <div className="absolute inset-[2px]" style={{ background: theme.node.panel, clipPath: "inherit" }} />}
        </div>}
        {draft === null ? <span className="relative truncate" style={{ maxWidth: labelWidth }}>{node.title}</span>
            : <input aria-label="形状文字" autoFocus value={draft} maxLength={64} className="relative bg-transparent text-center outline-current"
                style={{ width: labelWidth }} onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setDraft(event.target.value)} onBlur={(event) => saveLabel(event.currentTarget.value)}
                onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") { event.stopPropagation(); setDraft(null); }
                }} />}
    </div>;
}
