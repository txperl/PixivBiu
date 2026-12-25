import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useLocation, useSearchParams } from "react-router";
import EmptyState from "@/components/empty-state";
import ErrorState from "@/components/error-state";
import ListLoadingOverlay from "@/components/list-loading-overlay";
import PageBeyondEnd from "@/components/page-beyond-end";
import Pager from "@/components/pager";
import SectionTabs from "@/components/section-tabs";
import { useFilterPanel } from "@/features/activity-bar";
import { useIllustSelection } from "@/features/downloads";
import { FilteredCount, FilteredEmpty, useFilteredIllusts } from "@/features/filter";
import {
    DEFAULT_SEARCH_ILLUST_SORT,
    DEFAULT_SEARCH_TARGET,
    DEFAULT_SEARCH_USER_SORT,
    isRankedSearchSort,
    SEARCH_DURATIONS,
    SEARCH_ILLUST_SORTS,
    SEARCH_PAGE_SIZE,
    SEARCH_TARGETS,
    type SearchDuration,
    type SearchSort,
    type SearchTarget,
    searchIllustsQueryOptions,
    searchUsersQueryOptions,
} from "@/features/search/api";
import IllustGrid, { IllustGridSkeleton } from "@/features/search/components/illust-grid";
import {
    SearchIllustSpecialFilters,
    SearchUserSpecialFilters,
} from "@/features/search/components/search-special-filters";
import UserList, { UserListSkeleton } from "@/features/search/components/user-list";
import { useIllustSearchPageSize } from "@/features/search/hooks/use-illust-search-page-size";
import { useSearchHistory } from "@/features/search/hooks/use-search-history";
import { readRefreshedAt } from "@/features/search/refreshed-at";
import { useMessages } from "@/i18n";
import { SearchIcon } from "@/lib/icons";
import { type PageObservation, pageOutcome, pagerStateOf } from "@/lib/pagination";
import { usePageFrontier, useRecordPage } from "@/lib/query/page-frontier";
import { scrollAppToTop } from "@/lib/scroll";
import { patchParams, readPage } from "@/lib/url-params";

type SearchType = "illust" | "user";

function readType(sp: URLSearchParams): SearchType {
    return sp.get("type") === "user" ? "user" : "illust";
}

function readTarget(sp: URLSearchParams): SearchTarget {
    const v = sp.get("target");
    return (SEARCH_TARGETS as readonly string[]).includes(v ?? "") ? (v as SearchTarget) : DEFAULT_SEARCH_TARGET;
}

function readSortParam(sp: URLSearchParams): SearchSort | undefined {
    const v = sp.get("sort");
    // Validate against the illust superset (includes the synthetic ranked sorts);
    // returns undefined when absent/invalid so the caller applies the per-mode default.
    return (SEARCH_ILLUST_SORTS as readonly string[]).includes(v ?? "") ? (v as SearchSort) : undefined;
}

function readDuration(sp: URLSearchParams): SearchDuration | undefined {
    const v = sp.get("duration");
    return (SEARCH_DURATIONS as readonly string[]).includes(v ?? "") ? (v as SearchDuration) : undefined;
}

function readDateParam(sp: URLSearchParams, key: "start_date" | "end_date"): string | undefined {
    const v = sp.get(key);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
}

function readExcludeAi(sp: URLSearchParams): boolean {
    return sp.get("exclude_ai") === "1";
}

function countIllustSpecialActive(
    target: SearchTarget,
    sort: SearchSort,
    duration: SearchDuration | undefined,
    startDate: string | undefined,
    endDate: string | undefined,
    excludeAi: boolean,
): number {
    let n = 0;
    if (target !== DEFAULT_SEARCH_TARGET) n++;
    if (sort !== DEFAULT_SEARCH_ILLUST_SORT) n++;
    if (duration !== undefined) n++;
    if (startDate !== undefined) n++;
    if (endDate !== undefined) n++;
    if (excludeAi) n++;
    return n;
}

type SearchResultsProps = {
    keyword: string;
};

