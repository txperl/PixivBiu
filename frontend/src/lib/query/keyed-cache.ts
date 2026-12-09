import {
    hashKey,
    type MutationKey,
    notifyManager,
    type QueryClient,
    type QueryKey,
    useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";

// Keyed reads of the Query cache for components rendered many times, such as
// artwork cards. A disabled `useQuery` builds a cache entry and an observer per
// instance, and `useIsMutating` filters the whole mutation cache in every
// instance on every event. Here one subscription per cache fans events out by
// hash, and reading never creates an entry.

type Hub = { listeners: Map<string, Set<() => void>>; release: () => void; refs: number };
const hubs = new WeakMap<QueryClient, Hub>();

function notify(hub: Hub, hash: string) {
    const set = hub.listeners.get(hash);
    if (set) for (const listener of set) listener();
}

/** Subscribe to cache events for one query or mutation key hash. */
export function subscribeKey(client: QueryClient, hash: string, listener: () => void): () => void {
    let hub = hubs.get(client);
    if (!hub) {
        const created: Hub = { listeners: new Map(), release: () => {}, refs: 0 };
        const offQueries = client.getQueryCache().subscribe((event) => notify(created, event.query.queryHash));
        const offMutations = client.getMutationCache().subscribe((event) => {
            const key = event.mutation?.options.mutationKey;
            if (key) notify(created, hashKey(key));
        });
        created.release = () => {
            offQueries();
            offMutations();
        };
        hubs.set(client, created);
        hub = created;
    }
    const current = hub;
    // Same notification timing as useIsMutating/useQuery.
    const batched = notifyManager.batchCalls(listener);
    let set = current.listeners.get(hash);
    if (!set) {
        set = new Set();
        current.listeners.set(hash, set);
    }
    set.add(batched);
    current.refs += 1;
    return () => {
        set.delete(batched);
        if (set.size === 0) current.listeners.delete(hash);
        current.refs -= 1;
        if (current.refs === 0) {
            current.release();
            hubs.delete(client);
        }
    };
}

/** Cached data for a query key without creating an entry or observer. */
export function useCachedQueryData<T>(queryKey: QueryKey): T | undefined {
    const client = useQueryClient();
    const hash = hashKey(queryKey);
    const subscribe = useCallback((listener: () => void) => subscribeKey(client, hash, listener), [client, hash]);
    const read = () => client.getQueryCache().get<T>(hash)?.state.data;
    return useSyncExternalStore(subscribe, read, read);
}

/** Pending mutations with exactly this key, shared across every instance. */
export function useIsMutatingKey(mutationKey: MutationKey): number {
    const client = useQueryClient();
    const hash = hashKey(mutationKey);
    const subscribe = useCallback((listener: () => void) => subscribeKey(client, hash, listener), [client, hash]);
    const read = () => client.isMutating({ mutationKey, exact: true });
    return useSyncExternalStore(subscribe, read, read);
}
