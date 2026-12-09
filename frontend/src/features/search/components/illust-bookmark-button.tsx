import { HugeiconsIcon } from "@hugeicons/react";
import { useId, useState } from "react";
import AnchoredTooltip from "@/components/anchored-tooltip";
import type { Illust } from "@/features/illusts/api";
import { BookmarkPopover } from "@/features/illusts/components/bookmark-popover";
import { BookmarkNavigationReset, useIllustBookmark } from "@/features/illusts/use-illust-bookmark";
import { useMessages } from "@/i18n";
import { formatCount } from "@/lib/format";
import { HeartIcon, MagnetIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

function IllustBookmarkButton({ illust, className }: { illust: Illust; className?: string }) {
    const m = useMessages();
    const errorId = useId();
    const bookmark = useIllustBookmark({
        illustId: illust.id,
        isBookmarked: illust.is_bookmarked,
        bookmarkCount: illust.total_bookmarks,
    });
    // A popup root per card is costly across hundreds of cards, so the chooser
    // mounts on intent (pointer or focus, which precede the hover/ArrowDown that
    // opens it) and unmounts once it has finished closing.
    const [chooserArmed, setChooserArmed] = useState(false);
    const disarmIfClosed = () => {
        if (!bookmark.popoverOpen) setChooserArmed(false);
    };
    const button = (
        <button
            ref={bookmark.buttonRef}
            type="button"
            onClick={(event) => {
                event.stopPropagation();
                bookmark.toggle();
            }}
            onPointerEnter={() => setChooserArmed(true)}
            onFocus={() => setChooserArmed(true)}
            onPointerLeave={disarmIfClosed}
            onBlur={disarmIfClosed}
            onMouseEnter={bookmark.openPopover}
            onMouseLeave={bookmark.scheduleClose}
            onKeyDown={bookmark.onPopoverKeyDown}
            disabled={bookmark.pending}
            aria-pressed={bookmark.bookmarked}
            aria-haspopup="dialog"
            aria-expanded={bookmark.popoverOpen}
            aria-label={bookmark.bookmarked ? m.illust_action_unbookmark() : m.illust_action_bookmark()}
            aria-describedby={bookmark.errorTitle ? errorId : undefined}
            className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 font-mono outline-none disabled:cursor-wait disabled:opacity-70",
                bookmark.bookmarked ? "text-rose-500" : "text-muted-foreground hover:text-rose-500/70",
                bookmark.errorTitle && "ring-1 ring-destructive/40",
                className,
            )}
        >
            <span
                key={bookmark.popVersion}
                className={cn(
                    "inline-flex origin-center transition-transform duration-300 ease-spring group-hover:-rotate-6 group-hover:scale-125",
                    bookmark.popVersion > 0 && "animate-bookmark-pop",
                )}
            >
                <HugeiconsIcon
                    icon={bookmark.bookmarked && bookmark.currentRestrict === "private" ? MagnetIcon : HeartIcon}
                    size={11}
                    strokeWidth={1.5}
                    fill={bookmark.bookmarked ? "currentColor" : "none"}
                />
            </span>
            {formatCount(bookmark.count)}
        </button>
    );
    return (
        <>
            {button}
            {bookmark.errorTitle && (
                <>
                    <span id={errorId} className="sr-only">
                        {bookmark.errorTitle}
                    </span>
                    <AnchoredTooltip anchorRef={bookmark.buttonRef}>{bookmark.errorTitle}</AnchoredTooltip>
                </>
            )}
            {(chooserArmed || bookmark.popoverOpen) && (
                <BookmarkPopover
                    bookmark={bookmark}
                    illust={illust}
                    onOpenChangeComplete={(open) => {
                        if (!open) setChooserArmed(false);
                    }}
                />
            )}
            {bookmark.engaged && <BookmarkNavigationReset illustId={illust.id} onNavigate={bookmark.resetEditors} />}
        </>
    );
}
export default IllustBookmarkButton;
