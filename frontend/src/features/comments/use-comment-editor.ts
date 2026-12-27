import { queryOptions, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ApiError } from "@/lib/api";
import { SKIP_LIST_INVALIDATION } from "@/lib/query/use-invalidate-illust-lists";
import { useChangeEffect } from "@/lib/use-change-effect";
import { addComment, refreshComments, uncertainWrite } from "./api";
import {
    type CommentSession,
    clearDeletedReply,
    commentInput,
    type Draft,
    draftKey,
    draftLocked,
    editDraft,
    type ReplyTarget,
} from "./conversation";

const empty: Draft = { text: "" };

type EditorOptions = {
    canSend: boolean;
    onPosted: (receipt: number, root?: number) => void;
    openThread: (root: number) => void;
};

export type CommentEditor = ReturnType<typeof useCommentEditor>;

export function useCommentEditor(
    { work, account, signal, active }: CommentSession,
    { canSend, onPosted, openThread }: EditorOptions,
) {
    const client = useQueryClient();
    const input = useRef<HTMLTextAreaElement>(null);
    const [reply, setReply] = useState<ReplyTarget>();
    const [sent, setSent] = useState<number>();

    // Only the field subscribes to text. Use the same cache entry as a synchronous
    // lock for keyboard repeats and for a viewer reopened during a public write.
    const key = draftKey(work, reply);
    const options = queryOptions<Draft>({ queryKey: key, queryFn: skipToken, meta: SKIP_LIST_INVALIDATION });
    const locked = useQuery({ ...options, select: draftLocked }).data ?? false;
    const read = () => client.getQueryData<Draft>(key) ?? empty;
    const write = (draft: Draft) => client.setQueryData(key, draft);

    useEffect(() => {
        if (!sent) return;
        const timer = window.setTimeout(() => setSent(undefined), 1200);
        return () => window.clearTimeout(timer);
    }, [sent]);
    useChangeEffect(String(reply?.id), () => input.current?.focus({ preventScroll: true }));

    function target(next?: ReplyTarget) {
        if (draftLocked(read())) return;
        setSent(undefined);
        setReply(next);
        if (next?.id === reply?.id) input.current?.focus({ preventScroll: true });
    }

    function edit(text: string) {
        if (!active()) return;
        setSent(undefined);
        write(editDraft(read(), text));
    }

    async function verify() {
        const current = read();
        if (!active() || current.status !== "uncertain") return;
        if (reply) openThread(reply.root);
        write({ ...current, status: "checking" });
        try {
            await refreshComments(client, work, reply?.root, { verify: true });
            if (active()) write({ text: current.text });
        } catch {
            if (active()) write(current);
        }
    }

    function payload(draft: Draft, stampId?: number) {
        if (!canSend || (sent && stampId == null)) return null;
        return commentInput(account, draft, reply, stampId);
    }

    async function send(stampId?: number) {
        const current = read();
        const body = payload(current, stampId);
        if (!body || !active()) return;
        setSent(undefined);
        write({ text: current.text, status: "sending" });
        let receipt: number;
        try {
            receipt = await addComment(work.illustId, body, signal);
        } catch (err) {
            if (!active()) return;
            const error = err as ApiError;
            write(uncertainWrite(error) ? { text: current.text, status: "uncertain" } : { text: current.text, error });
            return;
        }
        if (!active()) return;
        // A standalone stamp never clears the text or changes its addressee.
        write(stampId ? { text: current.text } : { text: "", receipt });
        if (reply && !(stampId && current.text)) setReply(undefined);
        setSent(receipt);
        onPosted(receipt, reply?.root);
    }

    return {
        input,
        options,
        generation: work.generation,
        canSendText: (draft: Draft) => payload(draft) != null,
        canSendStamp: canSend,
        sent: !!sent,
        reply,
        locked,
        edit,
        send,
        verify,
        target,
        clearDeleted: (id: number) => setReply((current) => clearDeletedReply(current, id)),
    };
}
