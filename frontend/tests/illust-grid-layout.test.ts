import { describe, expect, test } from "bun:test";
import {
    cardHeight,
    estimateCardHeight,
    gridColumns,
    rangeCovers,
    rowRange,
} from "../src/features/search/components/illust-grid-layout";

describe("illust grid layout", () => {
    test("unknown or hidden widths give no estimate", () => {
        expect(estimateCardHeight(0)).toBeNull();
        expect(estimateCardHeight(-1)).toBeNull();
        expect(estimateCardHeight(Number.NaN)).toBeNull();
    });

    test("matches auto-fill columns at the 200px minimum", () => {
        // One column until two 200px columns and a gap fit.
        expect(gridColumns(411)).toBe(1);
        expect(gridColumns(412)).toBe(2);
        expect(estimateCardHeight(150)).toBe(214);
        expect(estimateCardHeight(411)).toBe(475);
        expect(estimateCardHeight(412)).toBe(264);
        // Measured in the desktop app: 1154px grid, five 221px columns, 285px cards.
        expect(gridColumns(1154)).toBe(5);
        expect(estimateCardHeight(1154)).toBe(285);
        expect(cardHeight(1154)).toBeCloseTo(285.2);
    });

    test("row range covers the viewport plus overscan", () => {
        expect(rowRange({ top: 0, bottom: 600, stride: 300, overscan: 0 })).toEqual({ start: 0, end: 2 });
        expect(rowRange({ top: 900, bottom: 1500, stride: 300, overscan: 300 })).toEqual({ start: 2, end: 6 });
        // A grid below the fold renders nothing until the overscan reaches it.
        expect(rowRange({ top: -2000, bottom: -1400, stride: 300, overscan: 300 })).toEqual({ start: 0, end: 0 });
    });

    test("a range is kept while it still covers what is needed", () => {
        expect(rangeCovers({ start: 2, end: 10 }, { start: 3, end: 8 })).toBe(true);
        expect(rangeCovers({ start: 2, end: 10 }, { start: 1, end: 8 })).toBe(false);
        expect(rangeCovers({ start: 2, end: 10 }, { start: 3, end: 11 })).toBe(false);
        expect(rangeCovers({ start: 5, end: 9 }, { start: 0, end: 0 })).toBe(true);
    });
});
