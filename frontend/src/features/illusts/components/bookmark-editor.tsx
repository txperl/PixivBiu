import { HugeiconsIcon } from "@hugeicons/react";
import { type ComponentProps, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import Chip from "@/components/chip";
import PillButton from "@/components/pill-button";
import Segmented from "@/components/segmented";
import SwapText from "@/components/swap-text";
import { PopoverContent, PopoverTitle } from "@/components/ui/popover";
import { useAuth } from "@/features/auth";
import { useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { CheckIcon, LoaderIcon, TagIcon } from "@/lib/icons";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { cn } from "@/lib/utils";
import type { Illust, Restrict } from "../api";
import { addTags, commitTyped, matchesQuery, toggleTag } from "../bookmark-draft";
import { MAX_BOOKMARK_TAGS, normalizeBookmarkTags } from "../bookmark-state";
import { useBookmarkEditor } from "../use-bookmark-editor";
import { useBookmarkTags } from "../use-bookmark-tags";
import type { IllustBookmark } from "../use-illust-bookmark";
import BookmarkTagField from "./bookmark-tag-field";
import { BookmarkTagScrollArea } from "./bookmark-tag-scroll-area";

// How long the field shows its check after a save lands.
const SAVED_MS = 1400;

function BookmarkEditorForm({
    bookmark,
    illust,
    inputRef,
    onDone,
}: {
    bookmark: IllustBookmark;
    illust: Illust;
    inputRef: RefObject<HTMLInputElement | null>;
    onDone?: () => void;
}) {
    const m = useMessages();
    const { status } = useAuth();
    const resolveError = useApiErrorMessage();
    const editor = useBookmarkEditor(bookmark);
    const publicTags = useBookmarkTags(status?.user_id, "public");
    const privateTags = useBookmarkTags(status?.user_id, "private");
    // What is typed: it filters the suggestions, and Enter or a space adds it.
    const [query, setQuery] = useState("");
    // While typing, the chip area keeps the height it had, so the popover holds still.
    const areaRef = useRef<HTMLDivElement | null>(null);
    const [heldHeight, setHeldHeight] = useState<number | null>(null);
    // The account's own tags first (the ones reused most), then the artwork's.
    const suggestions = useMemo(
        () =>
            normalizeBookmarkTags([
                ...publicTags.entries.map((tag) => tag.name),
                ...privateTags.entries.map((tag) => tag.name),
                ...illust.tags.map((tag) => tag.name),
            ]),
        [illust.tags, publicTags.entries, privateTags.entries],
    );
    const picked = editor.tags;
    const typed = query.trim();
    const full = picked.length >= MAX_BOOKMARK_TAGS;
    // Every picked tag stays in view; the rest narrow to what is typed.
    const others = suggestions.filter((name) => !picked.includes(name) && matchesQuery(name, typed));
    const canCreate = typed !== "" && !full && !picked.includes(typed) && !suggestions.includes(typed);
    const catalogLoading = publicTags.isFetching || privateTags.isFetching;
    const catalogError = publicTags.isError || privateTags.isError;
    const canLoadMore = (publicTags.hasNextPage || privateTags.hasNextPage) && !catalogLoading && !catalogError;
    const loadNextTags = () =>
        Promise.all([
            publicTags.hasNextPage ? publicTags.fetchNextPage({ cancelRefetch: false }) : undefined,
            privateTags.hasNextPage ? privateTags.fetchNextPage({ cancelRefetch: false }) : undefined,
        ]);
    // Edits stay open while a save is in flight; saves queue in order.
    const locked = !editor.ready;
    // The field's right edge carries the status: a spinner once a read or save has
    // taken 250ms, then a brief check when a save lands.
    const showSpinner = useDelayedFlag((!editor.ready && editor.detail.isFetching) || bookmark.pending, 250);
    const [justSaved, setJustSaved] = useState(false);
    useEffect(() => {
        if (editor.savedCount === 0) return;
        setJustSaved(true);
        const timer = setTimeout(() => setJustSaved(false), SAVED_MS);
        return () => clearTimeout(timer);
    }, [editor.savedCount]);
    const remove = async () => {
        if (await editor.remove()) onDone?.();
    };

    const changeQuery = (next: string) => {
        if (!query && next) setHeldHeight(areaRef.current?.offsetHeight ?? null);
        if (!next) setHeldHeight(null);
        setQuery(next);
    };
    const add = (names: string[]) => editor.setTags(addTags(picked, names));
    const problem = bookmark.errorTitle
        ? bookmark.errorTitle
        : editor.detail.isError && !editor.ready
          ? `${m.bookmark_load_error()}: ${resolveError(editor.detail.error)}`
          : !editor.valid
            ? m.bookmark_tag_invalid()
            : null;
    const retry = editor.detail.isError && !editor.ready ? () => void editor.detail.refetch() : null;

    return (
        // One 10px rhythm inside a 12px frame, so the tags get the room.
        <div data-app-controls="" className="flex flex-col gap-2.5 p-3">
            <div className="flex items-center justify-between gap-3">
                <Segmented
                    aria-label={m.bookmark_visibility()}
                    size="sm"
                    items={[
                        { value: "public", label: m.bookmark_public() },
                        { value: "private", label: m.bookmark_private() },
                    ]}
                    value={editor.restrict}
                    onChange={(v: Restrict) => editor.setRestrict(v)}
                    disabled={locked}
                />
                <span
                    title={m.bookmark_tag_limit()}
                    className={cn(
                        "whitespace-nowrap pr-1 text-[12px] text-outline tabular-nums",
                        !editor.valid && "text-destructive",
                    )}
                >
                    <SwapText value={picked.length} kind="number" /> / {MAX_BOOKMARK_TAGS}
                    <span className="sr-only"> · {m.bookmark_tag_limit()}</span>
                </span>
            </div>

            <div className="relative">
                <BookmarkTagField
                    ref={inputRef}
                    aria-label={m.bookmark_tags_title()}
                    value={query}
                    placeholder={editor.ready ? m.bookmark_tag_input_placeholder() : m.bookmark_loading()}
                    disabled={locked}
                    onChange={(event) => {
                        const value = event.currentTarget.value;
                        // Mid-composition text is still being chosen; commit nothing yet.
                        if ((event.nativeEvent as InputEvent).isComposing) return changeQuery(value);
                        const next = commitTyped(picked, value);
                        if (next.tags.length !== picked.length) editor.setTags(next.tags);
                        changeQuery(next.query);
                    }}
                    onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                        if (event.key === "Enter") {
                            event.preventDefault();
                            if (typed) {
                                if (!full) add([typed]);
                                changeQuery("");
                            } else onDone?.();
                        } else if (event.key === "Backspace" && query === "" && picked.length > 0) {
                            editor.setTags(picked.slice(0, -1));
                        }
                    }}
                    className="pr-8"
                />
                <span
                    role="status"
                    aria-label={
                        showSpinner
                            ? bookmark.pending
                                ? m.bookmark_saving()
                                : m.bookmark_loading()
                            : justSaved
                              ? m.bookmark_updated()
                              : undefined
                    }
                    className="pointer-events-none absolute top-1/2 right-2.5 flex -translate-y-1/2 text-outline"
                >
                    {showSpinner ? (
                        <HugeiconsIcon icon={LoaderIcon} size={14} className="animate-spin" />
                    ) : justSaved ? (
                        <HugeiconsIcon
                            icon={CheckIcon}
                            size={14}
                            strokeWidth={2.2}
                            className="animate-number-pop text-primary motion-reduce:animate-none"
                        />
                    ) : null}
                </span>
            </div>

            {(picked.length > 0 || suggestions.length > 0 || canCreate) && (
                <div ref={areaRef} style={heldHeight ? { minHeight: heldHeight } : undefined}>
                    {/* Up to six rows, then it scrolls. The 4px outset keeps focus
                        rings unclipped without moving the chips. */}
                    <BookmarkTagScrollArea
                        className="-m-1"
                        viewportClassName="max-h-[12.125rem]"
                        canLoadMore={canLoadMore && !typed}
                        onLoadMore={loadNextTags}
                    >
                        <fieldset aria-label={m.bookmark_tag_suggestions()} className="flex flex-wrap gap-1.5 p-1">
                            {picked.map((name) => (
                                <Chip
                                    key={name}
                                    variant="soft"
                                    size="sm"
                                    icon={TagIcon}
                                    pressed
                                    disabled={locked}
                                    onClick={() => editor.setTags(toggleTag(picked, name))}
                                >
                                    {name}
                                </Chip>
                            ))}
                            {canCreate && (
                                <Chip
                                    variant="outline"
                                    size="sm"
                                    disabled={locked}
                                    aria-label={m.bookmark_tag_add({ tag: typed })}
                                    onClick={() => {
                                        add([typed]);
                                        changeQuery("");
                                        inputRef.current?.focus();
                                    }}
                                    className="text-foreground"
                                >
                                    + {typed}
                                </Chip>
                            )}
                            {others.map((name) => (
                                <Chip
                                    key={name}
                                    variant="soft"
                                    size="sm"
                                    icon={TagIcon}
                                    pressed={false}
                                    disabled={locked || full}
                                    onClick={() => {
                                        add([name]);
                                        if (typed) changeQuery("");
                                    }}
                                >
                                    {name}
                                </Chip>
                            ))}
                        </fieldset>
                    </BookmarkTagScrollArea>
                </div>
            )}

            <div className="flex min-h-7 items-center justify-between gap-2.5 border-hairline border-t pt-2.5 text-xs">
                <span className="min-w-0" aria-live="polite">
                    {problem ? (
                        <span role="alert" className="text-destructive">
                            {problem}
                            {(retry || bookmark.errorTitle) && (
                                <button
                                    type="button"
                                    // A failed read refetches; a failed save sends the draft again.
                                    onClick={retry ?? editor.saveNow}
                                    className="ml-1.5 cursor-pointer underline"
                                >
                                    {m.bookmark_retry()}
                                </button>
                            )}
                        </span>
                    ) : catalogError ? (
                        <span className="text-muted-foreground">
                            {m.bookmark_tags_error()}{" "}
                            <button
                                type="button"
                                className="cursor-pointer underline"
                                onClick={() => {
                                    void publicTags.refetch();
                                    void privateTags.refetch();
                                }}
                            >
                                {m.bookmark_retry()}
                            </button>
                        </span>
                    ) : null}
                </span>
                {/* One pill shape: outlined to remove, filled to bookmark. */}
                {bookmark.bookmarked ? (
                    <PillButton tone="quiet" disabled={locked} onClick={() => void remove()}>
                        {m.illust_action_unbookmark()}
                    </PillButton>
                ) : (
                    <PillButton tone="filled" disabled={locked || !editor.valid} onClick={editor.saveNow}>
                        {m.illust_action_bookmark()}
                    </PillButton>
                )}
            </div>
        </div>
    );
}

