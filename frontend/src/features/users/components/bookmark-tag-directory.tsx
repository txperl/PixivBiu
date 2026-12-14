import { Combobox } from "@base-ui/react/combobox";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef, useState } from "react";
import { pillButtonVariants } from "@/components/pill-button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import type { Restrict } from "@/features/illusts/api";
import BookmarkTagField from "@/features/illusts/components/bookmark-tag-field";
import { BookmarkTagScrollArea } from "@/features/illusts/components/bookmark-tag-scroll-area";
import { useBookmarkTags } from "@/features/illusts/use-bookmark-tags";
import { useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { ChevronDownIcon, LoaderIcon, RefreshIcon, SearchIcon, TagIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

type TagItem = { name: string; count?: number | null; exact?: boolean };

export default function BookmarkTagDirectory({
    userId,
    restrict,
    selected,
    total,
    onSelect,
}: {
    userId: number;
    restrict: Restrict;
    selected: string;
    total?: number;
    onSelect: (tag: string) => void;
}) {
    const m = useMessages();
    const errorMessage = useApiErrorMessage();
    const query = useBookmarkTags(userId, restrict);
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [highlighted, setHighlighted] = useState<TagItem>();
    const popupRef = useRef<HTMLDivElement | null>(null);
    const catalog: TagItem[] = [{ name: "", count: total }, ...query.entries];
    if (selected && !catalog.some((tag) => tag.name === selected))
        catalog.splice(1, 0, { name: selected, count: null });
    const current = catalog.find((tag) => tag.name === selected) ?? catalog[0];
    const exact = search.trim();
    const items = exact
        ? catalog.filter((tag) =>
              (tag.name || m.bookmark_all()).toLocaleLowerCase().includes(exact.toLocaleLowerCase()),
          )
        : catalog;
    if (exact && !catalog.some((tag) => tag.name === exact)) items.push({ name: exact, count: null, exact: true });
    const choose = (name: string) => {
        onSelect(name);
        setOpen(false);
        setSearch("");
    };
    return (
        // Closer to the tabs (10px) than to the grid (18px): it refines the tab, so
        // it groups with the bar. The trigger is a quiet pill
        // holding the current tag and its count; the popup speaks the bookmark
        // editor's language (field on top, 32px rows, the current one in secondary).
        <div data-bookmark-tag-picker="" className="flex min-w-0 items-center pt-2.5 pr-5 pb-4.5" data-app-controls="">
            <Popover
                open={open}
                onOpenChange={(next) => {
                    setOpen(next);
                    if (!next) setSearch("");
                }}
            >
                <PopoverTrigger
                    render={
                        <button
                            type="button"
                            aria-label={m.bookmark_choose_tag({ tag: selected || m.bookmark_all() })}
                            title={selected || m.bookmark_all()}
                            className={cn(pillButtonVariants({ size: "md" }), "min-w-0")}
                        />
                    }
                >
                    <HugeiconsIcon icon={TagIcon} size={14} strokeWidth={1.8} className="shrink-0 text-outline" />
                    <span className="truncate">{selected || m.bookmark_all()}</span>
                    <span className="shrink-0 font-normal text-outline tabular-nums">
                        {formatCount(current.count ?? 0)}
                    </span>
                    <HugeiconsIcon
                        icon={ChevronDownIcon}
                        size={14}
                        strokeWidth={1.8}
                        className="-mr-0.5 shrink-0 in-data-popup-open:rotate-180 text-outline transition-transform duration-150 ease-standard motion-reduce:transition-none"
                    />
                </PopoverTrigger>
                <PopoverContent
                    ref={popupRef}
                    align="start"
                    sideOffset={6}
                    initialFocus={popupRef}
                    tabIndex={-1}
                    aria-label={m.bookmark_browse_tags()}
                    className="w-64 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden rounded-xl p-0"
                >
                    <PopoverTitle className="sr-only">{m.bookmark_browse_tags()}</PopoverTitle>
                    <Combobox.Root<TagItem>
                        inline
                        open={open}
                        items={items}
                        filter={null}
                        value={current}
                        inputValue={search}
                        onInputValueChange={setSearch}
                        itemToStringLabel={(item) => item.name || m.bookmark_all()}
                        isItemEqualToValue={(a, b) => a.name === b.name}
                        onItemHighlighted={setHighlighted}
                        onValueChange={(item) => {
                            if (item) choose(item.name);
                        }}
                    >
                        {/* The field, as in the bookmark editor, with Refresh at its end. */}
                        <div className="p-1.5 pb-0">
                            <div className="relative">
                                <HugeiconsIcon
                                    icon={SearchIcon}
                                    size={14}
                                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-outline"
                                />
                                <Combobox.Input
                                    render={<BookmarkTagField className="pr-9 pl-8" />}
                                    aria-label={m.bookmark_search_tags()}
                                    placeholder={m.bookmark_search_placeholder()}
                                    onKeyDown={(event) => {
                                        if (
                                            event.key !== "Enter" ||
                                            event.nativeEvent.isComposing ||
                                            event.keyCode === 229 ||
                                            !exact ||
                                            highlighted
                                        )
                                            return;
                                        event.preventDefault();
                                        choose(exact);
                                    }}
                                />
                                <button
                                    type="button"
                                    aria-label={m.bookmark_refresh()}
                                    disabled={query.isFetching}
                                    onClick={() => void query.refetch()}
                                    className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-outline outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default"
                                >
                                    <HugeiconsIcon
                                        icon={query.isFetching ? LoaderIcon : RefreshIcon}
                                        size={13}
                                        className={cn(query.isFetching && "animate-spin")}
                                    />
                                </button>
                            </div>
                        </div>
                        {/* Grows with the list, then scrolls past about seven rows. */}
                        <div className="flex flex-col">
                            <BookmarkTagScrollArea
                                viewportClassName="max-h-64"
                                canLoadMore={
                                    open && !exact && !!query.hasNextPage && !query.isFetching && !query.isError
                                }
                                onLoadMore={() => query.fetchNextPage({ cancelRefetch: false })}
                            >
                                <Combobox.List
                                    aria-label={m.bookmark_browse_tags()}
                                    className="flex flex-col gap-0.5 p-1.5"
                                >
                                    {(item: TagItem) => (
                                        <Combobox.Item
                                            value={item}
                                            key={item.name}
                                            className={cn(
                                                "group/tag flex h-8 shrink-0 cursor-pointer select-none items-center gap-3 rounded-lg px-2.5 text-[13px] text-foreground/85 outline-none transition-colors duration-150 ease-standard data-highlighted:bg-foreground/5",
                                                "data-[selected]:bg-secondary data-[selected]:font-medium data-[selected]:text-secondary-foreground",
                                            )}
                                        >
                                            <span className="min-w-0 flex-1 truncate">
                                                {item.exact
                                                    ? m.bookmark_view_tag({ tag: item.name })
                                                    : item.name || m.bookmark_all()}
                                            </span>
                                            <span className="min-w-[2ch] shrink-0 text-right font-normal text-outline text-xs tabular-nums group-data-[selected]/tag:text-secondary-foreground/70">
                                                {formatCount(item.count ?? 0)}
                                            </span>
                                        </Combobox.Item>
                                    )}
                                </Combobox.List>
                                {query.isPending && (
                                    <p role="status" className="px-4 py-2 text-muted-foreground text-xs">
                                        {m.bookmark_loading()}
                                    </p>
                                )}
                                {query.isSuccess &&
                                    !query.hasNextPage &&
                                    query.entries.length === 0 &&
                                    !selected &&
                                    !search && (
                                        <p className="px-4 py-2 text-muted-foreground text-xs">
                                            {m.bookmark_no_tags()}
                                        </p>
                                    )}
                            </BookmarkTagScrollArea>
                            {query.isError && (
                                <p
                                    role="alert"
                                    className="shrink-0 border-hairline border-t px-4 py-2 text-destructive text-xs"
                                >
                                    {m.bookmark_tags_error()}: {errorMessage(query.error)}{" "}
                                    <button type="button" className="underline" onClick={() => void query.refetch()}>
                                        {m.bookmark_retry()}
                                    </button>
                                </p>
                            )}
                        </div>
                    </Combobox.Root>
                    {query.isFetching && !query.isPending && (
                        <span role="status" className="sr-only">
                            {m.bookmark_refreshing()}
                        </span>
                    )}
                </PopoverContent>
            </Popover>
        </div>
    );
}
