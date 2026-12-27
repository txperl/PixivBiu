import { useCallback, useRef, useState } from "react";
import { COMMENT_ROW_MS } from "@/lib/motion";
import type { CommentEntry } from "./conversation";
import type { DeleteConfirmation } from "./use-comment-deletion";

// The list read can finish after the composer feedback clears. Each receipt
// belongs to this pane and is consumed only when its row first mounts.
export function useCommentArrivals() {
    const arrivals = useRef(new Set<number>());
    const take = useCallback((id: number) => arrivals.current.delete(id), []);
    return { add: (id: number) => arrivals.current.add(id), take };
}

function animateComment(node: HTMLElement, phase: "enter" | "exit") {
    const list = node.parentElement;
    if (!list || document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const style = getComputedStyle(list);
    const easing = style.getPropertyValue("--ease-standard") || "ease-out";
    // Animate the flex gap with the row. A lone comment trades places with the empty state.
    const hasNeighbors = !!(node.previousElementSibling || node.nextElementSibling);
    const open = { height: `${node.getBoundingClientRect().height}px`, marginBottom: "0px", overflow: "clip" };
    const closed = {
        height: hasNeighbors ? "0px" : "var(--empty-height)",
        marginBottom: hasNeighbors ? `-${style.rowGap}` : "0px",
        overflow: "clip",
    };
    if (phase === "exit") {
        return node.animate(
            [
                { ...open, opacity: 1, transform: "translateY(0)", easing },
                { ...open, opacity: 0, transform: "translateY(-6px)", offset: 0.3, easing },
                { ...closed, opacity: 0 },
            ],
            { duration: COMMENT_ROW_MS, fill: "forwards" },
        );
    }
    return node.animate(
        [
            { ...closed, opacity: 0, transform: "translateY(8px)" },
            { opacity: 0.15 },
            { ...open, opacity: 1, transform: "translateY(0)" },
        ],
        { duration: COMMENT_ROW_MS, easing },
    );
}

// Keep the keyed row mounted only for its exit. The cache and network refresh
// are independent of animation timing, cancellation, and the list unmounting.
export type VisibleComment = CommentEntry & { exit?: DeleteConfirmation };
type Exit = { entry: VisibleComment; index: number };

export function useCommentExits(rows: CommentEntry[]) {
    const [exits, setExits] = useState<Exit[]>([]);
    function retain(entry: CommentEntry, index: number, exit: DeleteConfirmation) {
        setExits((active) => [...active, { entry: { ...entry, exit }, index }]);
    }
    const finish = useCallback((id: number) => {
        setExits((active) => active.filter(({ entry }) => entry.row.id !== id));
    }, []);
    const visible: VisibleComment[] = exits.length ? [...rows] : rows;
    for (const { entry, index } of exits) {
        const current = visible.findIndex(({ row }) => row.id === entry.row.id);
        // A Query notification may arrive before or after this state update.
        if (current < 0) visible.splice(index, 0, entry);
        else visible[current] = entry;
    }
    return { visible, retain, finish };
}

export function useCommentMotion(id: number, takeArrival: (id: number) => boolean, onExit?: (id: number) => void) {
    return useCallback(
        (node: HTMLElement | null) => {
            if (!node) return;
            if (onExit) {
                const animation = animateComment(node, "exit");
                if (!animation) {
                    onExit(id);
                    return;
                }
                const done = () => onExit(id);
                animation.finished.then(done, done);
                return () => animation.cancel();
            } else if (takeArrival(id)) {
                animateComment(node, "enter");
            }
        },
        [id, takeArrival, onExit],
    );
}
