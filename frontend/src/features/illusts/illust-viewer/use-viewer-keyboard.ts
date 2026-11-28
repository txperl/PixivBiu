import { type RefObject, useLayoutEffect } from "react";
import {
    clampViewerPage,
    ownsViewerKeyboard,
    type ViewerNavigationState,
    viewerFullscreenKey,
    viewerKeyStep,
} from "./viewer-navigation";

export type ViewerKeyboardScope = {
    open: boolean;
    dialogRef: RefObject<HTMLDivElement | null>;
    keyDownRef: RefObject<((event: KeyboardEvent) => void) | null>;
};

export function useViewerKeyboard({
    dialogRef,
    keyDownRef,
    open,
    zoomed,
    total,
    active,
    step,
    onToggleFullscreen,
}: ViewerKeyboardScope &
    ViewerNavigationState & { active: number; step: (delta: -1 | 1) => void; onToggleFullscreen: () => void }) {
    // Base UI stops arrow-key propagation at Dialog.Popup. Register at that
    // React bubbling boundary after child controls, rather than on window.
    // Layout cleanup disables the committed handler before paint on close or
    // Activity hide, even while closing content remains mounted; zoom only
    // pauses page steps, so `F` keeps working there.
    useLayoutEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const root = dialogRef.current;
            if (!root || !ownsViewerKeyboard(root, event.target, root.ownerDocument.activeElement)) return;
            if (viewerFullscreenKey(event)) {
                event.preventDefault();
                onToggleFullscreen();
                return;
            }
            const delta = viewerKeyStep(event, { open, zoomed, total });
            if (delta === null || clampViewerPage(active + delta, total) === active) return;
            event.preventDefault();
            step(delta);
        };
        keyDownRef.current = onKeyDown;
        return () => {
            if (keyDownRef.current === onKeyDown) keyDownRef.current = null;
        };
    }, [open, zoomed, total, active, dialogRef, keyDownRef, step, onToggleFullscreen]);
}
