import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { type Illust, illustDetailQueryOptions } from "@/features/illusts/api";
import { useMessages } from "@/i18n";
import { CloseIcon, ExternalLinkIcon, FullScreenIcon, MinimizeScreenIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import IllustInfoPane from "./illust-info";
import IllustStage from "./illust-stage";
import type { ViewerKeyboardScope } from "./use-viewer-keyboard";
import { VIEWER_MORPH } from "./viewer-motion";

// Fullscreen preview: the artwork alone, filling the window content area.
type ViewerMode = { escapeRef: RefObject<(() => void) | null>; fullscreen: boolean; onToggleFullscreen: () => void };

// Top-right dialog controls: ghost over the panel (or over black in fullscreen),
// with a scrim only where they overlay artwork (narrow stacked layout).
function controlClass(fullscreen: boolean) {
    return cn(
        "flex size-8 cursor-pointer items-center justify-center rounded-full outline-none transition-[color,background-color,opacity] duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50",
        fullscreen
            ? "text-white/70 hover:bg-white/10 hover:text-white"
            : "bg-scrim text-white hover:bg-black/70 md:bg-transparent md:text-muted-foreground md:hover:bg-foreground/5 md:hover:text-foreground",
    );
}

// True while the pointer has moved within the last `idleMs`, as video players
// reveal their fullscreen controls.
function usePointerActivity(idleMs = 2000) {
    const [active, setActive] = useState(false);
    const timer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(timer.current), []);
    const onMove = useCallback(() => {
        setActive(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setActive(false), idleMs);
    }, [idleMs]);
    const onLeave = useCallback(() => {
        window.clearTimeout(timer.current);
        setActive(false);
    }, []);
    return { active, onMove, onLeave };
}

function ViewerContent({
    illust,
    fullscreen,
    onToggleFullscreen,
    open,
    dialogRef,
    keyDownRef,
    escapeRef,
}: { illust: Illust } & ViewerMode & ViewerKeyboardScope) {
    return (
        <div className="flex h-full flex-col overflow-hidden md:flex-row">
            {/* key remounts the stage on a new work so page/zoom reset */}
            <IllustStage
                key={illust.id}
                illust={illust}
                fullscreen={fullscreen}
                onToggleFullscreen={onToggleFullscreen}
                open={open}
                dialogRef={dialogRef}
                keyDownRef={keyDownRef}
            />
            {/* In fullscreen the panel slides shut (inert, still naming the dialog); its
                content keeps a fixed width pinned to the outer edge, so it is revealed
                like a drawer rather than reflowing. */}
            <aside
                inert={fullscreen}
                className={cn(
                    "flex min-h-0 flex-1 flex-col overflow-hidden bg-viewer transition-[width,opacity] md:h-full md:w-[360px] md:flex-none",
                    VIEWER_MORPH,
                    fullscreen && "opacity-0 md:w-0",
                )}
            >
                <div className="flex min-h-0 flex-1 flex-col md:w-[360px] md:self-end">
                    {/* key resets per-work local UI state (editor, download "sent"/error)
                        when the viewer switches works; bookmark state itself is cache-derived,
                        so a same-id detail refetch updates it via props. */}
                    <IllustInfoPane key={illust.id} illust={illust} escapeRef={escapeRef} />
                </div>
            </aside>
        </div>
    );
}

function ViewerSkeleton() {
    const m = useMessages();
    return (
        <div className="flex h-full flex-col overflow-hidden md:flex-row">
            <DialogTitle className="sr-only">{m.common_loading()}</DialogTitle>
            <div className="h-[45vh] shrink-0 bg-stage md:h-full md:min-w-0 md:flex-1" />
            {/* The info pane's own layout (IllustInfo), so nothing jumps when it lands. */}
            <aside className="flex min-h-0 flex-1 flex-col gap-5 bg-viewer px-(--pane-inset) pt-(--pane-inset) md:h-full md:w-[360px] md:flex-none">
                <Skeleton className="mr-20 h-6 w-2/3" />
                <div className="flex items-center gap-3">
                    <Skeleton className="size-9 rounded-full" />
                    <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-3.5 w-24" />
                        <Skeleton className="h-3 w-16" />
                    </div>
                </div>
                <Skeleton className="h-16 w-full" />
                <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: 5 }).map((_, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholders
                        <Skeleton key={i} className="h-7 w-16 rounded-full" />
                    ))}
                </div>
                <Skeleton className="h-14 w-full rounded-xl" />
            </aside>
        </div>
    );
}

function ViewerError({ illustId }: { illustId: number }) {
    const m = useMessages();
    return (
        <div className="flex h-full flex-col items-center justify-center gap-4 bg-viewer p-8 text-center">
            <DialogTitle className="sr-only">{m.illust_load_error()}</DialogTitle>
            <div className="text-muted-foreground text-sm">{m.illust_load_error()}</div>
            <a
                href={`https://www.pixiv.net/artworks/${illustId}`}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "outline", size: "sm" })}
            >
                <HugeiconsIcon icon={ExternalLinkIcon} strokeWidth={1.8} />
                {m.illust_open_on_pixiv()}
            </a>
        </div>
    );
}

function ViewerBody({
    illustId,
    seed,
    ...rest
}: { illustId: number; seed: Illust | null } & ViewerMode & ViewerKeyboardScope) {
    // Seeded from the clicked card -> instant render; a cold deep-link has no seed
    // and fetches /illusts/{id}.
    const query = useQuery(illustDetailQueryOptions(illustId, seed));
    const illust = query.data?.illust ?? seed ?? null;
    if (illust) return <ViewerContent illust={illust} {...rest} />;
    if (query.isPending) return <ViewerSkeleton />;
    return <ViewerError illustId={illustId} />;
}

