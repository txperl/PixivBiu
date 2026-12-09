import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import ConfirmPopover from "@/components/confirm-popover";
import ListLoadingOverlay from "@/components/list-loading-overlay";
import PageColumns from "@/components/page-columns";
import PageHeader from "@/components/page-header";
import Pager from "@/components/pager";
import Pill from "@/components/pill";
import { Sheet, SheetEmpty } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import type { DownloadStatus } from "@/features/downloads";
import {
    ACTIVE_STATUSES,
    DOWNLOADS_PAGE_SIZE,
    TERMINAL_STATUSES,
    useDownloadCounts,
    useDownloadMutations,
    useDownloadsPage,
} from "@/features/downloads";
import DownloadsList, { DownloadsListSkeleton } from "@/features/downloads/components/downloads-list";
import { useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { AlertIcon, CheckIcon, DeleteIcon, DownloadIcon, PagesIcon } from "@/lib/icons";
import { usePageRefresh } from "@/lib/page-refresh";
import { scrollAppToTop } from "@/lib/scroll";
import { patchParams, readPage } from "@/lib/url-params";
import { useDelayedFlag } from "@/lib/use-delayed-flag";

type Filter = "all" | "active" | "done" | "failed";

const FILTER_KEYS: Filter[] = ["all", "active", "done", "failed"];

const VALID_FILTERS = new Set<Filter>(FILTER_KEYS);

const FILTER_ICONS: Record<Filter, IconSvgElement> = {
    all: PagesIcon,
    active: DownloadIcon,
    done: CheckIcon,
    failed: AlertIcon,
};

const UNFINISHED_STATUSES: DownloadStatus[] = ["failed", "cancelled"];

// Maps the UI's filter buckets to the backend's status enum. "all" is
// undefined: no status query → server returns every job.
const FILTER_STATUSES: Record<Filter, DownloadStatus[] | undefined> = {
    all: undefined,
    active: ACTIVE_STATUSES,
    done: ["completed"],
    failed: UNFINISHED_STATUSES,
};

// Only finished records can be cleared, so the "active" bucket has nothing to clear.
const CLEAR_STATUSES: Record<Filter, DownloadStatus[] | undefined> = {
    all: TERMINAL_STATUSES,
    active: undefined,
    done: ["completed"],
    failed: UNFINISHED_STATUSES,
};

function DownloadsPage() {
    const m = useMessages();
    const resolveApiError = useApiErrorMessage();
    const [searchParams, setSearchParams] = useSearchParams();

    const filterLabels: Record<Filter, string> = {
        all: m.downloads_filter_all(),
        active: m.downloads_filter_active(),
        done: m.downloads_filter_done(),
        failed: m.downloads_filter_failed(),
    };
    const emptyTitles: Record<Filter, string> = {
        all: m.downloads_empty_all(),
        active: m.downloads_empty_active(),
        done: m.downloads_empty_done(),
        failed: m.downloads_empty_failed(),
    };
    const clearLabels: Record<Filter, string> = {
        all: m.downloads_clear_label_all(),
        active: "",
        done: m.downloads_clear_label_done(),
        failed: m.downloads_clear_label_failed(),
    };

    const filterParam = searchParams.get("filter") as Filter | null;
    const filter: Filter = filterParam && VALID_FILTERS.has(filterParam) ? filterParam : "all";
    const requestedPage = readPage(searchParams);

    const { items, total, isLoading, isPlaceholder, failed, refetch } = useDownloadsPage({
        status: FILTER_STATUSES[filter],
        page: requestedPage,
    });
    const { activeCount, doneCount } = useDownloadCounts();
    // How many records each filter holds. The server pushes the active and
    // completed counts; the overall total rides on a one-row query, and what
    // is neither active nor completed has failed or been cancelled.
    const { total: allTotal } = useDownloadsPage({ page: 1, perPage: 1 });
    const counts: Record<Filter, number> = {
        all: allTotal,
        active: activeCount,
        done: doneCount,
        failed: Math.max(0, allTotal - activeCount - doneCount),
    };
    const { clear, lastError } = useDownloadMutations();
    const [clearing, setClearing] = useState(false);
    // Defer the skeleton so a fast fetch (localhost) never flashes it; the
    // delay window renders nothing rather than the empty state, which would flash too.
    const showSkeleton = useDelayedFlag(isLoading);

    const clearStatuses = CLEAR_STATUSES[filter];
    // The "all" tab's total includes active jobs; the other clearable tabs
    // list finished records only.
    const clearableCount = filter === "all" ? Math.max(0, total - activeCount) : total;
    const clearError = lastError.clear;

    const totalPages = Math.max(1, Math.ceil(total / DOWNLOADS_PAGE_SIZE));
    const currentPage = Math.min(Math.max(1, requestedPage), totalPages);

    // Reflect server-side clamping back into the URL: if requestedPage is
    // out of range (e.g. items were removed), navigate to a valid page. Only
    // a total that describes the requested page can say so.
    const totalKnown = !isLoading && !isPlaceholder && !failed;
    useEffect(() => {
        if (!totalKnown || requestedPage === currentPage) return;
        setSearchParams((sp) => patchParams(sp, { page: currentPage === 1 ? undefined : String(currentPage) }), {
            replace: true,
        });
    }, [totalKnown, requestedPage, currentPage, setSearchParams]);

    const handleFilterChange = (next: Filter) => {
        // resetPage=true: switching filters always lands on page 1.
        setSearchParams(patchParams(searchParams, { filter: next === "all" ? undefined : next }, true));
    };

    const handleJump = (page: number) => {
        setSearchParams(patchParams(searchParams, { page: page === 1 ? undefined : String(page) }));
        scrollAppToTop();
    };

    usePageRefresh(() => void refetch());

    const onClear = async () => {
        if (!clearStatuses || clearing) return;
        setClearing(true);
        try {
            await clear(clearStatuses);
            await refetch();
        } finally {
            setClearing(false);
        }
    };

    let list: React.ReactNode;
    if (isLoading) list = showSkeleton ? <DownloadsListSkeleton /> : null;
    else if (items.length > 0) list = <DownloadsList jobs={items} />;
    else if (failed) {
        list = (
            <SheetEmpty
                icon={AlertIcon}
                title={m.common_load_failed()}
                action={
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>
                        {m.common_retry()}
                    </Button>
                }
            />
        );
    } else {
        list = <SheetEmpty icon={DownloadIcon} title={emptyTitles[filter]} hint={m.downloads_empty_hint()} />;
    }

    return (
        <div data-app-controls="" className="relative flex flex-col gap-4 px-7 pt-7 pb-7">
            <PageHeader
                title={m.downloads_title()}
                actions={
                    <>
                        {clearError && <span className="text-destructive text-xs">{resolveApiError(clearError)}</span>}
                        {clearStatuses && clearableCount > 0 && (
                            <ConfirmPopover
                                trigger={
                                    <Button variant="ghost" size="sm" disabled={clearing}>
                                        <HugeiconsIcon icon={DeleteIcon} />
                                        {m.downloads_clear()}
                                    </Button>
                                }
                                body={m.downloads_clear_confirm({ count: clearableCount, label: clearLabels[filter] })}
                                confirmLabel={m.common_clear()}
                                danger
                                align="end"
                                onConfirm={onClear}
                            />
                        )}
                    </>
                }
            />

            <PageColumns
                nav={FILTER_KEYS.map((key) => (
                    <Pill key={key} active={filter === key} onClick={() => handleFilterChange(key)}>
                        <HugeiconsIcon icon={FILTER_ICONS[key]} size={18} strokeWidth={1.5} />
                        {filterLabels[key]}
                        {counts[key] > 0 && (
                            <span className="ml-auto font-mono text-xs tabular-nums opacity-70">{counts[key]}</span>
                        )}
                    </Pill>
                ))}
            >
                <ListLoadingOverlay active={isPlaceholder}>
                    <Sheet>{list}</Sheet>
                </ListLoadingOverlay>

                {!isLoading && (
                    <Pager
                        state={{ current: currentPage, knownMax: totalPages, lastPage: totalPages }}
                        onJump={handleJump}
                    />
                )}
            </PageColumns>
        </div>
    );
}

export default DownloadsPage;
