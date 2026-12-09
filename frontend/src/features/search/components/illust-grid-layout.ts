// Geometry of the shared artwork grid: as many columns of at least 200px as fit,
// with a 12px gap. A card is a square image inside 8px padding over a fixed 64px
// text block, so every row has the same height and it follows from the width.
export const ILLUST_GRID_CLASS = "grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3";

export const GRID_GAP = 12;
const MIN_COLUMN = 200;
const CARD_TEXT = 64;

export function gridColumns(gridWidth: number): number {
    return Math.max(1, Math.floor((gridWidth + GRID_GAP) / (MIN_COLUMN + GRID_GAP)));
}

// Exact card (row) height for a grid of the given width; fractional, as the
// browser lays it out.
export function cardHeight(gridWidth: number): number {
    const columns = gridColumns(gridWidth);
    return (gridWidth - GRID_GAP * (columns - 1)) / columns + CARD_TEXT;
}

// Rounded card height, or null when the width is unknown (a hidden kept-alive
// page measures 0).
export function estimateCardHeight(gridWidth: number): number | null {
    if (!(gridWidth > 0)) return null;
    return Math.round(cardHeight(gridWidth));
}

// Half-open row interval [start, end). Not clamped to the item count: the grid
// clamps when rendering, so appending rows never invalidates a range.
export type RowRange = { start: number; end: number };

// Rows intersecting [top - overscan, bottom + overscan], where top/bottom are the
// viewport's edges in the grid's own coordinates and stride is row height + gap.
export function rowRange({
    top,
    bottom,
    stride,
    overscan,
}: {
    top: number;
    bottom: number;
    stride: number;
    overscan: number;
}): RowRange {
    const start = Math.max(0, Math.floor((top - overscan) / stride));
    const end = Math.max(start, Math.ceil((bottom + overscan) / stride));
    return { start, end };
}

// Whether `current` already renders every row `needed` asks for.
export function rangeCovers(current: RowRange, needed: RowRange): boolean {
    if (needed.end <= needed.start) return true;
    return current.start <= needed.start && current.end >= needed.end;
}
