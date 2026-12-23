import { Combobox } from "@base-ui/react/combobox";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import Avatar from "@/components/avatar";
import PximgImage from "@/components/pximg-image";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth";
import { searchUsersQueryOptions, type UserPreview } from "@/features/search/api";
import { userDetailQueryOptions, userFollowingQueryOptions } from "@/features/users/api";
import { useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { hueFromId } from "@/lib/format";
import { CheckIcon, PasteIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { parseUserId } from "../parse-user-id";

export type Author = Pick<UserPreview["user"], "id" | "name" | "account" | "profile_image_urls">;

export function AuthorAvatar({ author, size }: { author: Author; size: number }) {
    return (
        <span className="block shrink-0" style={{ width: size, height: size }}>
            <PximgImage
                src={author.profile_image_urls.medium}
                alt=""
                fallback={<Avatar hue={hueFromId(author.id)} initial={author.name[0] ?? "?"} size={size} />}
                className="size-full rounded-full"
            />
        </span>
    );
}

// The authors for what was typed: the one an id or profile link points at, or
// a search by name. With nothing typed, the authors followed.
function useAuthors(text: string) {
    const userId = useAuth().status?.user_id ?? 0;
    const [query, setQuery] = useState(text);
    // One request per pause in typing: each is a Pixiv search.
    useEffect(() => {
        const timer = setTimeout(() => setQuery(text), text ? 300 : 0);
        return () => clearTimeout(timer);
    }, [text]);

    const linkedId = parseUserId(query);
    const followed = useQuery({ ...userFollowingQueryOptions({ userId, offset: 0 }), enabled: userId > 0 });
    const linked = useQuery({ ...userDetailQueryOptions(linkedId ?? 0), enabled: linkedId !== null });
    const named = useQuery({ ...searchUsersQueryOptions({ word: query }), enabled: query !== "" && linkedId === null });

    const followedAuthors: Author[] = followed.data?.user_previews.map((preview) => preview.user) ?? [];
    if (!text) return { authors: followedAuthors, settled: !followed.isLoading, error: followed.error };

    const search = linkedId === null ? named : linked;
    if (text !== query || search.isFetching) {
        // What is already here answers first.
        const word = text.toLowerCase();
        const matches = followedAuthors.filter((a) => `${a.name}\n${a.account}`.toLowerCase().includes(word));
        return { authors: matches, settled: false, error: null };
    }
    let authors: Author[] = [];
    if (linkedId === null) authors = named.data?.user_previews.map((preview) => preview.user) ?? [];
    else if (linked.data) authors = [linked.data.user];
    return { authors, settled: true, error: search.error?.code === "not_found" ? null : search.error };
}

type AuthorPickerProps = {
    // Sits before the field, in the panel's header line.
    leading: ReactNode;
    // Kept by the panel, so that coming back finds the same authors.
    input: string;
    onInputChange: (input: string) => void;
    isDone: (author: Author) => boolean;
    onPick: (author: Author) => void;
};

// The field is the panel's header and the list its body.
function AuthorPicker({ leading, input, onInputChange, isDone, onPick }: AuthorPickerProps) {
    const m = useMessages();
    const errorMessage = useApiErrorMessage();
    const { authors, settled, error } = useAuthors(input.trim());

    const paste = async () => {
        try {
            const text = await navigator.clipboard.readText();
            if (text) onInputChange(text.trim());
        } catch {
            // Denied, or no clipboard here: pasting by hand still works.
        }
    };

    return (
        <Combobox.Root<Author>
            inline
            open
            autoHighlight
            items={authors}
            filter={null}
            value={null}
            inputValue={input}
            onInputValueChange={(next, details) => {
                if (details.reason === "input-change") onInputChange(next);
            }}
            onValueChange={(author) => {
                if (author) onPick(author);
            }}
            itemToStringLabel={(author) => author.name}
            isItemEqualToValue={(a, b) => a.id === b.id}
        >
            <div className="flex h-14 items-center gap-2 border-foreground/8 border-b pr-3 pl-4">
                {leading}
                <Combobox.Input
                    autoFocus
                    aria-label={m.schedules_source_user()}
                    placeholder={m.schedules_user_placeholder()}
                    className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
                {"clipboard" in navigator && (
                    <button
                        type="button"
                        aria-label={m.common_paste()}
                        title={m.common_paste()}
                        onClick={() => void paste()}
                        className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/8 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                        <HugeiconsIcon icon={PasteIcon} size={16} strokeWidth={1.5} />
                    </button>
                )}
            </div>
            {/* Half a row shows at the end, so the list reads as longer. */}
            <ScrollArea className="h-81">
                {authors.length > 0 ? (
                    <Combobox.List className="flex flex-col gap-0.5 p-2">
                        {(author: Author) => <AuthorItem key={author.id} author={author} done={isDone(author)} />}
                    </Combobox.List>
                ) : settled ? (
                    <p
                        role={error ? "alert" : undefined}
                        className={cn(
                            "m-0 flex h-81 items-center justify-center px-8 text-center text-muted-foreground",
                            error && "text-destructive",
                        )}
                    >
                        {error ? errorMessage(error) : m.schedules_user_none()}
                    </p>
                ) : (
                    <LoadingItems />
                )}
            </ScrollArea>
        </Combobox.Root>
    );
}

function AuthorItem({ author, done }: { author: Author; done: boolean }) {
    return (
        <Combobox.Item
            value={author}
            disabled={done}
            className="group/author flex h-14 cursor-pointer select-none items-center gap-3 rounded-xl px-3 outline-hidden data-disabled:cursor-default data-highlighted:bg-primary data-highlighted:text-primary-foreground data-disabled:opacity-45"
        >
            <AuthorAvatar author={author} size={36} />
            <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-sm">{author.name}</span>
                <span className="block truncate text-muted-foreground text-xs group-data-highlighted/author:text-primary-foreground/75">
                    @{author.account}
                </span>
            </span>
            {done && <HugeiconsIcon icon={CheckIcon} size={16} strokeWidth={1.5} className="shrink-0" />}
        </Combobox.Item>
    );
}

function LoadingItems() {
    return (
        <div aria-hidden className="flex flex-col gap-0.5 p-2">
            {["w-28", "w-20", "w-32", "w-24", "w-28"].map((width, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholders
                <div key={i} className="flex h-14 items-center gap-3 px-3">
                    <Skeleton className="size-9 rounded-full" />
                    <Skeleton className={cn("h-3.5", width)} />
                </div>
            ))}
        </div>
    );
}

export default AuthorPicker;
