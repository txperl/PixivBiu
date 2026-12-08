import { describe, expect, test } from "bun:test";
import { type InfiniteData, InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";
import { offsetInfiniteQueryOptions, refreshToFirstPage } from "../src/lib/query/offset-infinite-query-options";

type Page = { illusts: number[]; next_offset: number | null };

const threePages: InfiniteData<Page, number> = {
    pages: [
        { illusts: [1], next_offset: 30 },
        { illusts: [2], next_offset: 60 },
        { illusts: [3], next_offset: 90 },
    ],
    pageParams: [0, 30, 60],
};

describe("refreshToFirstPage", () => {
    test("trims an unobserved feed to its first page and marks it stale", () => {
        const client = new QueryClient();
        const key = ["following-infinite", { restrict: "public" }];
        client.setQueryData(key, threePages);

        refreshToFirstPage(client, ["following-infinite"]);

        const data = client.getQueryData<InfiniteData<Page, number>>(key);
        expect(data?.pages).toHaveLength(1);
        expect(data?.pageParams).toEqual([0]);
        expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    });

    test("keeps the pages of a feed on screen", () => {
        const client = new QueryClient();
        const options = offsetInfiniteQueryOptions<Page>({
            queryKey: ["following-infinite", { restrict: "public" }],
            fetchPage: async () => ({ illusts: [], next_offset: null }),
        });
        client.setQueryData(options.queryKey, threePages);
        const observer = new InfiniteQueryObserver(client, { ...options, enabled: false });
        const unsubscribe = observer.subscribe(() => {});

        refreshToFirstPage(client, ["following-infinite"]);

        expect(client.getQueryData<InfiniteData<Page, number>>(options.queryKey)?.pages).toHaveLength(3);
        expect(client.getQueryState(options.queryKey)?.isInvalidated).toBe(true);
        unsubscribe();
    });
});

test("offset feeds opt out of illust-list invalidation", () => {
    const options = offsetInfiniteQueryOptions<Page>({
        queryKey: ["ranking-week-infinite"],
        fetchPage: async () => ({ illusts: [], next_offset: null }),
    });
    expect(options.meta?.skipListInvalidation).toBe(true);
});
