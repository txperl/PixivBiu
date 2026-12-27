import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ApiError } from "@/lib/api";
import { useIsMutatingKey } from "@/lib/query/keyed-cache";
import { type CommentPosition, deleteComment } from "./api";
import type { CommentEntry, CommentSession } from "./conversation";

export type CommentDeletion = ReturnType<typeof useCommentDeletion>;
export type DeleteConfirmation = { id: number; error?: ApiError };

export function useCommentDeletion(
    { work, account, signal, active }: CommentSession,
    onDeleted: (entry: CommentEntry) => void,
) {
    const client = useQueryClient();
    const [selection, setSelection] = useState<DeleteConfirmation>();
    const mutationKey = ["comment-delete", work];
    const pending = useIsMutatingKey(mutationKey) > 0;
    const busy = () => client.isMutating({ mutationKey, exact: true }) > 0;
    const mutation = useMutation({
        mutationKey,
        retry: false,
        networkMode: "always",
        mutationFn: ({ id, position }: { id: number; position: CommentPosition }) =>
            deleteComment(work, account, id, position, signal),
    });

    function confirm(id?: number) {
        if (!busy()) setSelection(id == null ? undefined : { id });
    }

    async function remove(entry: CommentEntry) {
        const { id } = entry.row;
        if (id !== selection?.id || !active() || busy()) return;
        try {
            await mutation.mutateAsync({ id, position: entry.position });
        } catch (err) {
            if (active()) setSelection({ id, error: err as ApiError });
            return;
        }
        if (!active()) return;
        setSelection(undefined);
        onDeleted(entry);
        return selection;
    }

    return { selection, pending, confirm, remove };
}
