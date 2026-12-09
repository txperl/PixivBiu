import { HugeiconsIcon } from "@hugeicons/react";
import { type MouseEvent, memo, useEffect, useRef, useState } from "react";
import Avatar from "@/components/avatar";
import PximgImage from "@/components/pximg-image";
import { Popover, PopoverContent } from "@/components/ui/popover";
import IllustDownloadButton from "@/features/downloads/components/illust-download-button";
import { illustPageUrls } from "@/features/illusts/api";
import { useIllustViewer } from "@/features/illusts/illust-viewer";
import type { Illust } from "@/features/search/api";
import IllustBookmarkButton from "@/features/search/components/illust-bookmark-button";
import IllustPlaceholderArt from "@/features/search/components/illust-placeholder-art";
import { notePreviewOpen, previewOpenDelay } from "@/features/search/preview-intent";
import UserLink from "@/features/users/components/user-link";
import { useMessages } from "@/i18n";
import { hueFromId } from "@/lib/format";
import { CheckIcon, PagesIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

type IllustCardProps = {
    illust: Illust;
    selected?: boolean;
    selectMode?: boolean;
    selectionDisabled?: boolean;
    onSelect?: (id: number, control: HTMLElement) => void;
};

const MAX_DOTS = 10;
const PREVIEW_SIDE = "min(75vw, 75vh)";

function IllustCard({
    illust,
    selected = false,
    selectMode = false,
    selectionDisabled = false,
    onSelect,
}: IllustCardProps) {
    const m = useMessages();
    const selectable = onSelect != null;
    const selectActive = selectable && selectMode;
    const hue = hueFromId(illust.id);
    const { open: openViewer } = useIllustViewer();

    const fallbackAspect = illust.width > 0 && illust.height > 0 ? illust.width / illust.height : 1;

    const allPages = illustPageUrls(illust).map((src, i) => ({ key: i, src }));
    const totalPages = allPages.length;
    const displayedDots = Math.min(totalPages, MAX_DOTS);

    const [open, setOpen] = useState(false);
    // The dots respond on the first frame of hover; the popup waits for intent.
    const [hovering, setHovering] = useState(false);
    const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    // The preview popover root mounts on intent and unmounts after closing; one
    // per card was a large share of a long feed's JS heap.
    const [previewArmed, setPreviewArmed] = useState(false);
    const previewTriggerRef = useRef<HTMLDivElement>(null);
    const [activePage, setActivePage] = useState(0);
    const activePageRef = useRef(0);
    const dotsRef = useRef<HTMLDivElement>(null);
    const [pageAspects, setPageAspects] = useState<Record<number, number>>({});

    const currentAspect = pageAspects[activePage] ?? fallbackAspect;
    const currentIsWide = currentAspect >= 1;

    const updateActivePage = (e: MouseEvent<HTMLElement>) => {
        if (totalPages <= 1) return;
        const el = dotsRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const pos = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        const idx = Math.min(totalPages - 1, Math.floor(pos * totalPages));
        if (idx === activePageRef.current) return;
        activePageRef.current = idx;
        setActivePage(idx);
    };

    const activeDot = Math.min(displayedDots - 1, Math.floor((activePage / totalPages) * displayedDots));

    useEffect(() => {
        if (open) return notePreviewOpen();
    }, [open]);
    useEffect(() => () => clearTimeout(openTimer.current), []);

    const togglePreview = () => {
        clearTimeout(openTimer.current);
        setPreviewArmed(true);
        setOpen((value) => !value);
    };

    // Plain click/Enter/Space either selects (in select mode) or opens the viewer.
    const activate = (control: HTMLElement) => {
        if (selectActive) {
            if (!selectionDisabled) onSelect?.(illust.id, control);
        } else openViewer(illust);
    };

    return (
        <div
            className={cn(
                // Fixed-height text rows keep the card at IllustGrid's row height.
                "group relative h-full cursor-pointer overflow-hidden rounded-2xl bg-card transition-colors",
                selectable && selected && "outline outline-2 outline-primary -outline-offset-2",
            )}
        >
            {/* biome-ignore lint/a11y/useSemanticElements: a <button> can't wrap the nested bookmark/download/author controls; div+role=button is intentional. Selects in select mode, else opens the viewer. */}
            <div
                className="relative p-2"
                onClick={(event) => activate(event.currentTarget)}
                onKeyDown={(e) => {
                    // Only the card itself activates; ignore Enter/Space bubbling up from
                    // nested controls (author link, bookmark/download/select buttons) so
                    // they keep working from the keyboard.
                    if (e.target !== e.currentTarget) return;
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    activate(e.currentTarget);
                }}
                role="button"
                tabIndex={0}
            >
                <PximgImage
                    src={illust.image_urls.square_medium}
                    alt={illust.title}
                    fetchPriority="low"
                    fallback={<IllustPlaceholderArt hue={hue} ratio="1/1" rounded={12} />}
                    className="aspect-square w-full rounded-xl object-cover"
                />

                <div className="pointer-events-none absolute inset-2 rounded-xl bg-black/4 opacity-0 transition-opacity group-hover:opacity-100 dark:bg-white/6" />

                {selectable && (
                    <span
                        className={cn(
                            "absolute top-3.5 left-3.5 flex size-6 items-center justify-center rounded-md transition-opacity has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2",
                            selected
                                ? "bg-primary text-primary-foreground opacity-100"
                                : cn(
                                      "border-2 border-white/95 bg-black/45 text-white",
                                      selectActive
                                          ? "opacity-100"
                                          : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
                                  ),
                        )}
                    >
                        <input
                            type="checkbox"
                            checked={selected}
                            disabled={selectionDisabled}
                            aria-label={m.downloads_selection_select_work({ title: illust.title })}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => onSelect?.(illust.id, event.currentTarget)}
                            className="absolute -top-2.5 -left-2.5 size-11 cursor-pointer opacity-0 disabled:cursor-wait"
                        />
                        {selected && (
                            <HugeiconsIcon
                                icon={CheckIcon}
                                size={14}
                                strokeWidth={2.5}
                                className="pointer-events-none"
                            />
                        )}
                    </span>
                )}

                <div className="pointer-events-none absolute top-3.5 right-3.5">
                    {illust.page_count > 1 && (
                        <div className="flex items-center gap-1 rounded-full bg-[rgba(30,20,15,0.8)] px-2 py-[3px] font-mono text-[10.5px] text-white transition-opacity duration-150 group-hover:opacity-0">
                            <HugeiconsIcon icon={PagesIcon} size={11} strokeWidth={1.5} />
                            {illust.page_count}
                        </div>
                    )}

                    <div className="pointer-events-auto absolute top-0 right-0 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        {/* biome-ignore lint/a11y/useSemanticElements: nested inside the card's role="button" div, where a <button> is invalid. */}
                        <div
                            ref={previewTriggerRef}
                            role="button"
                            tabIndex={0}
                            aria-label={
                                totalPages > 1 ? m.illust_preview_pages({ count: totalPages }) : m.illust_preview()
                            }
                            aria-haspopup="dialog"
                            aria-expanded={open}
                            className={cn(
                                "flex cursor-default items-center rounded-full bg-[rgba(30,20,15,0.8)] px-2.5 py-2 outline-none",
                                illust.page_count <= 1 && "px-2",
                            )}
                            onPointerEnter={() => setPreviewArmed(true)}
                            onFocus={() => setPreviewArmed(true)}
                            onBlur={() => {
                                if (!open) setPreviewArmed(false);
                            }}
                            onMouseEnter={(e) => {
                                updateActivePage(e);
                                setPreviewArmed(true);
                                setHovering(true);
                                clearTimeout(openTimer.current);
                                const delay = previewOpenDelay();
                                if (delay === 0) setOpen(true);
                                else openTimer.current = setTimeout(() => setOpen(true), delay);
                            }}
                            onMouseLeave={() => {
                                clearTimeout(openTimer.current);
                                setHovering(false);
                                setOpen(false);
                            }}
                            onMouseMove={updateActivePage}
                            onClick={togglePreview}
                            onKeyDown={(e) => {
                                if (e.key !== "Enter" && e.key !== " ") return;
                                e.preventDefault();
                                togglePreview();
                            }}
                        >
                            <div ref={dotsRef} className="flex items-center gap-1">
                                {allPages.slice(0, displayedDots).map((page, i) => (
                                    <span
                                        key={page.key}
                                        className={cn(
                                            "block h-1.5 w-1.5 rounded-full transition-colors",
                                            (open || hovering) && i === activeDot ? "bg-white" : "bg-white/55",
                                        )}
                                    />
                                ))}
                            </div>
                        </div>
                        {previewArmed && (
                            <Popover
                                open={open}
                                onOpenChange={(next, details) => {
                                    // The trigger isn't a Base UI trigger, so a press on it reads as
                                    // outside; its own click handler toggles instead.
                                    if (
                                        !next &&
                                        details.reason === "outside-press" &&
                                        details.event.target instanceof Node &&
                                        previewTriggerRef.current?.contains(details.event.target)
                                    )
                                        return;
                                    setOpen(next);
                                }}
                                onOpenChangeComplete={(next) => {
                                    if (!next) setPreviewArmed(false);
                                }}
                            >
                                <PopoverContent
                                    anchor={previewTriggerRef}
                                    finalFocus={previewTriggerRef}
                                    side="right"
                                    sideOffset={8}
                                    className="w-auto p-1.5"
                                >
                                    <div
                                        className="relative overflow-hidden rounded-md bg-muted"
                                        style={{
                                            aspectRatio: currentAspect,
                                            width: currentIsWide ? PREVIEW_SIDE : undefined,
                                            height: currentIsWide ? undefined : PREVIEW_SIDE,
                                        }}
                                    >
                                        <PximgImage
                                            key={allPages[activePage].src}
                                            src={allPages[activePage].src}
                                            alt={illust.title}
                                            fallback={<IllustPlaceholderArt hue={hue} rounded={6} fill />}
                                            className="block h-full w-full object-cover"
                                            onLoad={(img) => {
                                                if (!img.naturalWidth || !img.naturalHeight) return;
                                                const ratio = img.naturalWidth / img.naturalHeight;
                                                setPageAspects((prev) =>
                                                    prev[activePage] === ratio
                                                        ? prev
                                                        : { ...prev, [activePage]: ratio },
                                                );
                                            }}
                                        />
                                        {totalPages > 1 && (
                                            <div className="absolute top-2 right-2 rounded-full bg-[rgba(30,20,15,0.8)] px-2 py-[3px] font-mono text-[10.5px] text-white">
                                                {activePage + 1}/{totalPages}
                                            </div>
                                        )}
                                    </div>
                                </PopoverContent>
                            </Popover>
                        )}
                    </div>
                </div>

                {selectable && <IllustDownloadButton illustId={illust.id} />}
            </div>

            <div className="px-3.5 pt-1 pb-3.5">
                <div className="h-5 truncate font-medium text-foreground text-sm">{illust.title}</div>
                <div className="mt-1.5 flex h-5 items-center gap-1.5 text-muted-foreground text-xs">
                    <UserLink userId={illust.user.id} className="flex min-w-0 flex-1 items-center gap-1.5">
                        <Avatar hue={hueFromId(illust.user.id)} initial={illust.user.name[0] ?? "?"} size={18} />
                        <span className="truncate hover:underline">{illust.user.name}</span>
                    </UserLink>
                    <IllustBookmarkButton key={illust.id} illust={illust} />
                </div>
            </div>
        </div>
    );
}

// Memoized: grids hold hundreds of cards, and their props (cached illust objects,
// a per-card selected flag, stable handlers) only change for the card affected.
export default memo(IllustCard);
