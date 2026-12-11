import { canvasSideTabs } from "@infinite-canvas/plugin-sdk/builtin";
import { builtinPlugin } from "@workbench/lib/plugins/registry";
import { CanvasShapesTab } from "./side-panel/shapes";
import { CanvasNodesTab } from "./side-panel/nodes";

let registered = false;

export function registerBuiltinSideTabs() {
    if (registered) return;
    registered = true;
    builtinPlugin.extensions.contribute(canvasSideTabs, { id: "builtin:shapes", value: { title: "形状", Content: CanvasShapesTab } });
    builtinPlugin.extensions.contribute(canvasSideTabs, { id: "builtin:canvas", value: { title: "节点", Content: CanvasNodesTab } });
}
