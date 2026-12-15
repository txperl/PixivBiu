import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { useLayoutEffect, useRef } from "react";
import { CONTROL_REST, CONTROL_SELECTED } from "@/components/ui/control-styles";
import { cn } from "@/lib/utils";

export type SegmentedItem<T extends string = string> = {
    value: T;
    label: string;
};

type SegmentedProps<T extends string> = {
    items: ReadonlyArray<SegmentedItem<T>>;
    value: T;
    onChange: (value: T) => void;
    // sm: the filter panel's and the bookmark editor's denser track.
    size?: "default" | "sm";
    // Stretch over the container: each choice takes its label's width plus an
    // equal share of the rest. Otherwise the choices share one column width.
    fill?: boolean;
    disabled?: boolean;
    className?: string;
    "aria-label"?: string;
    "aria-labelledby"?: string;
    "aria-describedby"?: string;
};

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

// A few named choices side by side on a recessed track. The selection is a
// primary-filled pill (control-styles.ts) that slides to the picked choice
// (transitions.dev "tabs sliding": transform + width, 200ms, emphasized ease). Arrow keys move between choices;
// picking the current one again is a no-op.
function Segmented<T extends string>({
    items,
    value,
    onChange,
    size = "default",
    fill = false,
    disabled,
    className,
    ...aria
}: SegmentedProps<T>) {
    const groupRef = useRef<HTMLDivElement>(null);
    const pillRef = useRef<HTMLSpanElement>(null);
    const mountedRef = useRef(false);
    const itemsKey = items.map((item) => `${item.value}\u0001${item.label}`).join("\u0000");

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

    const sm = size === "sm";
    return (
        <ToggleGroup
            ref={groupRef}
            value={[value]}
            disabled={disabled}
            {...aria}
            className={cn(
                "relative rounded-full",
                CONTROL_REST,
                sm ? "p-[3px] text-xs" : "p-0.5 text-sm",
                fill ? "flex w-full" : "inline-grid auto-cols-fr grid-flow-col",
                className,
            )}
            onValueChange={(next, details) => {
                if (!next[0]) {
                    details.cancel();
                    return;
                }
                onChange(next[0] as T);
            }}
        >
            <span
                ref={pillRef}
                aria-hidden
                className={cn(
                    "pointer-events-none absolute left-0 h-7 w-0 rounded-full opacity-0 transition-[transform,width,background-color] duration-200 ease-emphasized will-change-[transform,width] motion-reduce:transition-none",
                    CONTROL_SELECTED,
                    sm ? "top-[3px]" : "top-0.5",
                )}
            />
            {items.map((item) => (
                <Toggle
                    key={item.value}
                    value={item.value}
                    className={cn(
                        "relative z-10 h-7 min-w-9 cursor-pointer whitespace-nowrap rounded-full text-muted-foreground tabular-nums outline-none transition-colors duration-200 ease-emphasized not-aria-pressed:hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default aria-pressed:font-medium aria-pressed:text-primary-foreground motion-reduce:transition-none",
                        sm ? "px-3" : "px-2.5",
                        fill && "flex-auto",
                    )}
                >
                    {item.label}
                </Toggle>
            ))}
        </ToggleGroup>
    );
}

export default Segmented;
