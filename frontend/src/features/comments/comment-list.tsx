import { HugeiconsIcon } from "@hugeicons/react";
import { type UseInfiniteQueryResult, useInfiniteQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useState } from "react";
import Avatar from "@/components/avatar";
import PximgImage from "@/components/pximg-image";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import UserLink from "@/features/users/components/user-link";
import { useLocale, useMessages } from "@/i18n";
import { type ApiError, useApiErrorMessage } from "@/lib/api";
import { formatDate, formatRelativeTime, hueFromId } from "@/lib/format";
import { AuthorIcon, ChevronDownIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { type Comment, type CommentData, type Conversation, commentOptions, emojiImage } from "./api";
import { useCommentExits, useCommentMotion, type VisibleComment } from "./comment-motion";
import { Stamp } from "./comment-picker";
import { commentRows, type ReplyTarget } from "./conversation";
import { commentParts } from "./emojis";
import type { CommentDeletion, DeleteConfirmation } from "./use-comment-deletion";

type CommentActions = {
    work: Conversation;
    artist: number;
    account: number;
    canReply: boolean;
    locked: boolean;
    takeArrival: (id: number) => boolean;
    onReply: (target: ReplyTarget) => void;
    expanded: Set<number>;
    toggleThread: (id: number) => void;
    deletion: CommentDeletion;
    onClosed: () => void;
};

function Byline({ row, artist, root, own }: { row: Comment; artist: number; root?: number; own: boolean }) {
    const { locale } = useLocale();
    const m = useMessages();
    const { user } = row;
    const size = root ? 25 : 34;
    const name = user?.name || m.comment_unknown();
    const image = user?.profile_image_urls.medium;
    const to = root && row.parent_comment?.id !== root ? row.parent_comment?.user?.name : null;
    const byline = (
        <>
            <PximgImage
                src={image?.startsWith("https://i.pximg.net/") ? image : null}
                alt=""
                className={cn("shrink-0 rounded-full ring-1 ring-hairline", root ? "size-[25px]" : "size-[34px]")}
                fallback={<Avatar hue={hueFromId(user?.id ?? 0)} initial={Array.from(name)[0]} size={size} />}
            />
            <span className="flex min-w-0 items-center gap-1.5 leading-5">
                <b className={cn("truncate font-semibold", own && "text-primary")}>{name}</b>
                {own && (
                    <span className="shrink-0 rounded-md bg-primary/10 px-1.5 font-medium text-[10.5px] text-primary leading-4">
                        {m.comment_you()}
                    </span>
                )}
                {user?.id === artist && (
                    <span role="img" aria-label={m.comment_artist()} className="shrink-0 text-primary">
                        <HugeiconsIcon icon={AuthorIcon} size={13} />
                    </span>
                )}
                {to && <span className="truncate text-outline">→ {to}</span>}
            </span>
        </>
    );
    const classes = cn("flex min-w-0 items-start", root ? "gap-[9px] text-[13px]" : "gap-[11px] text-[13.5px]");
    return (
        <div className="flex items-start gap-1.5">
            {user && user.id > 0 ? (
                <UserLink
                    userId={user.id}
                    className={cn(
                        classes,
                        "rounded-lg outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring",
                    )}
                >
                    {byline}
                </UserLink>
            ) : (
                <div className={classes}>{byline}</div>
            )}
            <time
                dateTime={row.date}
                title={formatDate(row.date, locale)}
                className="ml-auto shrink-0 text-[11.5px] text-outline leading-5"
            >
                {formatRelativeTime(row.date, locale)}
            </time>
        </div>
    );
}

function DeleteAction({
    id,
    deletion,
    confirmation,
    remove,
}: {
    id: number;
    deletion: CommentDeletion;
    confirmation?: DeleteConfirmation;
    remove: () => void;
}) {
    const { pending, confirm } = deletion;
    const m = useMessages();
    const message = useApiErrorMessage();
    return (
        <>
            {/* Keep Cancel under the pointer. A double click must never confirm a deletion. */}
            <Button
                variant="ghost"
                size="sm"
                className={cn(
                    "pointer-coarse:h-9 px-2 text-xs",
                    confirmation
                        ? "text-muted-foreground"
                        : "text-outline hover:bg-destructive/10 hover:text-destructive disabled:opacity-100",
                )}
                disabled={pending}
                onClick={() => confirm(confirmation ? undefined : id)}
            >
                {confirmation ? m.common_cancel() : m.comment_delete()}
            </Button>
            {confirmation && (
                <Button
                    variant="destructive"
                    size="sm"
                    className="fade-in-0 pointer-coarse:h-9 animate-in rounded-full px-2.5 text-xs duration-150 ease-standard motion-reduce:animate-none"
                    disabled={pending}
                    onClick={remove}
                >
                    {m.comment_confirm_delete()}
                </Button>
            )}
            {confirmation?.error && (
                <span role="alert" className="w-full pl-2 text-destructive text-xs">
                    {message(confirmation.error)}
                </span>
            )}
        </>
    );
}

function InlineEmoji({ id, code }: { id: number; code: string }) {
    const [failed, setFailed] = useState(false);
    if (failed) return code;
    return (
        <PximgImage
            src={emojiImage(id)}
            alt={code}
            fit="contain"
            className="mx-px inline-block size-[1.5em] align-middle"
            reveal="instant"
            onError={() => setFailed(true)}
            fallback={null}
        />
    );
}

function CommentRow({
    entry,
    actions,
    remove,
    onExit,
}: {
    entry: VisibleComment;
    actions: CommentActions;
    remove: () => void;
    onExit?: (id: number) => void;
}) {
    const { row, position } = entry;
    const m = useMessages();
    const thread = useId();
    const { root } = position;
    const expanded = actions.expanded.has(row.id);
    const canExpand = !root && (row.has_replies || expanded);
    const own = actions.account > 0 && actions.account === row.user?.id;
    const { selection } = actions.deletion;
    const confirmation = entry.exit ?? (selection?.id === row.id ? selection : undefined);
    const ref = useCommentMotion(row.id, actions.takeArrival, onExit);
    return (
        <article ref={ref} inert={!!onExit}>
            <Byline row={row} artist={actions.artist} root={root} own={own} />
            <div className={cn(root ? "-mt-[2px] ml-[34px]" : "-mt-[11px] ml-[45px]")}>
                {row.comment && (
                    <div
                        dir="auto"
                        className={cn(
                            "whitespace-pre-wrap leading-[1.6] [overflow-wrap:anywhere]",
                            root ? "text-[13px]" : "text-[13.5px]",
                        )}
                    >
                        {commentParts(row.comment).map((part) =>
                            typeof part === "string" ? (
                                part
                            ) : (
                                <InlineEmoji key={part.offset} id={part.id} code={part.code} />
                            ),
                        )}
                    </div>
                )}
                {row.stamp && <Stamp id={row.stamp.stamp_id} className="-ml-1" />}
                <div className="mt-0.5 -mb-1 -ml-2 flex flex-wrap items-center gap-1">
                    {actions.canReply && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="pointer-coarse:h-9 px-2 text-muted-foreground text-xs hover:text-primary disabled:opacity-100"
                            disabled={actions.locked}
                            onClick={() =>
                                actions.onReply({
                                    id: row.id,
                                    name: row.user?.name || m.comment_unknown(),
                                    root: root ?? row.id,
                                })
                            }
                        >
                            {m.comment_reply()}
                        </Button>
                    )}
                    {own && (
                        <DeleteAction
                            id={row.id}
                            deletion={actions.deletion}
                            confirmation={confirmation}
                            remove={remove}
                        />
                    )}
                    {canExpand && !confirmation && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="pointer-coarse:h-9 px-2 text-primary text-xs"
                            aria-expanded={expanded}
                            aria-controls={expanded ? thread : undefined}
                            onClick={() => actions.toggleThread(row.id)}
                        >
                            {expanded ? m.comment_hide() : m.comment_show()}
                            <HugeiconsIcon icon={ChevronDownIcon} className={cn("size-3", expanded && "rotate-180")} />
                        </Button>
                    )}
                </div>
                {canExpand && expanded && (
                    <div id={thread} className="mt-3.5">
                        <Replies root={row.id} actions={actions} />
                    </div>
                )}
            </div>
        </article>
    );
}

