import { expect, spyOn, test } from "bun:test";
import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import {
    createScheduleMutationOptions,
    pendingEditsOptions,
    SCHEDULES_QUERY_KEY,
    type Schedule,
    updateScheduleMutationOptions,
    withEdits,
} from "../src/features/schedules/api";
import { api } from "../src/lib/api/client";

test("a late create response cannot replace the finished run fetched by SSE", async () => {
    const client = new QueryClient();
    const task: Schedule = {
        id: "a",
        source: { type: "following", restrict: "public" },
        trigger: { every: "6h" },
        state: "idle",
        enabled: true,
        recent: [],
        created_at: "2026-12-22T00:00:00Z",
    };
    const idle = [task];
    const observer = new QueryObserver(client, {
        queryKey: SCHEDULES_QUERY_KEY,
        queryFn: async () => idle,
        initialData: [],
        staleTime: Infinity,
    });
    const seen: string[] = [];
    const unsubscribe = observer.subscribe(({ data }) => {
        if (data?.length) seen.push(data[0].state);
    });
    const response = Promise.withResolvers<void>();
    const post = spyOn(api, "POST").mockImplementationOnce(async () => {
        await response.promise;
        return { data: { ...task, state: "queued" }, response: new Response(null, { status: 201 }) };
    });
    try {
        const create = new MutationObserver(client, createScheduleMutationOptions(client));
        const pending = create.mutate({ source: task.source, trigger: task.trigger });
        await observer.refetch();
        expect(client.getQueryData(SCHEDULES_QUERY_KEY)).toEqual(idle);
        response.resolve();
        await pending;
        expect(post).toHaveBeenCalledTimes(1);
        expect(seen).not.toContain("queued");
        expect(client.getQueryData(SCHEDULES_QUERY_KEY)).toEqual(idle);
    } finally {
        post.mockRestore();
        unsubscribe();
    }
});

test("a create refreshes the list even when its event is missed", async () => {
    const client = new QueryClient();
    client.setQueryData(SCHEDULES_QUERY_KEY, []);
    const create = new MutationObserver(client, {
        ...createScheduleMutationOptions(client),
        mutationFn: async () => {},
    });
    await create.mutate({ source: { type: "user", user_id: 5 }, trigger: { every: "1h" } });
    expect(client.getQueryState(SCHEDULES_QUERY_KEY)?.isInvalidated).toBe(true);
});

test("pause and resume are sent in order without blocking edits to another task", async () => {
    const client = new QueryClient();
    const sent: string[] = [];
    const pause = Promise.withResolvers<void>();
    const edit = (id: string) =>
        new MutationObserver(client, {
            ...updateScheduleMutationOptions(client, id),
            mutationFn: async ({ enabled }) => {
                sent.push(`${id}:${enabled}`);
                if (id === "a" && !enabled) await pause.promise;
            },
        });
    const a = edit("a");
    const first = a.mutate({ enabled: false });
    const second = a.mutate({ enabled: true });
    await edit("b").mutate({ enabled: false });
    expect(sent).toEqual(["a:false", "b:false"]);
    pause.resolve();
    await Promise.all([first, second]);
    expect(sent).toEqual(["a:false", "b:false", "a:true"]);
});

test("a task shows every edit that is still being saved", async () => {
    const client = new QueryClient();
    const task = { id: "a", trigger: { every: "day", at: "03:00" }, enabled: true, state: "running" } as Schedule;
    const shown = () => {
        const { filters, select } = pendingEditsOptions("a");
        return withEdits(task, client.getMutationCache().findAll(filters).map(select));
    };
    const saved = Promise.withResolvers<void>();
    const edit = new MutationObserver(client, {
        ...updateScheduleMutationOptions(client, "a"),
        mutationFn: () => saved.promise,
    });
    const edits = [edit.mutate({ trigger: { every: "30m" } }), edit.mutate({ enabled: false })];
    expect(shown()).toEqual({ ...task, trigger: { every: "30m" }, enabled: false, state: "idle" });
    saved.resolve();
    await Promise.all(edits);
    expect(shown()).toEqual(task);
});
