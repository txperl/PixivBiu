import { cn } from "@/lib/utils";

// The invisible macOS top drag band, `--window-drag-height` high (desktop.css).
// It has no height or region outside the frameless macOS shell and in
// fullscreen. Pass the stacking it needs at its call site.
function WindowDragStrip({ className }: { className?: string }) {
    return <div aria-hidden="true" className={cn("mac-window-drag-strip app-drag fixed inset-x-0 top-0", className)} />;
}

export { WindowDragStrip };