function Replies({ root, actions }: { root: number; actions: CommentActions }) {
    const query = useInfiniteQuery(commentOptions(actions.work, root));
    const closed = query.data?.pages.some((page) => page.closed);
    useEffect(() => {
        if (closed) actions.onClosed();
    }, [closed, actions.onClosed]);
    return <CommentList query={query} root={root} actions={actions} />;
}

function CommentSkeleton({ reply, more = false }: { reply: boolean; more?: boolean }) {
    const m = useMessages();
    const widths = reply || more ? ["w-2/3"] : ["w-5/6", "w-1/2", "w-2/3"];
    return (
        <div role="status" aria-label={m.common_loading()} className="flex flex-col gap-6">
            {widths.map((width) => (
                <div
                    key={width}
                    aria-hidden="true"
                    className={cn("flex items-start", reply ? "gap-[9px]" : "gap-[11px]")}
                >
                    <Skeleton
                        className={cn("rounded-full motion-reduce:animate-none", reply ? "size-[25px]" : "size-[34px]")}
                    />
                    <div className="flex flex-1 flex-col gap-3 pt-1 pb-3">
                        <Skeleton className="h-3 w-1/3 rounded-full motion-reduce:animate-none" />
                        <Skeleton className={cn("h-3 rounded-full motion-reduce:animate-none", width)} />
                    </div>
                </div>
            ))}
        </div>
    );
}

