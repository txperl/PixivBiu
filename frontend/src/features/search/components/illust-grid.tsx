import { memo, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import type { Illust } from "@/features/search/api";
import { APP_SCROLLER_SELECTOR } from "@/lib/scroll";
import IllustCard from "./illust-card";
import {
    cardHeight,
    GRID_GAP,
    gridColumns,
    ILLUST_GRID_CLASS,
    type RowRange,
    rangeCovers,
    rowRange,
} from "./illust-grid-layout";

type IllustGridProps = {
    illusts: Illust[];
    selected?: ReadonlySet<number>;
    selectMode?: boolean;
    selectionDisabled?: boolean;
    onToggle?: (id: number, control: HTMLElement) => void;
};

type View = RowRange & { columns: number; rowHeight: number };

// Cards rendered before the grid has been measured.
const INITIAL_CELLS = 24;
// A viewport of rows stays rendered beyond each edge; the range moves once that
// margin shrinks below NEED_OVERSCAN, so scrolling mounts about a row at a time
// instead of a viewport's worth of cards in one frame.
const NEED_OVERSCAN = 1;
const RENDER_OVERSCAN = 1.25;

/**
 * A windowed grid: only rows near the viewport of the app scroller render, so
 * mount, keep-alive reveal and memory cost follow the viewport, not the list.
 * Explicit row tracks hold the full height (also while hidden under <Activity>,
 * so a restored scroll position is never clamped), cards stay flat siblings keyed
 * by id (no remounts when the range or column count changes), and a card holding
 * focus, including focus inside its popups, stays rendered while scrolled away.
 */
function IllustGrid({ illusts, selected, onToggle, selectMode = false, selectionDisabled = false }: IllustGridProps) {
    const gridRef = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<View | null>(null);
    const [focusedId, setFocusedId] = useState<number | null>(null);
    const blurFrame = useRef(0);

    useLayoutEffect(() => {
        const grid = gridRef.current;
        const scroller = grid?.closest<HTMLElement>(APP_SCROLLER_SELECTOR);
        if (!grid || !scroller) return;

        const measure = (moveRange: boolean) => {
            const width = grid.clientWidth;
            if (!(width > 0)) return;
            const columns = gridColumns(width);
            const rowHeight = cardHeight(width);
            const stride = rowHeight + GRID_GAP;
            const viewport = scroller.clientHeight || window.innerHeight;
            setView((prev) => {
                if (!moveRange) {
                    // Mount or keep-alive reveal: KeepAliveOutlet restores this page's
                    // scroll only after child layout effects, so the scroller still
                    // belongs to the previous page. Keep the range kept from before
                    // hiding; a new grid starts at the top.
                    if (prev)
                        return prev.columns === columns && prev.rowHeight === rowHeight
                            ? prev
                            : { ...prev, columns, rowHeight };
                    return {
                        columns,
                        rowHeight,
                        start: 0,
                        end: Math.ceil((viewport * (1 + RENDER_OVERSCAN)) / stride),
                    };
                }
                const top = scroller.getBoundingClientRect().top - grid.getBoundingClientRect().top;
                const edges = { top, bottom: top + viewport, stride };
                const needed = rowRange({ ...edges, overscan: viewport * NEED_OVERSCAN });
                if (prev && prev.columns === columns && prev.rowHeight === rowHeight && rangeCovers(prev, needed))
                    return prev;
                return { columns, rowHeight, ...rowRange({ ...edges, overscan: viewport * RENDER_OVERSCAN }) };
            });
        };

        measure(false);
        const onScroll = () => measure(true);
        scroller.addEventListener("scroll", onScroll, { passive: true });
        // Its first callback lands after layout, once the outlet has restored scroll.
        // Watches width, viewport height, and content above the grid moving it.
        const observer = new ResizeObserver(() => measure(true));
        observer.observe(grid);
        observer.observe(scroller);
        if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
        return () => {
            scroller.removeEventListener("scroll", onScroll);
            observer.disconnect();
        };
    }, []);

    useLayoutEffect(() => () => cancelAnimationFrame(blurFrame.current), []);

    const onCellFocus = useCallback((id: number) => {
        cancelAnimationFrame(blurFrame.current);
        setFocusedId(id);
    }, []);
    // Focus moving between cards or into a popup blurs before it focuses; unpin a
    // frame later so the card about to receive focus isn't unmounted first.
    const onCellBlur = useCallback(() => {
        cancelAnimationFrame(blurFrame.current);
        blurFrame.current = requestAnimationFrame(() => setFocusedId(null));
    }, []);

    const cells: ReactNode[] = [];
    const cell = (index: number) => {
        const il = illusts[index];
        cells.push(
            <GridCell
                key={il.id}
                id={il.id}
                row={view ? Math.floor(index / view.columns) + 1 : undefined}
                column={view ? (index % view.columns) + 1 : undefined}
                onFocus={onCellFocus}
                onBlur={onCellBlur}
            >
                <IllustCard
                    illust={il}
                    selected={selected?.has(il.id)}
                    selectMode={selectMode}
                    onSelect={onToggle}
                    selectionDisabled={selectionDisabled}
                />
            </GridCell>,
        );
    };

    const rows = view ? Math.ceil(illusts.length / view.columns) : 0;
    const first = view ? Math.min(illusts.length, view.start * view.columns) : 0;
    const last = view ? Math.min(illusts.length, view.end * view.columns) : Math.min(illusts.length, INITIAL_CELLS);
    const focusedIndex = focusedId == null ? -1 : illusts.findIndex((il) => il.id === focusedId);
    // Index order keeps Tab order right around a pinned card.
    if (focusedIndex >= 0 && focusedIndex < first) cell(focusedIndex);
    for (let i = first; i < last; i++) cell(i);
    if (focusedIndex >= last) cell(focusedIndex);

    return (
        <div
            ref={gridRef}
            className={view ? "grid gap-3" : ILLUST_GRID_CLASS}
            style={
                view
                    ? {
                          gridTemplateColumns: `repeat(${view.columns}, minmax(0, 1fr))`,
                          gridTemplateRows: `repeat(${rows}, ${view.rowHeight}px)`,
                      }
                    : undefined
            }
        >
            {cells}
        </div>
    );
}

function GridCell({
    id,
    row,
    column,
    onFocus,
    onBlur,
    children,
}: {
    id: number;
    row: number | undefined;
    column: number | undefined;
    onFocus: (id: number) => void;
    onBlur: () => void;
    children: ReactNode;
}) {
    // React focus events bubble through portals, so focus inside a card's popups
    // also pins it.
    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: a layout cell observing focus within its card; it handles no input itself.
        <div
            className="min-w-0"
            style={row == null ? undefined : { gridRowStart: row, gridColumnStart: column }}
            onFocus={() => onFocus(id)}
            onBlur={onBlur}
        >
            {children}
        </div>
    );
}

export function IllustGridSkeleton({ count = 15 }: { count?: number }) {
    return (
        <div className={ILLUST_GRID_CLASS}>
            {Array.from({ length: count }).map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholders
                <div key={i} className="overflow-hidden rounded-2xl bg-card">
                    <div className="p-2">
                        <Skeleton className="aspect-square w-full rounded-xl" />
                    </div>
                    <div className="px-3.5 pt-1 pb-3.5">
                        <div className="flex h-5 items-center">
                            <Skeleton className="h-3 w-3/4" />
                        </div>
                        <div className="mt-1.5 flex h-5 items-center gap-1.5">
                            <Skeleton className="size-[18px] rounded-full" />
                            <Skeleton className="h-3 flex-1" />
                            <Skeleton className="h-3 w-8" />
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}

export default memo(IllustGrid);
