import { useRef, type ComponentProps } from "react";
import type { PluginCanvasSideTab } from "@infinite-canvas/plugin-sdk";
import { nodeCreate } from "@infinite-canvas/plugin-sdk/builtin";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { diagramShapeDragType, diagramShapes } from "../nodes/diagram-shapes";

export function CanvasShapesTab({ ctx, view }: ComponentProps<PluginCanvasSideTab["Content"]>) {
    const inserted = useRef(0);
    return <section aria-label="流程图形状" className="thin-scrollbar h-full overflow-y-auto px-3 pb-4">
        <div className="grid grid-cols-2 gap-2">
            {diagramShapes.map(({ type, title, Icon }) => <button key={type} type="button" draggable
                className="flex min-h-16 cursor-grab flex-col items-center justify-center gap-1.5 rounded-md border border-current/15 px-1 py-2 text-xs hover:bg-black/5 focus-visible:outline-2 active:cursor-grabbing dark:hover:bg-white/10"
                onDragStart={(event) => {
                    event.dataTransfer.setData(diagramShapeDragType, type);
                    event.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => {
                    const center = view.getCenter();
                    const offset = (inserted.current++ % 6) * 24;
                    const position = { x: center.x + offset, y: center.y + offset };
                    void ctx.commands.execute(nodeCreate, { type, position }, { scope: ctx.scope }).catch((error) => {
                        if (!ctx.signal.aborted) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
                    });
                }}>
                <Icon aria-hidden className="size-5" />
                {title}
            </button>)}
        </div>
        <p className="mt-3 text-xs leading-relaxed opacity-65">点击或拖入形状，双击编辑文字。拖动形状边缘的连接点建立连线。</p>
    </section>;
}
