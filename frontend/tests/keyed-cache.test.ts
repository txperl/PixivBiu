import { describe, expect, test } from "bun:test";
import { hashKey, notifyManager, QueryClient } from "@tanstack/react-query";
import { subscribeKey } from "../src/lib/query/keyed-cache";

// Deliver batched notifications synchronously.
notifyManager.setScheduler((callback) => callback());

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

describe("keyed cache subscriptions", () => {
    test("notify only listeners of the changed query and create no entry", () => {
        const client = new QueryClient();
        const key = ["bookmark-detail", "a:1", 7];
        let hits = 0;
        let others = 0;
        const off = subscribeKey(client, hashKey(key), () => hits++);
        const offOther = subscribeKey(client, hashKey(["bookmark-detail", "a:1", 8]), () => others++);
        expect(client.getQueryCache().getAll()).toHaveLength(0);
        client.setQueryData(key, { is_bookmarked: true });
        expect(hits).toBeGreaterThan(0);
        expect(others).toBe(0);
        expect(client.getQueryCache().get(hashKey(key))?.state.data).toEqual({ is_bookmarked: true });
        off();
        offOther();
    });

    test("track pending mutations by exact key", async () => {
        const client = new QueryClient();
        const mutationKey = ["bookmark-mutation", "a:1", 7];
        const pending: number[] = [];
        const off = subscribeKey(client, hashKey(mutationKey), () =>
            pending.push(client.isMutating({ mutationKey, exact: true })),
        );
        const gate = deferred();
        const run = client
            .getMutationCache()
            .build(client, { mutationKey, mutationFn: () => gate.promise })
            .execute(undefined);
        await Promise.resolve();
        expect(client.isMutating({ mutationKey, exact: true })).toBe(1);
        gate.resolve();
        await run;
        expect(pending.at(-1)).toBe(0);
        expect(pending).toContain(1);
        off();
    });

    test("release the cache subscription with the last listener", () => {
        const client = new QueryClient();
        const offA = subscribeKey(client, "a", () => {});
        const offB = subscribeKey(client, "b", () => {});
        expect(client.getQueryCache().hasListeners()).toBe(true);
        offA();
        expect(client.getQueryCache().hasListeners()).toBe(true);
        offB();
        expect(client.getQueryCache().hasListeners()).toBe(false);
        expect(client.getMutationCache().hasListeners()).toBe(false);
    });
});
