import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAuth } from "@/features/auth";
import type { Illust } from "@/features/illusts/api";
import { usePatchCachedIllust } from "@/features/illusts/use-patch-cached-illust";
import { useMessages } from "@/i18n";
import { type CommentData, commentKey, commentOptions, reconcileComments } from "./api";
import CommentComposer from "./comment-composer";
import CommentList from "./comment-list";
import { useCommentArrivals } from "./comment-motion";
import { useCommentDeletion } from "./use-comment-deletion";
import { useCommentEditor } from "./use-comment-editor";

type Props = {
    illust: Illust;
    onBack: () => void;
    escapeRef: RefObject<(() => void) | null>;
};

export default function CommentPane({ illust, onBack, escapeRef }: Props) {
    const m = useMessages();
    const { status, session } = useAuth();
    const { generation, signal } = session.current;
    const account = status?.user_id ?? 0;
    const work = { generation, illustId: illust.id };
    const context = {
        work,
        account,
        signal,
        active: () => !signal.aborted && session.current.generation === generation,
    };
    const client = useQueryClient();
    const patch = usePatchCachedIllust();
    const query = useInfiniteQuery(commentOptions(work));
    const closed = !!query.data?.pages.some((p) => p.closed);
    const canDraft = account > 0 && !closed && !query.data?.pages.some((p) => p.can_comment === false);
    const canComment = canDraft && !!query.data;
    const count = query.data?.pages[0]?.total_comments;
    const discardHistory = closed && (query.data?.pages.length ?? 0) > 1;
    const [expanded, setExpanded] = useState(new Set<number>());
    const listRef = useRef<HTMLDivElement>(null);
    const arrivals = useCommentArrivals();
    useCommentViewport(listRef);
    const markClosed = useCallback(() => {
        client.setQueryData<CommentData>(commentKey({ generation, illustId: illust.id }), {
            pages: [{ comments: [], closed: true }],
            pageParams: [0],
        });
    }, [client, generation, illust.id]);
    useEffect(() => {
        if (discardHistory) markClosed();
    }, [discardHistory, markClosed]);
    useEffect(() => {
        if (closed || count != null) patch(illust.id, { total_comments: closed ? undefined : count });
    }, [patch, illust.id, count, closed]);
    function setThreadExpanded(id: number, show: boolean) {
        setExpanded((old) => {
            if (old.has(id) === show) return old;
            const next = new Set(old);
            if (show) next.add(id);
            else next.delete(id);
            return next;
        });
    }

    const editor = useCommentEditor(context, {
        canSend: canComment,
        openThread: (id) => setThreadExpanded(id, true),
        onPosted: (receipt, root) => {
            arrivals.add(receipt);
            if (root) setThreadExpanded(root, true);
            else listRef.current?.scrollTo({ top: 0 });
            void reconcileComments(client, work, root);
        },
    });
    const deletion = useCommentDeletion(context, ({ row, position }) => {
        editor.clearDeleted(row.id);
        void reconcileComments(client, work, position.root, row.id);
    });
    useImperativeHandle(escapeRef, () => () => {
        if (deletion.selection) deletion.confirm();
        else if (editor.reply && !editor.locked && canComment) editor.target();
        else onBack();
    });

    return (
        <>
            <div className="fade-in-0 slide-in-from-right-2 col-start-1 row-start-1 flex min-h-0 animate-in flex-col duration-200 ease-standard motion-reduce:animate-none">
                <header className="flex h-[66px] shrink-0 items-center gap-1.5 pr-20 pl-(--pane-inset)">
                    <h2 className="font-heading font-semibold text-[19px]">{m.illust_stat_comments()}</h2>
                    {!closed && (illust.total_comments ?? count) != null && (
                        <span className="mt-0.5 text-outline text-sm tabular-nums">
                            {illust.total_comments ?? count}
                        </span>
                    )}
                </header>
                <ScrollArea
                    className="min-h-0 flex-1"
                    viewportProps={{ ref: listRef, className: "overscroll-contain" }}
                    fade
                >
                    <div className="px-(--pane-inset) pt-1.5 pb-5">
                        {closed ? (
                            <div className="py-10 text-center text-outline text-sm">{m.comment_closed()}</div>
                        ) : (
                            <CommentList
                                query={query}
                                actions={{
                                    work,
                                    artist: illust.user.id,
                                    account,
                                    canReply: canComment,
                                    locked: editor.locked,
                                    takeArrival: arrivals.take,
                                    onReply: (target) => {
                                        deletion.confirm();
                                        editor.target(target);
                                    },
                                    expanded,
                                    toggleThread: (id) => {
                                        deletion.confirm();
                                        setThreadExpanded(id, !expanded.has(id));
                                    },
                                    deletion,
                                    onClosed: markClosed,
                                }}
                            />
                        )}
                    </div>
                </ScrollArea>
            </div>
            {canDraft && (
                <div className="fade-in-0 slide-in-from-right-3 col-start-1 row-start-2 mx-(--pane-inset) min-w-0 animate-in self-end duration-200 ease-standard motion-reduce:animate-none">
                    <span role="status" className="sr-only">
                        {editor.sent ? m.comment_sent() : ""}
                    </span>
                    <CommentComposer key={editor.reply?.id ?? 0} editor={editor} />
                </div>
            )}
        </>
    );
}

function useCommentViewport(listRef: RefObject<HTMLDivElement | null>) {
    useLayoutEffect(() => {
        const dialog = listRef.current?.closest<HTMLElement>('[role="dialog"]');
        const viewport = window.visualViewport;
        if (!dialog || !viewport) return;
        // Mobile browsers can pan the visual viewport without resizing the
        // layout viewport. Keep the composer above the software keyboard.
        const reset = () => {
            dialog.style.removeProperty("max-height");
            dialog.style.removeProperty("top");
        };
        const resize = () => {
            if (viewport.scale !== 1 || window.innerHeight - viewport.height < 100 || window.innerWidth >= 768) {
                reset();
                return;
            }
            dialog.style.maxHeight = `${viewport.height - 16}px`;
            dialog.style.top = `${viewport.offsetTop + viewport.height / 2}px`;
        };
        resize();
        viewport.addEventListener("resize", resize);
        viewport.addEventListener("scroll", resize);
        return () => {
            viewport.removeEventListener("resize", resize);
            viewport.removeEventListener("scroll", resize);
            reset();
        };
    }, [listRef]);
}