export default function CommentList({
    query,
    root,
    actions,
}: {
    query: UseInfiniteQueryResult<CommentData, ApiError>;
    root?: number;
    actions: CommentActions;
}) {
    const m = useMessages();
    const message = useApiErrorMessage();
    const { visible, retain, finish } = useCommentExits(commentRows(query.data, root));
    async function remove(entry: VisibleComment, index: number) {
        const confirmation = await actions.deletion.remove(entry);
        if (confirmation) retain(entry, index, confirmation);
    }
    if (query.isPending) return <CommentSkeleton reply={!!root} />;
    let end: ReactNode = null;
    if (query.isFetchingNextPage) end = <CommentSkeleton reply={!!root} more />;
    else if (query.isError)
        end = (
            <div className="flex flex-wrap items-center justify-center gap-2" role="alert">
                {message(query.error) || m.common_load_failed()}
                <Button
                    variant="ghost"
                    size="sm"
                    className="text-primary"
                    disabled={query.isFetching}
                    onClick={() => (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}
                >
                    {m.common_retry()}
                </Button>
            </div>
        );
    else if (query.hasNextPage)
        end = (
            <Button
                variant="ghost"
                size="sm"
                className="rounded-full text-primary"
                disabled={query.isFetching}
                onClick={() => query.fetchNextPage()}
            >
                {m.common_load_more()}
            </Button>
        );
    else if (!visible.length) end = m.comment_empty();
    return (
        <div
            className={cn(
                "fade-in-0 flex min-w-0 animate-in flex-col duration-150 ease-standard motion-reduce:animate-none",
                root ? "gap-4 [--empty-height:1.25rem]" : "gap-5 [--empty-height:6.25rem]",
            )}
        >
            {visible.map((entry, index) => (
                <CommentRow
                    key={entry.row.id}
                    entry={entry}
                    actions={actions}
                    remove={() => remove(entry, index)}
                    onExit={entry.exit ? finish : undefined}
                />
            ))}
            {end && (
                <div
                    className={cn(
                        "text-center text-[13px] text-outline",
                        !visible.length && "grid min-h-(--empty-height) place-items-center",
                    )}
                >
                    {end}
                </div>
            )}
        </div>
    );
}