function SearchResults({ keyword }: SearchResultsProps) {
    const m = useMessages();
    const [searchParams, setSearchParams] = useSearchParams();

    const type = readType(searchParams);
    const target = readTarget(searchParams);
    // Illust defaults to "Most bookmarked" (ranked, works for any account); user
    // search has no ranked sorts and defaults to newest-first.
    const defaultSort = type === "user" ? DEFAULT_SEARCH_USER_SORT : DEFAULT_SEARCH_ILLUST_SORT;
    // bookmarks_desc / views_desc are illust-only synthetic sorts: in user mode a
    // ranked sort from the URL is normalized to the mode default so the user
    // query/cache key, the active-filter count, and the sort control all agree; the
    // raw URL param is left untouched so it stays active when switching back to illust.
    const rawSort = readSortParam(searchParams);
    const sort: SearchSort =
        type === "user" && rawSort && isRankedSearchSort(rawSort) ? defaultSort : (rawSort ?? defaultSort);
    const duration = readDuration(searchParams);
    const startDate = readDateParam(searchParams, "start_date");
    const endDate = readDateParam(searchParams, "end_date");
    const excludeAi = readExcludeAi(searchParams);
    const page = readPage(searchParams);
    // Illust search pages in disjoint windows of SEARCH_PAGE_SIZE * sample.pages
    // for every sort (the backend fetches one window per response and returns the
    // next window's offset); user search uses Pixiv's plain page size.
    const illustWindow = useIllustSearchPageSize(type === "illust");
    const pageSize = type === "illust" ? illustWindow.pageSize : SEARCH_PAGE_SIZE;
    const offsetOf = (p: number) => (p - 1) * pageSize;
    const illustParams = {
        word: keyword,
        searchTarget: target,
        sort,
        duration,
        startDate,
        endDate,
        excludeAi: excludeAi || undefined,
    };
    const userParams = { word: keyword, sort, duration };
    // Two queries, one per mode; only the active mode fetches (`enabled`). The factories bake
    // in keepPreviousPage, so paging keeps the prior page (no skeleton flash) while a new
    // keyword/filter shows a skeleton instead of stale results.
    const illustQuery = useQuery({
        ...searchIllustsQueryOptions({ ...illustParams, offset: offsetOf(page) }, pageSize),
        enabled: type === "illust" && illustWindow.ready,
    });
    const userQuery = useQuery({
        ...searchUsersQueryOptions({ ...userParams, offset: offsetOf(page) }),
        enabled: type === "user",
    });
    const activeQuery = type === "illust" ? illustQuery : userQuery;

    // Searching what is on screen again refetches it. Until that lands, the shown results
    // are older than the request, so dim them like a page step.
    const refreshedAt = readRefreshedAt(useLocation().state);
    const refreshing = activeQuery.isFetching && refreshedAt !== undefined && activeQuery.dataUpdatedAt < refreshedAt;

    // The page stride is part of the list identity: an illust window size change (settings)
    // re-slices the results, so pages learned under the old stride no longer apply.
    const queryClient = useQueryClient();
    const { frontier, record } = usePageFrontier(
        type === "illust" ? ["search-illusts", illustParams, pageSize] : ["search-users", userParams],
    );
    const observed: PageObservation | undefined =
        activeQuery.data && !activeQuery.isPlaceholderData
            ? {
                  page,
                  outcome: pageOutcome(
                      activeQuery.data.next_offset != null,
                      "illusts" in activeQuery.data
                          ? activeQuery.data.illusts.length
                          : activeQuery.data.user_previews.length,
                  ),
              }
            : undefined;
    useRecordPage(record, observed);
    const pagerState = pagerStateOf(frontier, page, observed);
    const beyondEnd = page > 1 && observed?.outcome === "empty";

    const { push: pushHistory } = useSearchHistory();

    const { filtered, totalBefore, totalAfter } = useFilteredIllusts(illustQuery.data?.illusts);
    const currentIllustIds = useMemo(() => filtered.map((il) => il.id), [filtered]);
    const selection = useIllustSelection({
        identity: JSON.stringify([keyword, type, target, sort, duration, startDate, endDate, excludeAi, page]),
        visibleIds: currentIllustIds,
        enabled: type === "illust" && illustQuery.isSuccess && !illustQuery.isPlaceholderData,
        scope: "page",
    });
    const { selected, toggle } = selection;

    // Through a ref: react-router recreates setSearchParams on every navigation, and
    // patch feeds the filter-panel payload, so a fresh identity (e.g. opening the
    // viewer's ?illust=) would re-register the panel and re-render every kept page root.
    const setParamsRef = useRef(setSearchParams);
    setParamsRef.current = setSearchParams;
    const patch = useCallback(
        (p: Record<string, string | undefined>, resetPage = true) =>
            setParamsRef.current((sp) => patchParams(sp, p, resetPage)),
        [],
    );

    const specialFilters = useMemo(() => {
        if (type === "illust") {
            return (
                <SearchIllustSpecialFilters
                    target={target}
                    sort={sort}
                    duration={duration}
                    startDate={startDate}
                    endDate={endDate}
                    excludeAi={excludeAi}
                    onTargetChange={(v) => patch({ target: v === DEFAULT_SEARCH_TARGET ? undefined : v })}
                    onSortChange={(v) => patch({ sort: v === defaultSort ? undefined : v })}
                    onDurationChange={(v) => patch({ duration: v })}
                    onStartDateChange={(v) => patch({ start_date: v })}
                    onEndDateChange={(v) => patch({ end_date: v })}
                    onExcludeAiChange={(v) => patch({ exclude_ai: v ? "1" : undefined })}
                />
            );
        }
        return (
            <SearchUserSpecialFilters
                sort={sort}
                duration={duration}
                onSortChange={(v) => patch({ sort: v === defaultSort ? undefined : v })}
                onDurationChange={(v) => patch({ duration: v })}
            />
        );
    }, [type, target, sort, defaultSort, duration, startDate, endDate, excludeAi, patch]);

    const specialFiltersActiveCount =
        type === "illust"
            ? countIllustSpecialActive(target, sort, duration, startDate, endDate, excludeAi)
            : (sort !== defaultSort ? 1 : 0) + (duration !== undefined ? 1 : 0);

    const resetSpecialFilters = useCallback(() => {
        if (type === "illust") {
            patch({
                target: undefined,
                sort: undefined,
                duration: undefined,
                start_date: undefined,
                end_date: undefined,
                exclude_ai: undefined,
            });
        } else {
            patch({ sort: undefined, duration: undefined });
        }
    }, [type, patch]);

    useFilterPanel({
        specialFilters,
        specialFiltersActiveCount,
        onResetSpecialFilters: resetSpecialFilters,
    });

    // Record the keyword once the active query succeeds (v5 has no onSuccess). Once per
    // keyword: effects re-run when this kept-alive page is shown again, and pushing then
    // would move an old search back to the top of the history.
    const pushedKeyword = useRef<string | null>(null);
    useEffect(() => {
        if (!activeQuery.isSuccess || pushedKeyword.current === keyword) return;
        pushedKeyword.current = keyword;
        pushHistory(keyword);
    }, [keyword, activeQuery.isSuccess, pushHistory]);

    const onTabChange = (v: "illust" | "user") => patch({ type: v === "illust" ? undefined : "user" });
    const noResults = (
        <EmptyState
            icon={SearchIcon}
            title={
                activeQuery.data?.next_offset != null
                    ? m.search_empty_page_title()
                    : m.search_no_results_title({ word: keyword })
            }
        />
    );

    const onJumpPage = (p: number) => {
        patch({ page: p === 1 ? undefined : String(p) }, false);
        scrollAppToTop();
    };

    // Prefetch on intent, user search only: one illust page fans out to several
    // upstream requests, too costly to spend on a hover.
    const onPageIntent = (p: number) => {
        const fetched =
            type === "illust"
                ? null
                : queryClient
                      .fetchQuery(searchUsersQueryOptions({ ...userParams, offset: offsetOf(p) }))
                      .then((d) => pageOutcome(d.next_offset != null, d.user_previews.length));
        fetched?.then((outcome) => record({ page: p, outcome })).catch(() => {});
    };

    return (
        <>
            <SectionTabs
                value={type}
                onValueChange={onTabChange}
                items={[
                    { value: "illust", label: m.search_results_tab_illust() },
                    { value: "user", label: m.search_results_tab_user() },
                ]}
                trailing={<FilteredCount count={type === "illust" && illustQuery.isSuccess ? totalAfter : undefined} />}
            />

            <ListLoadingOverlay active={activeQuery.isPlaceholderData || refreshing}>
                {type === "illust" ? (
                    illustQuery.isPending ? (
                        <IllustGridSkeleton />
                    ) : illustQuery.isError ? (
                        <ErrorState error={illustQuery.error} onRetry={() => void illustQuery.refetch()} />
                    ) : beyondEnd ? (
                        <PageBeyondEnd target={pagerState.knownMax} onJump={onJumpPage} />
                    ) : illustQuery.data.illusts.length === 0 ? (
                        noResults
                    ) : filtered.length === 0 ? (
                        <FilteredEmpty totalBefore={totalBefore} />
                    ) : (
                        <IllustGrid
                            illusts={filtered}
                            selected={selected}
                            onToggle={toggle}
                            selectMode={selection.mode}
                            selectionDisabled={selection.disabled}
                        />
                    )
                ) : userQuery.isPending ? (
                    <UserListSkeleton />
                ) : userQuery.isError ? (
                    <ErrorState error={userQuery.error} onRetry={() => void userQuery.refetch()} />
                ) : beyondEnd ? (
                    <PageBeyondEnd target={pagerState.knownMax} onJump={onJumpPage} />
                ) : userQuery.data.user_previews.length === 0 ? (
                    noResults
                ) : (
                    <UserList previews={userQuery.data.user_previews} />
                )}
            </ListLoadingOverlay>

            {activeQuery.isSuccess && <Pager state={pagerState} onJump={onJumpPage} onIntent={onPageIntent} />}
        </>
    );
}

export default SearchResults;
