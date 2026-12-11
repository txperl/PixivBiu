import { Tabs } from "@base-ui/react/tabs";
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type SectionTabItem<T extends string> = { value: T; label: string };

type SectionTabsProps<T extends string> = Omit<
    ComponentProps<typeof Tabs.Root>,
    "value" | "onValueChange" | "children"
> & {
    value: T;
    onValueChange: (value: T) => void;
    items: ReadonlyArray<SectionTabItem<T>>;
    // Controls at the trailing end of the bar, e.g. refresh.
    trailing?: ReactNode;
    // Rendered under the bar, inside the tabs root (so it shares a sticky root).
    children?: ReactNode;
    // Bars with the same key hand the pill over when one kept-alive page
    // replaces another (the signed-in user's page keeps one per sidebar
    // section), so a tab or sidebar click still slides instead of snapping.
    handoffKey?: string;
};

type Box = { left: number; width: number };

// The list's 4px padding, so a tab scrolled into view keeps its focus ring.
const LIST_PAD = 4;

// The pill a hidden bar left behind, per handoff key. Keep-alive hides one
// page and shows the next in a single commit, so an entry lives only until
// that commit is done: coming back later, or from another page, snaps.
const handoffs = new Map<string, Box>();

function leaveHandoff(key: string, box: Box) {
    handoffs.set(key, box);
    queueMicrotask(() => {
        if (handoffs.get(key) === box) handoffs.delete(key);
    });
}

function takeHandoff(key: string) {
    const box = handoffs.get(key);
    handoffs.delete(key);
    return box;
}

// The pill's rendered box in the list's content coordinates (mid-slide too).
function renderedBox(list: HTMLElement, pill: HTMLElement): Box {
    const l = list.getBoundingClientRect();
    const p = pill.getBoundingClientRect();
    return { left: p.left - l.left - list.clientLeft + list.scrollLeft, width: p.width };
}

function writePill(pill: HTMLElement, box: Box, animate: boolean) {
    if (!animate) pill.style.transition = "none";
    pill.style.setProperty("--pill-x", `${box.left}px`);
    pill.style.setProperty("--pill-w", `${box.width}px`);
    if (!animate) {
        void pill.offsetWidth;
        pill.style.removeProperty("transition");
    }
}

// Puts the pill on the active tab: snapping, sliding, or sliding in from
// another bar's pill. An unchanged target is left alone, so re-measuring never
// cuts a slide short; with no laid-out active tab (a hidden page) it hides.
function placePill(list: HTMLElement, pill: HTMLElement, motion: "snap" | "slide" | Box) {
    const tab = list.querySelector<HTMLElement>("[data-active]");
    pill.hidden = !tab || tab.offsetWidth === 0;
    if (!tab || pill.hidden) return;
    const to = { left: tab.offsetLeft, width: tab.offsetWidth };
    if (typeof motion === "object") writePill(pill, motion, false);
    else if (
        pill.style.getPropertyValue("--pill-x") === `${to.left}px` &&
        pill.style.getPropertyValue("--pill-w") === `${to.width}px`
    )
        return;
    writePill(pill, to, motion !== "snap");
}

// Scrolls the list (never the page) so the active tab is fully visible.
function revealActiveTab(list: HTMLElement, smooth: boolean) {
    const tab = list.querySelector<HTMLElement>("[data-active]");
    if (!tab || list.scrollWidth <= list.clientWidth) return;
    const start = tab.offsetLeft - LIST_PAD;
    const end = tab.offsetLeft + tab.offsetWidth + LIST_PAD;
    let left: number | undefined;
    if (start < list.scrollLeft) left = start;
    else if (end > list.scrollLeft + list.clientWidth) left = end - list.clientWidth;
    if (left === undefined) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    list.scrollTo({ left, behavior: smooth && !reduced ? "smooth" : "auto" });
}

// The section bar above a list: text tabs, the active one on a secondary pill
// (the sidebar's and Pill's "current") that springs between them.
function SectionTabs<T extends string>({
    value,
    onValueChange,
    items,
    trailing,
    children,
    handoffKey,
    className,
    ...props
}: SectionTabsProps<T>) {
    const listRef = useRef<HTMLDivElement>(null);
    const pillRef = useRef<HTMLSpanElement>(null);
    const itemsKey = items.map((item) => item.value).join("\u0000");

    // Shown (mounted, or a kept-alive page made visible): snap into place, or
    // slide in from the pill the page this one replaces left behind. Resizes
    // re-measure. Hidden (keep-alive runs cleanups before it hides a page) or
    // unmounted: leave the pill for the page shown in its place.
    // biome-ignore lint/correctness/useExhaustiveDependencies: re-observe when the tabs change
    useLayoutEffect(() => {
        const list = listRef.current;
        const pill = pillRef.current;
        if (!list || !pill) return;
        placePill(list, pill, (handoffKey && takeHandoff(handoffKey)) || "snap");
        revealActiveTab(list, false);
        const observer = new ResizeObserver(() => placePill(list, pill, "snap"));
        observer.observe(list);
        for (const tab of list.querySelectorAll("[role='tab']")) observer.observe(tab);
        return () => {
            observer.disconnect();
            if (handoffKey && !pill.hidden) leaveHandoff(handoffKey, renderedBox(list, pill));
        };
    }, [handoffKey, itemsKey]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: slide when the selection changes
    useLayoutEffect(() => {
        const list = listRef.current;
        const pill = pillRef.current;
        if (!list || !pill) return;
        placePill(list, pill, "slide");
        revealActiveTab(list, true);
    }, [value]);

    return (
        <Tabs.Root
            value={value}
            onValueChange={(next) => onValueChange(next as T)}
            className={cn("flex flex-col", className)}
            {...props}
        >
            <div data-app-controls="" className="flex min-w-0 items-center gap-2">
                <Tabs.List
                    ref={listRef}
                    className="scrollbar-none relative -m-1 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto p-1"
                >
                    <span
                        ref={pillRef}
                        aria-hidden
                        className="absolute top-1 left-0 h-9 w-(--pill-w) translate-x-(--pill-x) rounded-full bg-secondary transition-[translate,width] duration-400 ease-spring-soft motion-reduce:transition-none"
                    />
                    {items.map((item) => (
                        <Tabs.Tab
                            key={item.value}
                            value={item.value}
                            className="group/tab relative z-10 inline-flex h-9 flex-none cursor-pointer select-none items-center whitespace-nowrap rounded-full px-3.5 font-medium text-muted-foreground text-sm outline-none transition-colors duration-200 ease-standard not-data-active:hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-active:text-secondary-foreground motion-reduce:transition-none"
                        >
                            {/* Pressing gives a little; letting go springs back. */}
                            <span className="inline-block transition-[scale] duration-400 ease-spring-soft group-active/tab:scale-94 group-active/tab:duration-150 motion-reduce:transition-none">
                                {item.label}
                            </span>
                        </Tabs.Tab>
                    ))}
                </Tabs.List>
                {trailing}
            </div>
            {children}
        </Tabs.Root>
    );
}

export default SectionTabs;
