import type { ApiError } from "@/lib/api";
import type { Comment, CommentData, CommentInput, CommentPosition, Conversation } from "./api";

export type CommentSession = {
    work: Conversation;
    account: number;
    signal: AbortSignal;
    active: () => boolean;
};
export type ReplyTarget = { id: number; name: string; root: number };
export type CommentEntry = { row: Comment; position: CommentPosition };
export type Draft = {
    text: string;
    status?: "sending" | "uncertain" | "checking";
    error?: ApiError;
    receipt?: number;
};
export const COMMENT_LIMIT = 140;

export function draftKey(work: Conversation, reply?: ReplyTarget) {
    return ["comment-draft", work, reply?.id ?? 0] as const;
}

export function draftLocked(draft: Draft) {
    return draft.status === "sending" || draft.status === "checking";
}

export function editDraft(draft: Draft, text: string): Draft {
    if (draftLocked(draft)) return draft;
    // Editing cannot establish whether Pixiv accepted the previous write.
    return draft.status === "uncertain" ? { text, status: "uncertain" } : { text };
}

export function clearDeletedReply(reply: ReplyTarget | undefined, id: number) {
    return reply?.root === id || reply?.id === id ? undefined : reply;
}

export function commentInput(
    account: number,
    draft: Draft,
    reply?: ReplyTarget,
    stampId?: number,
): CommentInput | null {
    if (account <= 0 || draft.status) return null;
    const base = { account_id: account, parent_comment_id: reply?.id };
    if (stampId != null) return stampId > 0 ? { ...base, stamp_id: stampId } : null;
    const comment = draft.text.trim();
    if (!comment || Array.from(comment).length > COMMENT_LIMIT) return null;
    return { ...base, comment };
}

export function submitShortcut(
    event: Pick<
        KeyboardEvent,
        "key" | "isComposing" | "keyCode" | "ctrlKey" | "metaKey" | "repeat" | "shiftKey" | "altKey"
    >,
) {
    return (
        event.key === "Enter" &&
        (event.metaKey || event.ctrlKey) &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        !event.repeat &&
        !event.shiftKey &&
        !event.altKey
    );
}

// Offset pagination can overlap as new comments arrive. Keep the original
// page coordinates with the first occurrence for the ownership recheck.
export function commentRows(data?: CommentData, root?: number) {
    const seen = new Set<number>();
    const rows: CommentEntry[] = [];
    if (!data || data.pages.some((page) => page.closed)) return rows;
    for (const [index, page] of data.pages.entries()) {
        for (const row of page.comments) {
            if (seen.has(row.id)) continue;
            seen.add(row.id);
            rows.push({ row, position: { root, offset: data.pageParams[index] } });
        }
    }
    return rows;
}
