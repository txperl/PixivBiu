import { useCallback, useEffect, useRef, useState } from "react";
import type { InboxEvent } from "@/features/events";
import { useEventStream, useRefreshOnReconnect } from "@/features/events";
import { type DownloadJob, type DownloadStatus, listDownloads } from "./api";
import { DOWNLOADS_PAGE_SIZE, PAGE_REFETCH_DEBOUNCE_MS } from "./constants";
import { patchJobTask, taskEventPatch } from "./task-patch";

type UseDownloadsPageParams = {
    // Empty/undefined = no status filter.
    status?: DownloadStatus[];
    page: number;
    perPage?: number;
};

export type UseDownloadsPageResult = {
    items: DownloadJob[];
    total: number;
    // Nothing has loaded yet.
    isLoading: boolean;
    // `items` still belong to the previous filter/page while the requested one loads.
    isPlaceholder: boolean;
    // The last fetch failed. `items` keeps what the same filter/page loaded
    // before, and is empty when it never loaded.
    failed: boolean;
    refetch: () => Promise<void>;
};

// Drives the Downloads management page off the server's paginated endpoint.
// Filter/page changes refetch; SSE job.* events trigger a debounced refetch;
// SSE task.* events patch items in place. State is local to each instance
// (not shared via context), unlike the provider's tracked-job store.
export function useDownloadsPage(params: UseDownloadsPageParams): UseDownloadsPageResult {
    const { status, page: requestedPage, perPage = DOWNLOADS_PAGE_SIZE } = params;
    const { subscribe } = useEventStream();

    // Stringify into a stable dep — a fresh array literal on every render
    // would re-fire the refetch effect on every state update.
    const statusKey = status?.length ? [...status].sort().join(",") : "";
    const queryKey = `${statusKey}|${requestedPage}|${perPage}`;

    const [items, setItems] = useState<DownloadJob[]>([]);
    const [total, setTotal] = useState(0);
    // The query `items` came from; null until the first fetch settles.
    const [settledKey, setSettledKey] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    const fetchEpoch = useRef(0);
    const loadedKey = useRef<string | null>(null);
    const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const refetch = useCallback(async () => {
        const epoch = ++fetchEpoch.current;
        // A dropped connection rejects instead of returning an error body.
        const data = await listDownloads({
            status: statusKey ? (statusKey.split(",") as DownloadStatus[]) : undefined,
            page: requestedPage,
            perPage,
        }).then(
            (r) => r.data,
            () => null,
        );
        // Stale response (filter/page changed mid-flight).
        if (epoch !== fetchEpoch.current) return;
        if (data) {
            loadedKey.current = queryKey;
            setItems(data.jobs);
            setTotal(data.total);
        } else if (loadedKey.current !== queryKey) {
            // Never show another filter's rows under this one.
            loadedKey.current = null;
            setItems([]);
            setTotal(0);
        }
        setFailed(!data);
        setSettledKey(queryKey);
    }, [statusKey, requestedPage, perPage, queryKey]);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    // Reconnect / resync closes the gap if the backend ring buffer evicted
    // our last_event_id and no replayed job.* events reach us.
    useRefreshOnReconnect(refetch);

    useEffect(() => {
        const off = subscribe("download", (ev: InboxEvent) => {
            if (ev.type.startsWith("job.")) {
                // Coalesce bursts of lifecycle events into a single refetch.
                if (refetchTimer.current) clearTimeout(refetchTimer.current);
                refetchTimer.current = setTimeout(() => {
                    refetchTimer.current = null;
                    void refetch();
                }, PAGE_REFETCH_DEBOUNCE_MS);
                return;
            }
            const p = taskEventPatch(ev);
            if (!p) return;
            setItems((prev) => {
                let changed = false;
                const next = prev.map((j) => {
                    if (j.id !== p.jobId) return j;
                    const patched = patchJobTask(j, p.taskId, p.patch);
                    if (patched !== j) changed = true;
                    return patched;
                });
                return changed ? next : prev;
            });
        });
        return () => {
            off();
            if (refetchTimer.current) clearTimeout(refetchTimer.current);
        };
    }, [subscribe, refetch]);

    return {
        items,
        total,
        isLoading: settledKey === null,
        isPlaceholder: settledKey !== null && settledKey !== queryKey,
        failed,
        refetch,
    };
}
