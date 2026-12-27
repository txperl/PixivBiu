import { HugeiconsIcon } from "@hugeicons/react";
import { useNavigate } from "react-router";
import AnchoredTooltip from "@/components/anchored-tooltip";
import SwapText from "@/components/swap-text";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth";
import { useMessages } from "@/i18n";
import { HeartIcon, MagnetIcon, TagIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { Illust } from "../api";
import { registeredBookmarkTags } from "../bookmark-state";
import { BookmarkNavigationReset, useBookmarkDetailQuery, useIllustBookmark } from "../use-illust-bookmark";
import { BookmarkPopover } from "./bookmark-popover";

// The viewer's bookmark, shared by the footer's button and the tag list: one
// controller per work, so both read the same detail and pending state.
export function useViewerBookmark(illust: Illust) {
    const bookmark = useIllustBookmark({
        illustId: illust.id,
        isBookmarked: illust.is_bookmarked,
        bookmarkCount: illust.total_bookmarks,
        loadDetail: true,
    });
    const query = useBookmarkDetailQuery(bookmark);
    return { bookmark, query, tags: registeredBookmarkTags(query.data) };
}

export type ViewerBookmark = ReturnType<typeof useViewerBookmark>;

// The bookmark's own tags, led by the tag mark on the secondary fill (as picked in
// the editor). Each opens the account's bookmarks filtered to it.
export function MyBookmarkTags({ viewer }: { viewer: ViewerBookmark }) {
    const { status } = useAuth();
    const navigate = useNavigate();
    const { bookmark, query, tags } = viewer;
    if (!bookmark.bookmarked) return null;
    return tags.map((name) => (
        <button
            key={name}
            type="button"
            disabled={status?.user_id == null || bookmark.pending}
            onClick={() => {
                if (status?.user_id == null) return;
                const params = new URLSearchParams({
                    tab: query.data?.restrict === "private" ? "bookmarks_private" : "bookmarks",
                    tag: name,
                });
                navigate(`/user/${status.user_id}?${params}`);
            }}
            className="inline-flex h-7 max-w-full cursor-pointer items-center gap-1 rounded-full bg-secondary px-2.5 font-medium text-secondary-foreground text-xs outline-none transition-colors duration-150 ease-standard hover:bg-secondary/70 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50"
        >
            <HugeiconsIcon icon={TagIcon} size={12} strokeWidth={1.8} className="shrink-0" />
            <span className="truncate">{name}</span>
        </button>
    ));
}

// The footer's bookmark button behaves as a card's heart: a click bookmarks or
// removes the bookmark; hover (or ArrowDown) opens the same chooser, with
// Public/Private and the tag editor. Saved, it reads just "Public" or "Private"
// beside the filled heart (magnet when private).
export function MyBookmarkButton({ illust, viewer }: { illust: Illust; viewer: ViewerBookmark }) {
    const m = useMessages();
    const { bookmark, query } = viewer;
    const visibility = bookmark.currentRestrict;
    // Saved, the filled heart already says so: the label names only the visibility
    // (or just "Bookmarked" when it never loaded, after a read error).
    const label = !bookmark.bookmarked
        ? m.illust_action_bookmark()
        : visibility === "private"
          ? m.bookmark_private()
          : visibility === "public"
            ? m.bookmark_public()
            : m.bookmark_added();
    const loading = bookmark.bookmarked && query.isPending;
    return (
        <>
            <button
                ref={bookmark.buttonRef}
                type="button"
                onClick={bookmark.toggle}
                onMouseEnter={bookmark.openPopover}
                onMouseLeave={bookmark.scheduleClose}
                onKeyDown={bookmark.onPopoverKeyDown}
                aria-pressed={bookmark.bookmarked}
                aria-haspopup="dialog"
                aria-expanded={bookmark.popoverOpen}
                aria-label={bookmark.bookmarked ? m.illust_action_unbookmark() : m.illust_action_bookmark()}
                aria-busy={loading || undefined}
                disabled={bookmark.pending}
                className="relative inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 overflow-hidden rounded-full bg-secondary @max-[300px]/actions:px-2.5 px-3.5 text-[13px] text-secondary-foreground outline-none transition-[background-color,scale] duration-150 ease-standard hover:bg-secondary/80 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-96 disabled:cursor-wait aria-expanded:bg-secondary/80 @max-[390px]/actions:[&:lang(en,ja)]:px-2.5"
            >
                <HugeiconsIcon
                    key={bookmark.popVersion}
                    aria-hidden="true"
                    icon={bookmark.bookmarked && visibility === "private" ? MagnetIcon : HeartIcon}
                    size={16}
                    strokeWidth={1.8}
                    fill={bookmark.bookmarked ? "currentColor" : "none"}
                    className={cn(
                        "shrink-0",
                        bookmark.bookmarked && "text-rose-500",
                        bookmark.popVersion > 0 && "animate-bookmark-pop motion-reduce:animate-none",
                    )}
                />
                <span
                    className="@max-[300px]/actions:hidden truncate @max-[390px]/actions:[&:lang(en,ja)]:hidden"
                    aria-hidden="true"
                >
                    <SwapText value={label} />
                </span>
                {loading && <Skeleton className="absolute inset-0 rounded-[inherit]" aria-hidden="true" />}
            </button>
            <BookmarkPopover bookmark={bookmark} illust={illust} sideOffset={10} />
            {bookmark.engaged && <BookmarkNavigationReset illustId={illust.id} onNavigate={bookmark.resetEditors} />}
            {bookmark.errorTitle && (
                <>
                    <span role="alert" className="sr-only">
                        {bookmark.errorTitle}
                    </span>
                    <AnchoredTooltip anchorRef={bookmark.buttonRef}>{bookmark.errorTitle}</AnchoredTooltip>
                </>
            )}
        </>
    );
}
