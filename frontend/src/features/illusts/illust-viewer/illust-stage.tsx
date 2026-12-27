import { HugeiconsIcon } from "@hugeicons/react";
import { type MouseEvent as ReactMouseEvent, useEffect, useMemo, useReducer, useRef, useState } from "react";
import PximgImage from "@/components/pximg-image";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type Illust, illustPageThumbUrls, illustPageUrls, illustZoomUrl } from "@/features/illusts/api";
import { useMessages } from "@/i18n";
import { ChevronLeftIcon, ChevronRightIcon, LoaderIcon } from "@/lib/icons";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { cn } from "@/lib/utils";
import IllustZoomLayer, { type ZoomAnchor } from "./illust-zoom-layer";
import { createStageTransition, stageTransition } from "./stage-transition";
import { useViewerKeyboard, type ViewerKeyboardScope } from "./use-viewer-keyboard";
import { VIEWER_MORPH } from "./viewer-motion";
import { clampViewerPage } from "./viewer-navigation";

// Mounted only for the loading candidate and keyed by its generation: selecting
// another page or retrying starts a fresh delay, and readiness removes it at once.
// Placed on the target thumbnail, or beside the counter in fullscreen.
function PageLoadingIndicator({ className }: { className: string }) {
    const shown = useDelayedFlag(true, 1000);
    if (!shown) return null;
    return (
        <span
            aria-hidden="true"
            className={cn(
                "pointer-events-none absolute flex size-4 items-center justify-center rounded-full bg-scrim text-white",
                className,
            )}
        >
            <HugeiconsIcon icon={LoaderIcon} size={12} className="animate-spin motion-reduce:animate-none" />
        </span>
    );
}

// Shown while the pointer is over the stage (always on touch, and to the keyboard);
// at the first or last page the arrow leaves rather than greying out.
function StageArrow({
    side,
    dark,
    disabled,
    onClick,
    label,
    shortcut,
}: {
    side: "left" | "right";
    // Over fullscreen black rather than the stage's light surface.
    dark: boolean;
    disabled: boolean;
    onClick: () => void;
    label: string;
    shortcut?: "ArrowLeft" | "ArrowRight";
}) {
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <button
                        type="button"
                        onClick={() => {
                            if (!disabled) onClick();
                        }}
                        aria-disabled={disabled}
                        aria-label={label}
                        aria-keyshortcuts={shortcut}
                        className={cn(
                            "absolute top-1/2 z-10 flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full opacity-0 pointer-coarse:opacity-100 outline-none transition-[opacity,background-color,scale] duration-200 ease-standard focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-94 group-hover/stage:opacity-100 aria-disabled:pointer-events-none aria-disabled:opacity-0 aria-disabled:focus-visible:opacity-40",
                            dark
                                ? "bg-white/12 text-white hover:bg-white/20"
                                : "bg-viewer/90 text-foreground shadow-sm ring-1 ring-hairline hover:bg-viewer",
                            side === "left" ? "left-4" : "right-4",
                        )}
                    />
                }
            >
                <HugeiconsIcon
                    icon={side === "left" ? ChevronLeftIcon : ChevronRightIcon}
                    size={18}
                    strokeWidth={1.8}
                />
            </TooltipTrigger>
            <TooltipContent>
                {label}
                {shortcut && <kbd>{side === "left" ? "←" : "→"}</kbd>}
            </TooltipContent>
        </Tooltip>
    );
}

// The *painted* area of an object-contain image, excluding its letterbox bars.
function paintedRect(img: HTMLImageElement) {
    const box = img.getBoundingClientRect();
    const natAspect = img.naturalWidth / img.naturalHeight;
    let w = box.width;
    let h = box.height;
    if (natAspect > box.width / box.height) h = box.width / natAspect;
    else w = box.height * natAspect;
    return { left: box.left + (box.width - w) / 2, top: box.top + (box.height - h) / 2, width: w, height: h };
}

// Fraction (0–1) of a client point within the painted area. Lets the zoom layer
// re-anchor that same point.
function containFraction(clientX: number, clientY: number, img: HTMLImageElement) {
    const r = paintedRect(img);
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { fracX: clamp((clientX - r.left) / r.width), fracY: clamp((clientY - r.top) / r.height) };
}

function isOverPainted(clientX: number, clientY: number, img: HTMLImageElement) {
    const r = paintedRect(img);
    return clientX >= r.left && clientX <= r.left + r.width && clientY >= r.top && clientY <= r.top + r.height;
}

