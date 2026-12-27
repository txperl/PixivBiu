import { describe, expect, test } from "bun:test";
import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";
import {
    type Comment,
    type CommentData,
    commentKey,
    commentOptions,
    discardInactiveComments,
    reconcileComments,
    uncertainWrite,
} from "../src/features/comments/api";
import {
    clearDeletedReply,
    commentInput,
    commentRows,
    draftKey,
    editDraft,
    submitShortcut,
} from "../src/features/comments/conversation";
import { commentParts, emojis } from "../src/features/comments/emojis";

const work = { generation: 4, illustId: 42 };
const reply = { id: 11, name: "name", root: 10 };
const row = (id: number): Comment => ({ id, user: null, date: "", comment: "text" });
const pages: CommentData = {
    pages: [
        { closed: false, comments: [row(1), row(2)], next_offset: 10 },
        { closed: false, comments: [row(2), row(3)], next_offset: 20 },
    ],
    pageParams: [0, 10],
};

describe("comment composer", () => {
    test("counts code points, preserves newlines, and rejects invalid submissions", () => {
        const text = "🌸".repeat(140);
        expect(commentInput(1, { text })).toEqual({ account_id: 1, comment: text });
        expect(commentInput(1, { text: `${text}x` })).toBeNull();
        expect(commentInput(1, { text: " \n " })).toBeNull();
        expect(commentInput(0, { text })).toBeNull();
        expect(commentInput(1, { text, status: "sending" })).toBeNull();
        expect(commentInput(1, { text, status: "uncertain" })).toBeNull();
        expect(commentInput(1, { text: " a\nb " }, reply)).toEqual({
            account_id: 1,
            comment: "a\nb",
            parent_comment_id: 11,
        });
    });
    test("only an explicit stamp submit replaces the body, never the draft", () => {
        const draft = { text: "my draft(heart)" };
        expect(commentInput(1, draft, reply, 304)).toEqual({ account_id: 1, stamp_id: 304, parent_comment_id: 11 });
        expect(commentInput(1, draft, reply)?.comment).toBe("my draft(heart)");
        expect(commentInput(1, draft, reply, 0)).toBeNull();
        expect(commentInput(1, { ...draft, status: "uncertain" }, reply, 304)).toBeNull();
        expect(commentInput(1, { ...draft, status: "sending" }, reply, 304)).toBeNull();
        const key = draftKey(work, reply);
        expect(key).not.toEqual(draftKey(work));
        expect(key).not.toEqual(draftKey({ ...work, generation: 5 }, reply));
        expect(key).not.toEqual(draftKey({ ...work, illustId: 41 }, reply));
    });
    test("a pending or unverified draft cannot be sent again or unlocked by editing", () => {
        for (const status of ["sending", "checking"] as const) {
            const draft = { text: "original", status };
            expect(editDraft(draft, "replacement")).toBe(draft);
            expect(commentInput(1, draft)).toBeNull();
            expect(commentInput(1, draft, reply, 304)).toBeNull();
        }
        const edited = editDraft({ text: "original", status: "uncertain" }, "new draft");
        expect(edited.text).toBe("new draft");
        expect(commentInput(1, edited)).toBeNull();
        expect(commentInput(1, edited, reply, 304)).toBeNull();
        expect(editDraft({ text: "", receipt: 100 }, "next")).toEqual({ text: "next" });
    });
    test("a completed deletion only clears a reply still targeting that comment or thread", () => {
        expect(clearDeletedReply(reply, reply.id)).toBeUndefined();
        expect(clearDeletedReply(reply, reply.root)).toBeUndefined();
        expect(clearDeletedReply(reply, 99)).toBe(reply);
    });
    test("inline emoji preserve text, unknown tokens and offsets", () => {
        expect(emojis.size).toBe(38);
        expect(commentParts("🌸(heaven)(excited3):heart:\n(unknown)")).toEqual([
            "🌸",
            { offset: 2, id: 104, code: "(heaven)" },
            { offset: 10, id: 309, code: "(excited3)" },
            { offset: 20, id: 501, code: ":heart:" },
            "\n(unknown)",
        ]);
        const plain = "<b>(constructor)</b> (series4) (normal: :sweat4)";
        expect(commentParts(plain)).toEqual([plain]);
        for (const [name, id] of emojis) {
            const code = `(${name})`;
            expect(commentParts(code)).toEqual([{ code, id, offset: 0 }]);
        }
    });
    test("enter and composition never submit accidentally", () => {
        const key = {
            key: "Enter",
            keyCode: 13,
            isComposing: false,
            ctrlKey: true,
            metaKey: false,
            repeat: false,
            shiftKey: false,
            altKey: false,
        };
        expect(submitShortcut(key)).toBeTrue();
        expect(submitShortcut({ ...key, ctrlKey: false, metaKey: true })).toBeTrue();
        for (const change of [
            { key: "a" },
            { ctrlKey: false },
            { isComposing: true },
            { keyCode: 229 },
            { repeat: true },
            { shiftKey: true },
            { altKey: true },
        ])
            expect(submitShortcut({ ...key, ...change })).toBeFalse();
    });
    test("ambiguous transport failures stay distinct from rejection", () => {
        expect(uncertainWrite({ kind: "upstream", code: "upstream_error", message: "" })).toBeTrue();
        expect(uncertainWrite({ kind: "internal", code: "internal_error", message: "" })).toBeTrue();
        expect(uncertainWrite({ kind: "upstream", code: "forbidden", message: "" })).toBeFalse();
    });
});

