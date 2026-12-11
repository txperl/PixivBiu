import { HugeiconsIcon } from "@hugeicons/react";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { SEARCH_PARAM_KEYS, searchQueriesOf } from "@/features/search/api";
import type { SearchRefreshState } from "@/features/search/refreshed-at";
import { useMessages } from "@/i18n";
import { SearchIcon } from "@/lib/icons";

type SearchBarProps = {
    // The keyword this page shows results for; empty where there are none.
    keyword?: string;
    autoFocus?: boolean;
};

function SearchBar({ keyword = "", autoFocus = false }: SearchBarProps) {
    const m = useMessages();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [searchParams] = useSearchParams();
    const [value, setValue] = useState(keyword);
    const inputRef = useRef<HTMLInputElement>(null);

    // The box always starts from this page's keyword when the page is shown: a kept-alive
    // page re-runs layout effects on reveal, before paint. Text typed but not submitted is
    // dropped, so the box never disagrees with the results below it.
    useLayoutEffect(() => setValue(keyword), [keyword]);

    useEffect(() => {
        if (autoFocus) inputRef.current?.focus();
    }, [autoFocus]);

    const submit = () => {
        const word = value.trim();
        if (!word) return;
        const next = new URLSearchParams();
        for (const k of SEARCH_PARAM_KEYS) {
            const v = searchParams.get(k);
            if (v) next.set(k, v);
        }
        next.sort();
        const current = new URLSearchParams(searchParams);
        current.sort();
        // A submitted search always fetches afresh. A keyword searched before shows its
        // cached results at once and swaps the new ones in quietly; searching what is on
        // screen again refreshes it in place, dimmed until the new results land.
        void queryClient.invalidateQueries(searchQueriesOf(word));
        const qs = next.toString();
        const href = `/search/${encodeURIComponent(word)}${qs ? `?${qs}` : ""}`;
        if (word === keyword && qs === current.toString()) {
            const state: SearchRefreshState = { refreshedAt: Date.now() };
            navigate(href, { replace: true, state });
        } else {
            navigate(href);
        }
    };

    const onSubmit = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        submit();
    };

    // Implicit form submission misses Enter when an input method handles the key, even in
    // its Latin mode. Skip only while a composition is open, where Enter picks a candidate.
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        submit();
    };

    return (
        <form onSubmit={onSubmit} className="flex items-center gap-1 pt-1">
            <div className="flex h-12 max-w-[560px] flex-1 items-center gap-3 rounded-[28px] bg-muted/60 px-4 transition-colors focus-within:bg-muted hover:bg-muted">
                <button
                    type="submit"
                    aria-label={m.search_bar_search()}
                    className="flex shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
                >
                    <HugeiconsIcon icon={SearchIcon} size={20} strokeWidth={1.5} />
                </button>
                <input
                    ref={inputRef}
                    type="search"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    onKeyDown={onKeyDown}
                    placeholder={m.search_bar_placeholder()}
                    className="h-auto w-full appearance-none bg-transparent outline-none"
                />
                {/*<kbd className="rounded-md bg-card px-2 py-[3px] font-mono text-[11px] text-muted-foreground">⌘K</kbd>*/}
            </div>
        </form>
    );
}

export default SearchBar;
