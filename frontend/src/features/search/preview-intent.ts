import { PREVIEW_OPEN_DELAY_MS, PREVIEW_WARM_MS } from "@/lib/motion";

// Shared across cards, like a tooltip delay group: the first preview waits for
// hover intent, then sweeping across cards opens each one immediately.
let openCount = 0;
let lastClosedAt = Number.NEGATIVE_INFINITY;

export function previewOpenDelay(now = performance.now()): number {
    return openCount > 0 || now - lastClosedAt < PREVIEW_WARM_MS ? 0 : PREVIEW_OPEN_DELAY_MS;
}

/** Call when a preview opens; the returned function marks it closed. */
export function notePreviewOpen(): () => void {
    openCount += 1;
    return () => {
        openCount -= 1;
        lastClosedAt = performance.now();
    };
}