export function BookmarkEditorContent({
    bookmark,
    illust,
    open,
    onDone,
    initialFocus,
    className,
    onClick,
    ...props
}: Omit<ComponentProps<typeof PopoverContent>, "children" | "initialFocus"> & {
    bookmark: IllustBookmark;
    illust: Illust;
    open: boolean;
    // Closes the editor: Enter in an empty field, or a landed removal.
    onDone?: () => void;
    // Whether opening moves focus in (to the tag field); false leaves it where it is.
    initialFocus?: boolean;
}) {
    const m = useMessages();
    const inputRef = useRef<HTMLInputElement | null>(null);
    return (
        <PopoverContent
            {...props}
            initialFocus={initialFocus === false ? false : inputRef}
            aria-label={m.bookmark_tags_title()}
            className={cn(
                "max-h-[min(var(--available-height),calc(var(--window-content-height)*0.85))] w-[22rem] max-w-[calc(100vw-2rem)] gap-0 overflow-hidden rounded-xl p-0",
                className,
            )}
            onClick={(event) => {
                event.stopPropagation();
                onClick?.(event);
            }}
        >
            <PopoverTitle className="sr-only">{m.bookmark_tags_title()}</PopoverTitle>
            {open && <BookmarkEditorForm bookmark={bookmark} illust={illust} inputRef={inputRef} onDone={onDone} />}
        </PopoverContent>
    );
}
