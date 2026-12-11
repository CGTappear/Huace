import { useId } from "react";
import { DependencyMarker, dependencyMarkerUrls } from "./dependency-arrow";
import { BaseEdge, EdgeText, getBezierPath, getStraightPath, getSmoothStepPath, type Edge, type EdgeProps } from "@xyflow/react";
import { Check } from "lucide-react";
import { ContextMenu } from "radix-ui";
import { dependencyColors, type Dependency, type DependencyColor } from "./model";

export const dependencyColorNames = {
    blue: "蓝色", teal: "青色", green: "绿色", amber: "橙色", pink: "玫红", violet: "紫色",
} satisfies Record<DependencyColor, string>;

export function dependencyStroke(color: DependencyColor | undefined, conflict: boolean, critical: boolean) {
    if (color) return `var(--huace-edge-${color})`;
    return conflict ? "var(--huace-danger)" : critical ? "var(--huace-accent)" : "var(--huace-edge)";
}

export function lineWidth(size: Dependency["size"], standard: number) {
    if (size === "thin") return 1;
    if (size === "thick") return 4;
    return standard;
}

export type CanvasDependency = Edge<{
    color?: DependencyColor;
    arrow?: Dependency["arrow"];
    shape?: Dependency["shape"];
    flow: boolean;
    onColorChange: (id: string, color?: DependencyColor) => void;
}, "dependency">;

function DependencyEdge({
    id, data, style, interactionWidth, label, labelStyle, labelShowBg,
    labelBgStyle, labelBgPadding, labelBgBorderRadius, ...position
}: EdgeProps<CanvasDependency>) {
    const [path, labelX, labelY] = data?.shape === "straight" ? getStraightPath(position)
        : data?.shape === "step" ? getSmoothStepPath({ ...position, borderRadius: 0 }) : getBezierPath(position);
    const markerId = useId();
    const arrow = data?.arrow ?? "solid";
    const options = ["auto", ...dependencyColors] as const;

    return <ContextMenu.Root modal={false}>
        <ContextMenu.Trigger asChild>
            <g>
                <DependencyMarker id={markerId} arrow={arrow} color={style?.stroke ?? "var(--huace-edge)"} />
                <BaseEdge id={id} path={path} style={style} {...dependencyMarkerUrls(markerId, arrow)} interactionWidth={interactionWidth} />
                {data?.flow && <path className="huace-edge-flow" style={{ strokeWidth: style?.strokeWidth }} d={path} aria-hidden="true" stroke={
                    `color-mix(in srgb, ${style?.stroke ?? "var(--huace-edge)"} 38%, white)`
                } />}
                {label != null && <EdgeText x={labelX} y={labelY} label={label} labelStyle={labelStyle}
                    labelShowBg={labelShowBg} labelBgStyle={labelBgStyle}
                    labelBgPadding={labelBgPadding} labelBgBorderRadius={labelBgBorderRadius} />}
            </g>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
            <ContextMenu.Content className="huace-edge-menu" aria-label="依赖线颜色" onClick={event => event.stopPropagation()}
                onEscapeKeyDown={event => event.stopPropagation()}>
                <ContextMenu.Label className="huace-edge-menu-label">依赖线颜色</ContextMenu.Label>
                <ContextMenu.RadioGroup value={data?.color ?? "auto"}>
                    {options.map(color => <ContextMenu.RadioItem key={color} value={color} className="huace-edge-menu-item"
                        onSelect={() => data?.onColorChange(id, color === "auto" ? undefined : color)}>
                        <span className="huace-edge-color" data-auto={color === "auto"} style={{
                            backgroundColor: color === "auto" ? undefined : dependencyStroke(color, false, false),
                        }} aria-hidden="true" />
                        {color === "auto" ? "自动配色" : dependencyColorNames[color]}
                        <ContextMenu.ItemIndicator className="huace-edge-color-check"><Check size={15} /></ContextMenu.ItemIndicator>
                    </ContextMenu.RadioItem>)}
                </ContextMenu.RadioGroup>
            </ContextMenu.Content>
        </ContextMenu.Portal>
    </ContextMenu.Root>;
}

export const dependencyEdgeTypes = { dependency: DependencyEdge };
