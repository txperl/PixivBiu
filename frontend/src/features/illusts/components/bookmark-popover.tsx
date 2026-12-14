import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMessages } from "@/i18n";
import { TagIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { Illust } from "../api";
import { type IllustBookmark, useBookmarkDetailQuery } from "../use-illust-bookmark";
import { BookmarkEditorContent } from "./bookmark-editor";
import { BOOKMARK_MENU_ITEM, BookmarkRestrictOptions } from "./bookmark-restrict-options";

// Keep the heart's click semantics. Hover (or ArrowDown) opens the original
// visibility chooser; the nested popover can hold a form without menu key handlers.
export function BookmarkPopover({
    bookmark,
    illust,
    align = "end",
    sideOffset = 6,
    onOpenChangeComplete,
}: {
    bookmark: IllustBookmark;
    illust: Illust;
    align?: "center" | "end";
    sideOffset?: number;
    onOpenChangeComplete?: (open: boolean) => void;
}) {
    const m = useMessages();
    const [pinned, setPinned] = useState(false);
    const detail = useBookmarkDetailQuery(bookmark);
    return (
        <Popover
            open={bookmark.popoverOpen}
            onOpenChangeComplete={onOpenChangeComplete}
            onOpenChange={(open, details) => {
                if (
                    !open &&
                    bookmark.quickEditorOpen &&
                    (details.reason === "trigger-hover" || details.reason === "focus-out")
                ) {
                    details.cancel();
                    return;
                }
                bookmark.setPopoverOpen(open);
                if (!open) bookmark.setQuickEditorOpen(false);
            }}
        >
            <PopoverContent
                ref={bookmark.popoverRef}
                anchor={bookmark.buttonRef}
                side="top"
                align={align}
                sideOffset={sideOffset}
                initialFocus={bookmark.keyboardPopover}
                finalFocus={bookmark.keyboardPopover ? bookmark.buttonRef : false}
                aria-label={m.bookmark_more()}
                className="w-auto gap-0.5 rounded-[10px] p-1"
                onMouseEnter={bookmark.keepPopoverOpen}
                onMouseMove={bookmark.keepPopoverOpen}
                onMouseLeave={bookmark.scheduleClose}
                onClick={(event) => event.stopPropagation()}
            >
                <Popover
                    open={bookmark.quickEditorOpen}
                    onOpenChange={(open, details) => {
                        if (
                            !open &&
                            details.reason !== "imperative-action" &&
                            pinned &&
                            (details.reason === "trigger-hover" || details.reason === "focus-out")
                        ) {
                            details.cancel();
                            return;
                        }
                        if (open && !bookmark.quickEditorOpen) setPinned(false);
                        bookmark.setQuickEditorOpen(open);
                        if (!open) bookmark.scheduleClose();
                    }}
                >
                    <PopoverTrigger
                        openOnHover
                        delay={100}
                        closeDelay={200}
                        disabled={bookmark.pending}
                        className={cn(
                            BOOKMARK_MENU_ITEM,
                            "text-muted-foreground hover:bg-foreground/5 hover:text-foreground data-popup-open:bg-foreground/5 data-popup-open:text-foreground",
                        )}
                        onKeyDown={(event) => {
                            if (event.key !== "ArrowRight") return;
                            event.preventDefault();
                            bookmark.setQuickEditorOpen(true);
                        }}
                    >
                        <HugeiconsIcon icon={TagIcon} size={13} strokeWidth={1.8} className="shrink-0" />
                        {m.bookmark_edit_tags()}
                    </PopoverTrigger>
                    <BookmarkEditorContent
                        bookmark={bookmark}
                        illust={illust}
                        open={bookmark.quickEditorOpen}
                        side="right"
                        align="end"
                        sideOffset={8}
                        initialFocus={bookmark.keyboardPopover}
                        finalFocus={bookmark.keyboardPopover}
                        onFocusCapture={() => setPinned(true)}
                        onPointerDownCapture={() => setPinned(true)}
                        onMouseEnter={bookmark.keepPopoverOpen}
                        onDone={() => {
                            bookmark.setQuickEditorOpen(false);
                            bookmark.setPopoverOpen(false);
                        }}
                    />
                </Popover>
                <div className="mx-2 my-0.5 h-px bg-hairline" />
                <BookmarkRestrictOptions
                    currentRestrict={bookmark.currentRestrict}
                    restrictLoading={bookmark.bookmarked && detail.isFetching}
                    pending={bookmark.pending}
                    onPick={bookmark.pickRestrict}
                />
            </PopoverContent>
        </Popover>
    );
}