describe("comment pages", () => {
    test("a rapid return drops the old conversation before the GC timer but keeps pending drafts", () => {
        const client = new QueryClient();
        const other = { ...work, illustId: 43 };
        const draft = { text: "hello", status: "sending" };
        client.setQueryData(commentKey(work), pages);
        client.setQueryData(commentKey(work, 10), pages);
        client.setQueryData(commentKey(other), pages);
        client.setQueryData(draftKey(work), draft);
        discardInactiveComments(client, work);
        expect(client.getQueryData(commentKey(work))).toBeUndefined();
        expect(client.getQueryData(commentKey(work, 10))).toBeUndefined();
        expect(client.getQueryData(commentKey(other))).toEqual(pages);
        expect(client.getQueryData(draftKey(work))).toEqual(draft);
        client.clear();
    });
    test("keeps first appearance and its verification offset, drops history on closure", () => {
        const rows = commentRows(pages, 10);
        expect(rows.map(({ row }) => row.id)).toEqual([1, 2, 3]);
        expect(rows.map(({ position }) => position.offset)).toEqual([0, 0, 10]);
        expect(rows.every(({ position }) => position.root === 10)).toBeTrue();
        expect(commentRows({ ...pages, pages: [...pages.pages, { closed: true, comments: [] }] })).toEqual([]);
    });
    test("posting a reply reveals its thread without resetting the artwork pages", async () => {
        const client = new QueryClient();
        client.setQueryData(commentKey(work), pages);
        client.setQueryData(commentKey(work, 3), pages);
        await reconcileComments(client, work, 3);
        const conversation = client.getQueryData<CommentData>(commentKey(work));
        expect(conversation?.pageParams).toEqual([0, 10]);
        expect(
            commentRows(conversation)
                .filter(({ row }) => row.has_replies)
                .map(({ row }) => row.id),
        ).toEqual([3]);
        expect(client.getQueryData<CommentData>(commentKey(work, 3))?.pageParams).toEqual([0]);
        client.clear();
    });
    test("refreshes one thread once, retains confirmed deletion if the read fails", async () => {
        const client = new QueryClient();
        const calls: number[] = [];
        const options = commentOptions(work, 10);
        client.setQueryData(commentKey(work), pages);
        client.setQueryData(options.queryKey, pages);
        const observer = new InfiniteQueryObserver(client, {
            ...options,
            staleTime: Infinity,
            queryFn: async ({ pageParam }) => {
                calls.push(pageParam);
                throw new Error("offline");
            },
        });
        const off = observer.subscribe(() => {});
        try {
            await reconcileComments(client, work, 10, 1);
            expect(observer.getCurrentResult().isError).toBeTrue();
            expect(calls).toEqual([0]);
            expect(client.getQueryData(commentKey(work))).toEqual(pages);
            expect(commentRows(client.getQueryData<CommentData>(options.queryKey)).map(({ row }) => row.id)).toEqual([
                2,
            ]);
        } finally {
            off();
            client.clear();
        }
    });
});