function IllustStage({
    illust,
    fullscreen,
    onToggleFullscreen,
    open,
    dialogRef,
    keyDownRef,
}: { illust: Illust; fullscreen: boolean; onToggleFullscreen: () => void } & ViewerKeyboardScope) {
    const m = useMessages();
    const pages = useMemo(() => illustPageUrls(illust), [illust]);
    const thumbs = useMemo(() => illustPageThumbUrls(illust), [illust]);
    const total = pages.length;

    const [transition, dispatch] = useReducer(stageTransition, { index: 0, src: pages[0] }, createStageTransition);
    const { target, displayed, candidate, phase } = transition;
    const active = clampViewerPage(target.index, total);
    const busy = phase !== "idle";
    const [zoomed, setZoomed] = useState(false);
    const [anchor, setAnchor] = useState<ZoomAnchor | null>(null);
    const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const stageRef = useRef<HTMLDivElement>(null); // the area the zoom layer overlays

    const shownIndex = displayed?.index ?? 0;
    const zoomSrc = useMemo(
        () => illustZoomUrl(illust, clampViewerPage(shownIndex, total)),
        [illust, shownIndex, total],
    );

    // Same-work metadata refreshes may replace a source or change the page count.
    useEffect(() => {
        dispatch({ type: "select", target: { index: active, src: pages[active] } });
    }, [active, pages]);

    const candidateId = candidate?.id;
    const candidateSrc = candidate?.src;
    useEffect(() => {
        if (candidateId != null && phase === "loading" && !candidateSrc) {
            dispatch({ type: "fail", id: candidateId });
        }
    }, [candidateId, candidateSrc, phase]);

    const go = (next: number) => {
        const index = clampViewerPage(next, total);
        dispatch({ type: "select", target: { index, src: pages[index] } });
        setZoomed(false);
    };
    const step = (delta: -1 | 1) => go(active + delta);
    useViewerKeyboard({ dialogRef, keyDownRef, open, zoomed, total, active, step, onToggleFullscreen });
    const shortcutsEnabled = open && !zoomed;

    // The displayed frame's image, once it is measurable (loaded).
    const displayedImg = () => {
        const img = displayed
            ? stageRef.current?.querySelector<HTMLImageElement>(`[data-stage-frame="${displayed.id}"] img`)
            : null;
        return img?.isConnected && img.naturalWidth > 0 ? img : null;
    };

    // Only the painted artwork zooms (and shows the zoom cursor); in fullscreen a
    // click on its letterbox exits fullscreen instead.
    const [overArt, setOverArt] = useState(false);
    const trackOverArt = (e: ReactMouseEvent<HTMLDivElement>) => {
        const img = displayedImg();
        setOverArt(img != null && isOverPainted(e.clientX, e.clientY, img));
    };

    // A letterbox click exits fullscreen (even mid-load). An artwork click zooms in
    // anchored on the click: record the focal point (as a fraction of the painted
    // image) and where the cursor sits in the stage, so the enlarged image keeps that
    // spot under the cursor. Falls back to no anchor (centered view) if the image isn't
    // measurable yet (clicked before it loaded) or a synthetic click reports detail 0 /
    // clientX-Y 0, which aren't real coordinates.
    const onStageClick = (e: ReactMouseEvent<HTMLDivElement>) => {
        const stage = stageRef.current;
        const img = displayedImg();
        const real = e.detail > 0;
        if (real && img && !isOverPainted(e.clientX, e.clientY, img)) {
            if (fullscreen) onToggleFullscreen();
            return;
        }
        if (busy || !displayed) return;
        if (real && stage && img) {
            const view = stage.getBoundingClientRect();
            const { fracX, fracY } = containFraction(e.clientX, e.clientY, img);
            setAnchor({ fracX, fracY, cursorX: e.clientX - view.left, cursorY: e.clientY - view.top });
        } else {
            setAnchor(null);
        }
        setZoomed(true);
    };

    // Keep the active thumbnail in view as pages change, unless the strip is folded
    // away (scrolling it then could shift its clipped ancestors).
    useEffect(() => {
        if (!fullscreen) thumbRefs.current[active]?.scrollIntoView({ inline: "center", block: "nearest" });
    }, [active, fullscreen]);

    // One background across the stage and its zoom layer, so the artwork has its own ground.
    const surface = fullscreen ? "bg-black" : "bg-stage";

    return (
        <div
            className={cn(
                "group/stage relative flex h-[var(--stage-height,45vh)] shrink-0 flex-col overflow-hidden transition-[height,background-color] md:h-full md:min-w-0 md:flex-1",
                VIEWER_MORPH,
                fullscreen && "h-full",
                surface,
            )}
        >
            {/* The artwork inset lives here, not on the frames, so a page swap stays an
                instant replace while fullscreen still eases the inset away. */}
            <div
                ref={stageRef}
                className={cn(
                    "relative flex min-h-0 flex-1 items-center justify-center p-2 transition-[padding] md:p-6",
                    VIEWER_MORPH,
                    fullscreen && "p-0 md:p-0",
                )}
            >
                {/* Zoom is mouse-only by design — a plain clickable div, not a button, so it
                    isn't keyboard-activatable. */}
                {/* biome-ignore lint/a11y/noStaticElementInteractions: mouse-only zoom by design */}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation intentionally removed */}
                <div
                    onClick={onStageClick}
                    onMouseMove={trackOverArt}
                    onMouseLeave={() => setOverArt(false)}
                    aria-busy={phase === "loading"}
                    className={cn("relative size-full", !busy && overArt && "cursor-zoom-in")}
                >
                    {[displayed, candidate].map((frame) => {
                        if (!frame) return null;
                        const isCandidate = frame.id === candidateId;
                        return (
                            <div
                                key={frame.id}
                                data-stage-frame={frame.id}
                                aria-hidden={isCandidate}
                                className={cn("absolute inset-0", isCandidate && "pointer-events-none invisible")}
                            >
                                <PximgImage
                                    src={frame.src}
                                    alt={illust.title}
                                    fit="contain"
                                    loading="eager"
                                    fetchPriority="high"
                                    reveal="instant"
                                    fallback={null}
                                    className="size-full"
                                    onReady={() => dispatch({ type: "ready", id: frame.id })}
                                    onError={() => dispatch({ type: "fail", id: frame.id })}
                                />
                            </div>
                        );
                    })}
                </div>

                {phase === "error" && (
                    <div className="absolute inset-x-12 top-3 z-10 flex justify-center">
                        <div
                            role="status"
                            className="flex items-center gap-2 rounded-md bg-popover px-3 py-2 text-popover-foreground text-xs shadow-sm"
                        >
                            {m.illust_page_load_error({ page: active + 1 })}
                            <Button size="sm" variant="outline" onClick={() => dispatch({ type: "retry" })}>
                                {m.illust_page_retry()}
                            </Button>
                        </div>
                    </div>
                )}

                {total > 1 && (
                    <>
                        <StageArrow
                            side="left"
                            dark={fullscreen}
                            disabled={active === 0}
                            onClick={() => step(-1)}
                            label={m.common_prev_page()}
                            shortcut={shortcutsEnabled ? "ArrowLeft" : undefined}
                        />
                        <StageArrow
                            side="right"
                            dark={fullscreen}
                            disabled={active === total - 1}
                            onClick={() => step(1)}
                            label={m.common_next_page()}
                            shortcut={shortcutsEnabled ? "ArrowRight" : undefined}
                        />
                        {displayed && (
                            <div
                                role="status"
                                aria-live="polite"
                                aria-atomic="true"
                                className={cn(
                                    "pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 text-xs tabular-nums transition-colors",
                                    fullscreen
                                        ? "bg-white/10 text-white/90"
                                        : "bg-viewer/90 text-foreground shadow-sm ring-1 ring-hairline",
                                )}
                            >
                                {m.illust_page_counter({ current: displayed.index + 1, total })}
                                {fullscreen && phase === "loading" && candidate && (
                                    <PageLoadingIndicator
                                        key={candidate.id}
                                        className="top-1/2 left-full ml-1.5 -translate-y-1/2"
                                    />
                                )}
                            </div>
                        )}
                    </>
                )}

                {zoomed && !busy && (
                    // key remounts on page/source change so a new image re-anchors cleanly.
                    <IllustZoomLayer
                        key={zoomSrc}
                        src={zoomSrc}
                        alt={illust.title}
                        anchor={anchor}
                        onExit={() => setZoomed(false)}
                        className={surface}
                    />
                )}
            </div>

            {total > 1 && (
                // Folds away in fullscreen (0fr row) instead of unmounting, so it animates;
                // the unpadded clip lets the row reach zero despite the strip's padding.
                <div
                    data-page-strip=""
                    inert={fullscreen}
                    className={cn(
                        "grid shrink-0 transition-[grid-template-rows]",
                        VIEWER_MORPH,
                        fullscreen ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
                    )}
                >
                    <div className="min-h-0 overflow-hidden">
                        {/* Inset like the stage; 4px of top room keeps the active ring unclipped. */}
                        <div className="scrollbar-none flex gap-2 overflow-x-auto px-6 pt-1 pb-5">
                            {pages.map((src, i) => (
                                <button
                                    key={src}
                                    ref={(el) => {
                                        thumbRefs.current[i] = el;
                                    }}
                                    type="button"
                                    aria-pressed={i === active}
                                    aria-busy={i === active && phase === "loading"}
                                    onClick={() => go(i)}
                                    aria-label={m.illust_go_to_page({ page: i + 1 })}
                                    aria-current={i === active ? "true" : undefined}
                                    className={cn(
                                        "relative size-14 shrink-0 cursor-pointer overflow-hidden rounded-lg outline-offset-2 transition-[opacity,outline-color] duration-200 ease-standard",
                                        i === active
                                            ? "outline-2 outline-primary"
                                            : "opacity-55 outline-2 outline-transparent hover:opacity-100",
                                    )}
                                >
                                    <PximgImage
                                        src={thumbs[i]}
                                        alt=""
                                        fallback={<div className="size-full bg-muted-foreground/10" />}
                                        className="size-full"
                                    />
                                    {i === active && phase === "loading" && candidate && (
                                        <PageLoadingIndicator key={candidate.id} className="right-1 bottom-1" />
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default IllustStage;
