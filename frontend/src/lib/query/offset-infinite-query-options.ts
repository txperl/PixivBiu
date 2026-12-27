import { type InfiniteData, infiniteQueryOptions, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { ApiError } from "@/lib/api";
import { SKIP_LIST_INVALIDATION } from "@/lib/query/use-invalidate-illust-lists";

// Shared builder for offset-paged infinite lists (the home feeds). It centralizes
// the verbose 5-generic `infiniteQueryOptions` instantiation so callers get a typed
// `number` pageParam and a typed `ApiError` (which `<ErrorState>` consumes), instead
// of the `unknown` pageParam you'd get from pinning only <T, ApiError>.
//
// Every offset-paged response exposes `next_offset` (null = no further page). offset=0
// is the first page and is already sent explicitly today (page-1 loads pass offset:0),
// so `initialPageParam: 0` reproduces current behavior — 0 is not treated as "omitted".
//
// These feeds opt out of useInvalidateIllustLists. A refetch of an infinite query
// re-pulls every loaded page one after another, so a single bookmark used to cost ten
// sequential Pixiv calls (and dead Refresh/Load-more buttons) on the next return to
// Home. Bookmark state on their cards is kept current by the write-through patch
// (usePatchCachedIllust); a change of feed membership (follow/unfollow) calls
// refreshToFirstPage instead.
//
// Cursor lists (`/users/{id}/bookmarks`, paginated by `max_bookmark_id`) deliberately
// do NOT use this — they stay on a per-page useQuery + numbered pager (see the user page).
export function offsetInfiniteQueryOptions<T extends { next_offset?: number | null }>(opts: {
    queryKey: QueryKey;
    // Reading TanStack's lazy signal opts into cancellation on unmount.
    // Preserve background completion for the existing keep-alive feeds.
    abortable?: boolean;
    fetchPage: (offset: number, signal?: AbortSignal) => Promise<T>; // caller resolves with `.then(unwrap)`
}) {
    return infiniteQueryOptions<T, ApiError, InfiniteData<T, number>, QueryKey, number>({
        queryKey: opts.queryKey,
        queryFn: (ctx) => opts.fetchPage(ctx.pageParam, opts.abortable ? ctx.signal : undefined),
        initialPageParam: 0,
        getNextPageParam: (last) => last.next_offset ?? undefined, // undefined ⇒ hasNextPage:false
        meta: SKIP_LIST_INVALIDATION,
    });
}

// Marks the infinite feeds under `queryKey` for reload on their next visit at the cost
// of one request: an unobserved feed (a hidden kept-alive page) is trimmed to its first
// page, then invalidated, so the client's refetchOnMount pulls only that page. A feed
// on screen keeps its pages (trimming would pull content out from under the reader)
// and is only marked stale.
export function refreshToFirstPage(queryClient: QueryClient, queryKey: QueryKey) {
    for (const query of queryClient.getQueryCache().findAll({ queryKey })) {
        if (query.getObserversCount() > 0) continue;
        const data = query.state.data as InfiniteData<unknown, unknown> | undefined;
        if (!data || data.pages.length <= 1) continue;
        queryClient.setQueryData<InfiniteData<unknown, unknown>>(query.queryKey, {
            pages: data.pages.slice(0, 1),
            pageParams: data.pageParams.slice(0, 1),
        });
    }
    void queryClient.invalidateQueries({ queryKey, refetchType: "none" });
}
