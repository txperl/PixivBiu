import { type InfiniteData, type QueryClient, queryOptions } from "@tanstack/react-query";
import { illustDetailQueryKey } from "@/features/illusts/api";
import { type ApiError, api, type components, unwrap } from "@/lib/api";
import { offsetInfiniteQueryOptions } from "@/lib/query/offset-infinite-query-options";
import { SKIP_LIST_INVALIDATION } from "@/lib/query/use-invalidate-illust-lists";

export type Comment = components["schemas"]["Comment"];
export type CommentInput = components["schemas"]["CommentInput"];
export type CommentPage = components["schemas"]["CommentPage"];
export type CommentData = InfiniteData<CommentPage, number>;
export type Conversation = { generation: number; illustId: number };
export type CommentPosition = { root?: number; offset: number };

export function commentKey(work: Conversation, root?: number) {
    return ["comments", work, root ?? 0] as const;
}

// gcTime: 0 still schedules a timer. A rapid return can beat it and reuse
// the previous visibility and posting permissions. Drafts have a separate key.
export function discardInactiveComments(client: QueryClient, work: Conversation) {
    client.removeQueries({ queryKey: ["comments", work], type: "inactive" });
}

export function commentOptions(work: Conversation, root?: number) {
    return {
        ...offsetInfiniteQueryOptions<CommentPage>({
            queryKey: commentKey(work, root),
            abortable: true,
            async fetchPage(offset, signal) {
                const { data, error } =
                    root == null
                        ? await api.GET("/illusts/{id}/comments", {
                              params: { path: { id: work.illustId }, query: { offset } },
                              signal,
                          })
                        : await api.GET("/illust-comments/{commentId}/replies", {
                              params: { path: { commentId: root }, query: { offset } },
                              signal,
                          });
                return unwrap({ data: data ?? null, error: error ?? null });
            },
        }),
        // A fresh visit must establish visibility before displaying any history.
        gcTime: 0,
        retry: false,
        refetchOnReconnect: false,
    };
}

export function stampOptions(generation: number) {
    return queryOptions({
        queryKey: ["comment-stamps", generation],
        async queryFn({ signal }) {
            const { data, error } = await api.GET("/comment-stamps", { signal });
            return unwrap({ data: data ?? null, error: error ?? null });
        },
        staleTime: Infinity,
        meta: SKIP_LIST_INVALIDATION,
    });
}

export function stampImage(id: number) {
    return `/api/v1/comment-stamps/${id}/image`;
}

export function emojiImage(id: number) {
    return `/api/v1/comment-emojis/${id}/image`;
}

export async function addComment(id: number, body: CommentInput, signal: AbortSignal) {
    const { data, error } = await api.POST("/illusts/{id}/comments", { params: { path: { id } }, body, signal });
    if (error) throw error;
    if (!data?.comment_id) throw new Error("Missing comment receipt");
    return data.comment_id;
}

export async function deleteComment(
    work: Conversation,
    account: number,
    commentId: number,
    position: CommentPosition,
    signal: AbortSignal,
) {
    const { error } = await api.DELETE("/illust-comments/{commentId}", {
        params: {
            path: { commentId },
            query: {
                account_id: account,
                illust_id: work.illustId,
                parent_comment_id: position.root,
                offset: position.offset,
            },
        },
        signal,
    });
    if (error) throw error;
}

export function uncertainWrite(error: ApiError) {
    return !error.code || error.code === "internal_error" || error.code === "upstream_error";
}

// Reconcile only the affected conversation. The detail endpoint supplies the
// total when the refreshed list is a thread or the work has no visible count.
export function reconcileComments(client: QueryClient, work: Conversation, root?: number, deleted?: number) {
    const key = commentKey(work);
    if (root && !deleted) {
        client.setQueryData<CommentData>(
            key,
            (old) =>
                old && {
                    ...old,
                    pages: old.pages.map((page) => ({
                        ...page,
                        comments: page.comments.map((row) => (row.id === root ? { ...row, has_replies: true } : row)),
                    })),
                },
        );
    }
    if (root || client.getQueryData<CommentData>(key)?.pages[0]?.total_comments == null) {
        void client.invalidateQueries({ queryKey: illustDetailQueryKey(work.illustId), exact: true });
    }
    return refreshComments(client, work, root, { deleted });
}

// Keep confirmed content if the subsequent read fails. Discard cursors
// invalidated by the write and refresh only this list's first page.
export async function refreshComments(
    client: QueryClient,
    work: Conversation,
    root?: number,
    options: { deleted?: number; verify?: boolean } = {},
) {
    const queryKey = commentKey(work, root);
    await client.cancelQueries({ queryKey, exact: true });
    client.setQueryData<CommentData>(queryKey, (old) => {
        if (!old) return;
        const first = old.pages[0];
        return {
            pages: [{ ...first, comments: first.comments.filter((row) => row.id !== options.deleted) }],
            pageParams: [0],
        };
    });
    if (options.verify) {
        // A thread can still be collapsed. Invalidation alone can resolve
        // without reading anything when no observer has mounted yet.
        await client.fetchInfiniteQuery({ ...commentOptions(work, root), staleTime: 0 });
        return;
    }
    await client.invalidateQueries({ queryKey, exact: true });
}
