import { HugeiconsIcon } from "@hugeicons/react";
import { keepPreviousData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import EmptyState from "@/components/empty-state";
import ErrorState from "@/components/error-state";
import LineTabs from "@/components/line-tabs";
import LeapyLoading from "@/components/series-leapy/leapy-loading";
import { Button } from "@/components/ui/button";
import { useFilterPanel } from "@/features/activity-bar";
import { useIllustSelection } from "@/features/downloads";
import { FilteredEmpty, useFilteredIllusts } from "@/features/filter";
import {
    followingInfiniteQueryOptions,
    type IllustType,
    type Restrict,
    recommendedInfiniteQueryOptions,
} from "@/features/illusts/api";
import FollowingSpecialFilters from "@/features/illusts/components/following-special-filters";
import RecommendedSpecialFilters from "@/features/illusts/components/recommended-special-filters";
import { weekRankingInfiniteQueryOptions } from "@/features/ranking/api";
import IllustGrid, { IllustGridSkeleton } from "@/features/search/components/illust-grid";
import { useMessages } from "@/i18n";
import { ImageIcon, RefreshIcon } from "@/lib/icons";
import { usePageRefresh } from "@/lib/page-refresh";
import { APP_SCROLLER_SELECTOR } from "@/lib/scroll";
import { cn } from "@/lib/utils";

export type TabId = "for-you" | "week" | "follow";

type ForYouParams = { type: IllustType | undefined; includeRankingIllusts: boolean };
type FollowParams = { restrict: Restrict };

const TAB_IDS: ReadonlyArray<TabId> = ["for-you", "week", "follow"];

const DEFAULT_FOR_YOU: ForYouParams = { type: undefined, includeRankingIllusts: true };
const DEFAULT_FOLLOW: FollowParams = { restrict: "public" };

function countForYouActive(p: ForYouParams): number {
    let n = 0;
    if (p.type !== DEFAULT_FOR_YOU.type) n++;
    if (p.includeRankingIllusts !== DEFAULT_FOR_YOU.includeRankingIllusts) n++;
    return n;
}

function countFollowActive(p: FollowParams): number {
    return p.restrict !== DEFAULT_FOLLOW.restrict ? 1 : 0;
}

type Messages = ReturnType<typeof useMessages>;

function tabLabel(m: Messages, id: TabId): string {
    switch (id) {
        case "for-you":
            return m.home_tab_for_you();
        case "week":
            return m.home_tab_week();
        case "follow":
            return m.home_tab_follow();
    }
}

type HomeIllustTabsProps = {
    activeTab: TabId;
    onActiveTabChange: (id: TabId) => void;
};

function HomeIllustTabs({ activeTab, onActiveTabChange }: HomeIllustTabsProps) {
    const m = useMessages();
    const queryClient = useQueryClient();
    const [forYou, setForYou] = useState<ForYouParams>(DEFAULT_FOR_YOU);
    const [follow, setFollow] = useState<FollowParams>(DEFAULT_FOLLOW);

    // One infinite query per tab; only the active tab fetches (`enabled`). Inactive tabs
    // keep their accumulated pages in cache (gcTime), so re-selecting a tab or returning to
    // home shows its content instantly instead of re-pulling. keepPreviousData keeps the
    // grid on screen while a same-tab filter change reloads (matching the old refresh-over-
    // grid). A tab switch reads a different query, so each tab shows its own cache/skeleton
    // with no cross-tab bleed. TanStack handles dedup/races, replacing the old version refs.
    const forYouOptions = recommendedInfiniteQueryOptions({
        type: forYou.type,
        includeRankingIllusts: forYou.includeRankingIllusts,
    });
    const weekOptions = weekRankingInfiniteQueryOptions();
    const followOptions = followingInfiniteQueryOptions({ restrict: follow.restrict });

    const forYouQuery = useInfiniteQuery({
        ...forYouOptions,
        enabled: activeTab === "for-you",
        placeholderData: keepPreviousData,
    });
    const weekQuery = useInfiniteQuery({
        ...weekOptions,
        enabled: activeTab === "week",
        placeholderData: keepPreviousData,
    });
    const followQuery = useInfiniteQuery({
        ...followOptions,
        enabled: activeTab === "follow",
        placeholderData: keepPreviousData,
    });

    // Pick the active tab's query + options from a map instead of parallel ternaries; all
    // three hooks stay mounted above, only the active one is enabled.
    const byTab = {
        "for-you": { options: forYouOptions, query: forYouQuery },
        week: { options: weekOptions, query: weekQuery },
        follow: { options: followOptions, query: followQuery },
    };
    const { options: activeOptions, query } = byTab[activeTab];

    const illusts = useMemo(() => query.data?.pages.flatMap((p) => p.illusts) ?? [], [query.data?.pages]);
    const { filtered, totalBefore, totalAfter } = useFilteredIllusts(illusts);
    const currentIllustIds = useMemo(() => filtered.map((il) => il.id), [filtered]);
    const selection = useIllustSelection({
        identity: JSON.stringify([activeTab, activeOptions.queryKey]),
        visibleIds: currentIllustIds,
        enabled: !query.isPending && !query.isPlaceholderData && illusts.length > 0,
        scope: "loaded",
    });
    const { selected, toggle } = selection;

    const specialFilters: ReactNode | null = useMemo(() => {
        if (activeTab === "for-you") {
            return (
                <RecommendedSpecialFilters
                    type={forYou.type}
                    includeRankingIllusts={forYou.includeRankingIllusts}
                    onTypeChange={(v) => setForYou((p) => ({ ...p, type: v }))}
                    onIncludeRankingChange={(v) => setForYou((p) => ({ ...p, includeRankingIllusts: v }))}
                />
            );
        }
        if (activeTab === "follow") {
            return (
                <FollowingSpecialFilters
                    restrict={follow.restrict}
                    onRestrictChange={(v) => setFollow({ restrict: v })}
                />
            );
        }
        return null;
    }, [activeTab, forYou.type, forYou.includeRankingIllusts, follow.restrict]);

    const specialFiltersActiveCount =
        activeTab === "for-you" ? countForYouActive(forYou) : activeTab === "follow" ? countFollowActive(follow) : 0;

    const resetSpecialFilters = useCallback(() => {
        if (activeTab === "for-you") setForYou(DEFAULT_FOR_YOU);
        else if (activeTab === "follow") setFollow(DEFAULT_FOLLOW);
    }, [activeTab]);

    useFilterPanel({
        specialFilters,
        specialFiltersActiveCount,
        onResetSpecialFilters: resetSpecialFilters,
        totalBefore,
        totalAfter,
    });

    const handleTabChange = (v: TabId) => {
        if (v === activeTab) return;
        onActiveTabChange(v);
    };

    // Refresh: drop the active tab to page 1 and refetch fresh (replaces the old replaceAll).
    const handleRefresh = () => {
        if (query.isFetching) return;
        queryClient.resetQueries({ queryKey: activeOptions.queryKey });
    };
    usePageRefresh(handleRefresh);

    // Spin the refresh icon on an initial/refresh fetch, but not while loading more (the
    // load-more button shows its own spinner) — matching the previous behavior.
    const refreshSpinning = query.isFetching && !query.isFetchingNextPage;

    // Load the next page as the end of the feed comes within ~a screen. Auto-loading
    // pauses when a page added nothing visible (page filters removed it all), so a
    // strict filter can't pull pages forever; the button continues by hand.
    const sentinelRef = useRef<HTMLDivElement>(null);
    const pageCount = query.data?.pages.length ?? 0;
    const growth = useRef({ pages: 0, visible: 0, stalled: false });
    useEffect(() => {
        const g = growth.current;
        if (pageCount > g.pages) g.stalled = g.pages > 0 && filtered.length <= g.visible;
        else if (pageCount < g.pages) g.stalled = false;
        g.pages = pageCount;
        g.visible = filtered.length;
    }, [pageCount, filtered.length]);
    const canAutoLoad = query.hasNextPage && !query.isFetching && !query.isError;
    const fetchNextPage = query.fetchNextPage;
    // biome-ignore lint/correctness/useExhaustiveDependencies: re-observe after each page so a still-visible end keeps loading.
    useEffect(() => {
        const sentinel = sentinelRef.current;
        if (!sentinel || !canAutoLoad || growth.current.stalled) return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage();
            },
            { root: sentinel.closest(APP_SCROLLER_SELECTOR), rootMargin: "0px 0px 800px 0px" },
        );
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [canAutoLoad, fetchNextPage, pageCount]);

    return (
        <section className="flex flex-col gap-4">
            <LineTabs
                value={activeTab}
                onValueChange={handleTabChange}
                items={TAB_IDS.map((id) => ({ value: id, label: tabLabel(m, id) }))}
                trailing={
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={handleRefresh}
                        disabled={query.isFetching}
                        aria-label={m.common_refresh()}
                    >
                        <HugeiconsIcon
                            icon={RefreshIcon}
                            strokeWidth={1.5}
                            className={cn(refreshSpinning && "animate-spin motion-reduce:animate-none")}
                        />
                    </Button>
                }
            />

            {query.isPending ? (
                <IllustGridSkeleton />
            ) : query.isError && illusts.length === 0 ? (
                // Only take over the page when the FIRST load failed (nothing to show). A
                // later fetchNextPage() error keeps query.data (the loaded pages) populated
                // while flipping isError — fall through so the feed stays visible and the
                // load-more button returns to a retry state instead of the feed vanishing.
                <ErrorState error={query.error} onRetry={() => void query.refetch()} />
            ) : illusts.length === 0 ? (
                <EmptyState icon={ImageIcon} title={m.common_no_data()} />
            ) : filtered.length === 0 ? (
                <FilteredEmpty totalBefore={totalBefore} />
            ) : (
                <>
                    <IllustGrid
                        illusts={filtered}
                        selected={selected}
                        onToggle={toggle}
                        selectMode={selection.mode}
                        selectionDisabled={selection.disabled}
                    />
                    {query.hasNextPage && (
                        <div ref={sentinelRef} className="flex h-12 items-center justify-center">
                            {query.isFetchingNextPage ? (
                                <LeapyLoading size={12} />
                            ) : (
                                <Button
                                    variant={query.isFetchNextPageError ? "outline" : "ghost"}
                                    size="sm"
                                    className="text-muted-foreground"
                                    onClick={() => void query.fetchNextPage()}
                                    // Disable during ANY active fetch, not just next-page fetches: a load-more
                                    // click while the feed is refetching (stale revalidation / invalidation /
                                    // refresh) would overlap that refresh and append from the stale pages' offset.
                                    disabled={query.isFetching}
                                >
                                    {query.isFetchNextPageError ? m.common_retry() : m.common_load_more()}
                                </Button>
                            )}
                        </div>
                    )}
                </>
            )}
        </section>
    );
}

export default HomeIllustTabs;
