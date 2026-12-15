import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSearchParams } from "react-router";
import EmptyState from "@/components/empty-state";
import ErrorState from "@/components/error-state";
import ListLoadingOverlay from "@/components/list-loading-overlay";
import Page from "@/components/page";
import PageBeyondEnd from "@/components/page-beyond-end";
import PageHeader from "@/components/page-header";
import Pager from "@/components/pager";
import { useFilterPanel } from "@/features/activity-bar";
import { useIllustSelection } from "@/features/downloads";
import { FilteredCount, FilteredEmpty, useFilteredIllusts } from "@/features/filter";
import {
    DEFAULT_RANKING_MODE,
    isRankingMode,
    modeFor,
    periodOf,
    RANKING_PAGE_SIZE,
    type RankingMode,
    type RankingPeriod,
    type RankingVariantKey,
    rankingQueryOptions,
    variantKeyOf,
} from "@/features/ranking/api";
import RankingFilters from "@/features/ranking/components/ranking-filters";
import RankingPeriodPicker from "@/features/ranking/components/ranking-period-picker";
import { formatRankingPeriod, latestRankingDate, resolveRankingDate } from "@/features/ranking/ranking-period";
import IllustGrid, { IllustGridSkeleton } from "@/features/search/components/illust-grid";
import { useLocale, useMessages } from "@/i18n";
import { RankIcon } from "@/lib/icons";
import { usePageRefresh } from "@/lib/page-refresh";
import { pageOutcome, pagerStateOf } from "@/lib/pagination";
import { resetNumberedList, usePageFrontier, useRecordPage } from "@/lib/query/page-frontier";
import { scrollAppToTop } from "@/lib/scroll";
import { patchParams, readPage } from "@/lib/url-params";

function readMode(sp: URLSearchParams): RankingMode {
    const v = sp.get("mode");
    return isRankingMode(v) ? v : DEFAULT_RANKING_MODE;
}

function RankingPage() {
    const m = useMessages();
    const { locale } = useLocale();
    const [searchParams, setSearchParams] = useSearchParams();

    const mode = readMode(searchParams);
    const page = readPage(searchParams);
    const period = periodOf(mode);
    // The URL's date names its period by the period's last day; anything else
    // (a mid-week day, the current month) resolves to that, or to the latest.
    const latest = latestRankingDate();
    const date = resolveRankingDate(searchParams.get("date") ?? undefined, period, latest);
    const variantKey = variantKeyOf(mode);
    const offset = (page - 1) * RANKING_PAGE_SIZE;

    // The factory bakes in keepPreviousPage, so a page jump keeps the prior page on screen
    // (no skeleton flash) while a mode/date change correctly shows a skeleton for the new
    // list. The skeleton (isPending) otherwise shows only on the first load with an empty
    // cache; returning within gcTime renders cached data instantly, then revalidates.
    const { data, isPending, isError, error, isPlaceholderData, refetch } = useQuery(
        rankingQueryOptions({ mode, date, offset }),
    );

    const queryClient = useQueryClient();
    const { frontier, record } = usePageFrontier(["ranking", { mode, date }]);
    usePageRefresh(() => void resetNumberedList(queryClient, ["ranking", { mode, date }], ["ranking", { mode, date }]));
    const observed =
        data && !isPlaceholderData
            ? { page, outcome: pageOutcome(data.next_offset != null, data.illusts.length) }
            : undefined;
    useRecordPage(record, observed);
    const pagerState = pagerStateOf(frontier, page, observed);
    const beyondEnd = page > 1 && observed?.outcome === "empty";

    const { filtered, totalBefore, totalAfter } = useFilteredIllusts(data?.illusts);
    const currentIllustIds = useMemo(() => filtered.map((il) => il.id), [filtered]);
    const selection = useIllustSelection({
        identity: JSON.stringify([mode, date, page]),
        visibleIds: currentIllustIds,
        enabled: !isPending && !isError && !isPlaceholderData,
        scope: "page",
    });
    const { selected, toggle } = selection;
    useFilterPanel({
        specialFilters: null,
        specialFiltersActiveCount: 0,
        onResetSpecialFilters: null,
    });

    const updateParams = (patch: Record<string, string | undefined>, resetPage = false) => {
        setSearchParams(patchParams(searchParams, patch, resetPage));
    };

    const onPeriodChange = (nextPeriod: RankingPeriod) => {
        const nextMode = modeFor(nextPeriod, variantKey);
        updateParams(
            {
                mode: nextMode === DEFAULT_RANKING_MODE ? undefined : nextMode,
                date: resolveRankingDate(date, nextPeriod, latest),
            },
            true,
        );
    };

    const onVariantChange = (nextVariantKey: RankingVariantKey) => {
        const nextMode = modeFor(period, nextVariantKey);
        updateParams({ mode: nextMode === DEFAULT_RANKING_MODE ? undefined : nextMode }, true);
    };

    const onDateChange = (nextDate: string | undefined) => {
        updateParams({ date: nextDate }, true);
    };

    const onJumpPage = (p: number) => {
        updateParams({ page: p === 1 ? undefined : String(p) });
        scrollAppToTop();
    };

    const onPageIntent = (p: number) => {
        queryClient
            .fetchQuery(rankingQueryOptions({ mode, date, offset: (p - 1) * RANKING_PAGE_SIZE }))
            .then((d) => record({ page: p, outcome: pageOutcome(d.next_offset != null, d.illusts.length) }))
            .catch(() => {});
    };

    return (
        <Page>
            <PageHeader title={m.ranking_title()}>
                <RankingPeriodPicker period={period} date={date} latest={latest} onDateChange={onDateChange} />
            </PageHeader>

            <RankingFilters
                period={period}
                variantKey={variantKey}
                onPeriodChange={onPeriodChange}
                onVariantChange={onVariantChange}
                trailing={<FilteredCount count={isPending || isError ? undefined : totalAfter} />}
            />

            <ListLoadingOverlay active={isPlaceholderData}>
                {isPending ? (
                    <IllustGridSkeleton />
                ) : isError ? (
                    <ErrorState error={error} onRetry={() => void refetch()} />
                ) : beyondEnd ? (
                    <PageBeyondEnd target={pagerState.knownMax} onJump={onJumpPage} />
                ) : data.illusts.length === 0 ? (
                    <EmptyState
                        icon={RankIcon}
                        title={
                            date
                                ? m.ranking_empty_dated({ date: formatRankingPeriod(date, period, locale, latest) })
                                : m.ranking_empty()
                        }
                    />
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
                )}
            </ListLoadingOverlay>

            {!isPending && !isError && (data.illusts.length > 0 || beyondEnd) && (
                <Pager state={pagerState} onJump={onJumpPage} onIntent={onPageIntent} />
            )}
        </Page>
    );
}

export default RankingPage;
