import { describe, expect, test } from "bun:test";
import { notePreviewOpen, previewOpenDelay } from "../src/features/search/preview-intent";
import { PREVIEW_OPEN_DELAY_MS, PREVIEW_WARM_MS } from "../src/lib/motion";

describe("card preview intent", () => {
    test("waits when cold, opens at once while warm", () => {
        const start = performance.now() + 10_000;
        expect(previewOpenDelay(start)).toBe(PREVIEW_OPEN_DELAY_MS);
        const close = notePreviewOpen();
        expect(previewOpenDelay(start)).toBe(0);
        close();
        const closedAt = performance.now();
        expect(previewOpenDelay(closedAt + PREVIEW_WARM_MS - 1)).toBe(0);
        expect(previewOpenDelay(closedAt + PREVIEW_WARM_MS + 1)).toBe(PREVIEW_OPEN_DELAY_MS);
    });
});
