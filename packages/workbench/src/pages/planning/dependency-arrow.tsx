import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { dependencyArrows, type DependencyArrow } from "./model";

const solid = "M2 2 L11 6 L2 10 L4 6 Z";
const open = "M4 2 L11 6 L4 10";
const wide = "M1 1 L11 6 L1 11 Z";
const arrowStyles: Record<DependencyArrow, { label: string; path: string; outline?: boolean; both?: boolean }> = {
    solid: { label: "单向实心箭头", path: solid },
    "solid-both": { label: "双向实心箭头", path: solid, both: true },
    open: { label: "单向开放箭头", path: open, outline: true },
    "open-both": { label: "双向开放箭头", path: open, outline: true, both: true },
    hollow: { label: "空心箭头", path: "M1 3 L11 6 L1 9 Z", outline: true },
    slim: { label: "细长箭头", path: "M0 4 L11 6 L0 8 L3 6 Z" },
    "bar-both": { label: "双端竖线", path: "M11 1 V11", outline: true, both: true },
    wide: { label: "单向三角箭头", path: wide },
    "wide-both": { label: "双向三角箭头", path: wide, both: true },
    "capped-both": { label: "双向带端线箭头", path: "M3 2 L9 6 L3 10 M11 1 V11", outline: true, both: true },
};

export function dependencyMarkerUrls(id: string, arrow: DependencyArrow) {
    const url = `url(#${id})`;
    return { markerStart: arrowStyles[arrow].both ? url : undefined, markerEnd: url };
}

export function DependencyMarker({ id, arrow, color, size = 11 }: {
    id: string;
    arrow: DependencyArrow;
    color: string;
    size?: number;
}) {
    const { path, outline } = arrowStyles[arrow];
    return <defs>
        <marker id={id} viewBox="0 0 12 12" refX="11" refY="6" markerWidth={size} markerHeight={size}
            markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d={path} fill={arrow === "hollow" ? "var(--huace-arrow-surface, var(--huace-surface))" : outline ? "none" : color} stroke={outline ? color : undefined}
                strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </marker>
    </defs>;
}

function ArrowPreview({ arrow }: { arrow: DependencyArrow }) {
    const id = useId();
    return <svg width="48" height="18" viewBox="0 0 48 18" aria-hidden="true">
        <DependencyMarker id={id} arrow={arrow} color="currentColor" size={10} />
        <path d="M4 9 H44" stroke="currentColor" strokeWidth={1.5} {...dependencyMarkerUrls(id, arrow)} />
    </svg>;
}

export function DependencyArrowPicker({ value, onChange }: {
    value: DependencyArrow;
    onChange: (arrow: DependencyArrow) => void;
}) {
    return <div className="huace-field">
        <span>箭头样式</span>
        <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger type="button" className="huace-arrow-trigger" aria-label={`箭头样式，${arrowStyles[value].label}`}>
                <ArrowPreview arrow={value} />
                {arrowStyles[value].label}
                <ChevronDown size={14} />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
                <DropdownMenu.Content className="huace-edge-menu huace-arrow-menu" align="start" sideOffset={4} aria-label="箭头样式">
                    <DropdownMenu.RadioGroup value={value}>
                        {dependencyArrows.map(arrow => <DropdownMenu.RadioItem key={arrow} value={arrow}
                            textValue={arrowStyles[arrow].label} className="huace-edge-menu-item"
                            onSelect={() => onChange(arrow)}>
                            <ArrowPreview arrow={arrow} />
                            {arrowStyles[arrow].label}
                        </DropdownMenu.RadioItem>)}
                    </DropdownMenu.RadioGroup>
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    </div>;
}
