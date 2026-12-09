import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { SCROLL_OFFSET } from "./presentation";

// Sections are tagged with `data-section-id`; this finds them inside the
// scroll container so the hook stays decoupled from the markup.
function sectionEl(scroller: HTMLElement, id: string): HTMLElement | null {
    return scroller.querySelector<HTMLElement>(`[data-section-id="${id}"]`);
}

// The section being read: the last one whose top has passed a line a third of
// the way down the container. The ends are pinned, because a short first or
// last section may never cross that line: the first wins at the very top, the
// last at the very bottom.
function sectionAt(scroller: HTMLElement, ids: string[]): string | undefined {
    if (ids.length === 0 || scroller.clientHeight === 0) return undefined;
    if (scroller.scrollTop <= 1) return ids[0];
    if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) return ids[ids.length - 1];

    const line = scroller.getBoundingClientRect().top + Math.max(SCROLL_OFFSET + 1, scroller.clientHeight / 3);
    let current = ids[0];
    for (const id of ids) {
        const el = sectionEl(scroller, id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
    }
    return current;
}

export interface UseScrollSpyResult {
    activeId: string | undefined;
    scrollTo: (id: string) => void;
}

// Highlights the section currently scrolled into view and smooth-scrolls to a
// section on demand. The scroll container is the page's `<main>`, not the
// window. The highlight is read from scroll position on every scroll, so it
// can't go stale; a section picked from the nav stays highlighted until the
// user scrolls again, even where the page is too short to bring it to the top.
export function useScrollSpy(scrollerRef: RefObject<HTMLElement | null>, ids: string[]): UseScrollSpyResult {
    const [activeId, setActiveId] = useState<string | undefined>(ids[0]);
    // True while a nav-triggered smooth scroll is still moving.
    const programmaticRef = useRef(false);
    // Tears down the in-flight settle listener/timer from the previous
    // scrollTo, so a rapid second click doesn't leak the first one.
    const settleCleanupRef = useRef<(() => void) | null>(null);
    const idsKey = ids.join(",");

    useEffect(() => {
        const scroller = scrollerRef.current;
        const sectionIds = idsKey ? idsKey.split(",") : [];
        if (!scroller || sectionIds.length === 0) return;

        let frame = 0;
        const update = () => {
            frame = 0;
            if (programmaticRef.current) return;
            const id = sectionAt(scroller, sectionIds);
            if (id) setActiveId(id);
        };
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };

        // The section list changed (or the page was shown again): re-read,
        // unless the highlighted section is still there.
        setActiveId((prev) => (prev && sectionIds.includes(prev) ? prev : sectionAt(scroller, sectionIds)));
        scroller.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            scroller.removeEventListener("scroll", onScroll);
            if (frame) cancelAnimationFrame(frame);
        };
    }, [idsKey, scrollerRef]);

    const scrollTo = useCallback(
        (id: string) => {
            const scroller = scrollerRef.current;
            const el = scroller && sectionEl(scroller, id);
            if (!scroller || !el) return;

            settleCleanupRef.current?.();
            programmaticRef.current = true;
            setActiveId(id);

            const top =
                el.getBoundingClientRect().top -
                scroller.getBoundingClientRect().top +
                scroller.scrollTop -
                SCROLL_OFFSET;
            scroller.scrollTo({ top, behavior: "smooth" });

            // Release suppression once the smooth scroll settles (debounced).
            // The picked section stays highlighted; the next scroll the user
            // makes re-reads it.
            let timer: ReturnType<typeof setTimeout>;
            const onScroll = () => {
                clearTimeout(timer);
                timer = setTimeout(() => settleCleanupRef.current?.(), 150);
            };
            settleCleanupRef.current = () => {
                clearTimeout(timer);
                scroller.removeEventListener("scroll", onScroll);
                programmaticRef.current = false;
                settleCleanupRef.current = null;
            };
            scroller.addEventListener("scroll", onScroll);
            onScroll();
        },
        [scrollerRef],
    );

    // Drop any pending settle listener on unmount.
    useEffect(() => () => settleCleanupRef.current?.(), []);

    return { activeId, scrollTo };
}
