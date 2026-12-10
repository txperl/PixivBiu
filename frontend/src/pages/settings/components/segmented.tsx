import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { useLayoutEffect, useRef } from "react";

export interface SegmentedItem {
    value: string;
    label: string;
}

interface SegmentedProps {
    items: SegmentedItem[];
    value: string;
    labelId: string;
    describedBy?: string;
    onChange: (value: string) => void;
}

// Moves the selection pill onto the pressed choice. Without `animate` the
// transition is suspended for the write (then a reflow, then restored), so
// first paint and resizes snap instead of sliding in from the left edge.
function placePill(group: HTMLElement, pill: HTMLElement, animate: boolean) {
    const active = group.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!active || active.offsetWidth === 0) {
        pill.style.opacity = "0";
        return;
    }
    if (!animate) pill.style.transition = "none";
    pill.style.opacity = "1";
    pill.style.transform = `translateX(${active.offsetLeft}px)`;
    pill.style.width = `${active.offsetWidth}px`;
    if (!animate) {
        void pill.offsetWidth;
        pill.style.transition = "";
    }
}

// A few named choices side by side. The selection is a pill that slides to
// the picked choice (transitions.dev "tabs sliding": transform + width,
// 250ms, smooth-out ease). Arrow keys move between choices; picking the
// current one again is a no-op.
export function Segmented({ items, value, labelId, describedBy, onChange }: SegmentedProps) {
    const groupRef = useRef<HTMLDivElement>(null);
    const pillRef = useRef<HTMLSpanElement>(null);
    const mountedRef = useRef(false);
    const itemsKey = items.map((item) => item.value).join("\u0000");

    // Snap on mount (and when a kept-alive page is shown again) and on every
    // resize. The observer lives here, not in the effect below: a new observer
    // reports once on observe(), which would snap away every slide.
    useLayoutEffect(() => {
        const group = groupRef.current;
        const pill = pillRef.current;
        if (!group || !pill) return;
        placePill(group, pill, false);
        const observer = new ResizeObserver(() => placePill(group, pill, false));
        observer.observe(group);
        return () => observer.disconnect();
    }, []);

    // Slide when the selection or the choices change.
    // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the choices or the selection change
    useLayoutEffect(() => {
        if (!mountedRef.current) {
            mountedRef.current = true;
            return;
        }
        if (groupRef.current && pillRef.current) placePill(groupRef.current, pillRef.current, true);
    }, [value, itemsKey]);

    return (
        <ToggleGroup
            ref={groupRef}
            value={[value]}
            aria-labelledby={labelId}
            aria-describedby={describedBy}
            className="relative grid @lg:inline-grid @lg:w-auto w-full auto-cols-fr grid-flow-col rounded-full bg-muted p-0.5 transition-colors duration-200 ease-emphasized motion-reduce:transition-none"
            onValueChange={(next, details) => {
                if (!next[0]) {
                    details.cancel();
                    return;
                }
                onChange(next[0]);
            }}
        >
            <span
                ref={pillRef}
                aria-hidden
                className="pointer-events-none absolute top-0.5 left-0 h-7 w-0 rounded-full bg-background opacity-0 shadow-sm ring-1 ring-foreground/5 transition-[transform,width,background-color] duration-200 ease-emphasized will-change-[transform,width] motion-reduce:transition-none"
            />
            {items.map((item) => (
                <Toggle
                    key={item.value}
                    value={item.value}
                    className="relative z-10 h-7 min-w-9 cursor-pointer whitespace-nowrap rounded-full px-2.5 text-muted-foreground text-sm tabular-nums outline-none transition-colors duration-200 ease-emphasized hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:text-foreground motion-reduce:transition-none"
                >
                    {item.label}
                </Toggle>
            ))}
        </ToggleGroup>
    );
}