type Shown = { id: number; seed: Illust | null };

function IllustViewerDialog({
    illustId,
    seed,
    onClose,
}: {
    illustId: number | null;
    seed: Illust | null;
    onClose: () => void;
}) {
    const open = illustId != null;
    const dialogRef = useRef<HTMLDivElement>(null);
    const escapeRef = useRef<(() => void) | null>(null);
    const keyDownRef = useRef<((event: KeyboardEvent) => void) | null>(null);

    // Retain the last opened work so the content stays painted through the close
    // animation (illustId/URL clears immediately on close). Adjust-state-during-render
    // keeps `shown` in the same paint as `open`, avoiding an empty first frame.
    // `seed` is already validated against illustId by the provider, so adopt it directly.
    // Re-sync not only when the id changes but also when a seed arrives for an id we
    // retained without one (cold deep-link ?illust=123 → close → click card 123 in a
    // grid): otherwise ViewerBody keeps the stale null seed and loses the instant path.
    const [shown, setShown] = useState<Shown | null>(null);
    if (illustId != null && (shown?.id !== illustId || (seed != null && seed !== shown?.seed))) {
        setShown({ id: illustId, seed });
    }
    const m = useMessages();
    const [fullscreen, setFullscreen] = useState(false);
    const toggleFullscreen = useCallback(() => setFullscreen((f) => !f), []);
    const pointer = usePointerActivity();

    // Fullscreen drops Close; if it held focus, keep focus in the dialog so its
    // shortcuts (F, arrows, Escape) keep working.
    useEffect(() => {
        const root = dialogRef.current;
        if (fullscreen && root && !root.contains(root.ownerDocument.activeElement)) root.focus({ preventScroll: true });
    }, [fullscreen]);

    return (
        <Dialog
            open={open}
            onOpenChange={(o, details) => {
                if (o) return;
                // Escape leaves fullscreen first, then closes on the next press.
                if (fullscreen && details.reason === "escape-key") {
                    details.cancel();
                    setFullscreen(false);
                    return;
                }
                if (details.reason === "escape-key" && escapeRef.current) {
                    details.cancel();
                    escapeRef.current();
                    return;
                }
                onClose();
            }}
            onOpenChangeComplete={(isOpen) => {
                // `shown` is retained through the close ANIMATION (so content stays
                // painted as it fades out); once that animation completes, drop it so
                // ViewerBody/IllustStage fully unmount — releasing the seed reference and
                // guaranteeing a later open of the same artwork starts fresh (page 1,
                // unzoomed, not fullscreen) instead of reusing hidden stage state.
                if (!isOpen) {
                    setShown(null);
                    setFullscreen(false);
                }
            }}
        >
            <DialogContent
                ref={dialogRef}
                data-viewer-fullscreen={fullscreen ? "" : undefined}
                // Focus starts on the dialog itself, so its shortcuts work at once and no
                // control opens wearing a focus ring.
                initialFocus={dialogRef}
                onKeyDown={(event) => keyDownRef.current?.(event.nativeEvent)}
                onPointerMove={pointer.onMove}
                onPointerLeave={pointer.onLeave}
                showCloseButton={false}
                // Fullscreen grows the centered popup to the content area in place; the
                // open/close animation keeps the shared dialog's 100ms.
                className={cn(
                    // --pane-inset: the info pane's one inset, shared with the controls below.
                    "block h-[calc(var(--window-content-height)*0.85)] w-[calc(100%-2rem)] max-w-6xl gap-0 overflow-hidden rounded-2xl bg-viewer p-0 ring-hairline transition-[width,height,max-width,max-height,border-radius,background-color,box-shadow] [--pane-inset:22px] [--tw-animation-duration:100ms] sm:max-w-6xl max-md:has-[[data-comments]]:[--stage-height:25%] max-md:[&:has([data-comments])_[data-page-strip]]:hidden",
                    VIEWER_MORPH,
                    fullscreen &&
                        "h-(--window-content-height) w-full max-w-full rounded-none bg-black ring-0 sm:max-w-full",
                )}
            >
                {/* Centred on the title's first line: the pane's inset plus half its
                    26px line, less half a 32px button. */}
                <div className="absolute top-[calc(var(--pane-inset)+13px-16px)] right-[calc(var(--pane-inset)+13px-16px)] z-30 flex gap-1">
                    <button
                        type="button"
                        onClick={toggleFullscreen}
                        aria-label={fullscreen ? m.illust_exit_fullscreen() : m.illust_fullscreen()}
                        aria-keyshortcuts={open ? "F" : undefined}
                        className={cn(
                            controlClass(fullscreen),
                            // In fullscreen it stays out of the way until the pointer moves
                            // (always on touch, which has no hover).
                            fullscreen &&
                                !pointer.active &&
                                "opacity-0 pointer-coarse:opacity-100 hover:opacity-100 focus-visible:opacity-100",
                        )}
                    >
                        <HugeiconsIcon
                            icon={fullscreen ? MinimizeScreenIcon : FullScreenIcon}
                            size={16}
                            strokeWidth={2}
                        />
                    </button>
                    {!fullscreen && (
                        <DialogClose
                            render={
                                <button type="button" aria-label={m.common_close()} className={controlClass(false)} />
                            }
                        >
                            <HugeiconsIcon icon={CloseIcon} size={16} strokeWidth={2} />
                        </DialogClose>
                    )}
                </div>
                {shown && (
                    <ViewerBody
                        illustId={shown.id}
                        seed={shown.seed}
                        escapeRef={escapeRef}
                        fullscreen={fullscreen}
                        onToggleFullscreen={toggleFullscreen}
                        open={open}
                        dialogRef={dialogRef}
                        keyDownRef={keyDownRef}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

export default IllustViewerDialog;
