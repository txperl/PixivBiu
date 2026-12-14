import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import Avatar from "@/components/avatar";
import PixivIcon from "@/components/pixiv-icon";
import PximgImage from "@/components/pximg-image";
import { DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Illust } from "@/features/illusts/api";
import {
    MyBookmarkButton,
    MyBookmarkTags,
    useViewerBookmark,
    type ViewerBookmark,
} from "@/features/illusts/components/my-bookmark";
import FollowButton from "@/features/users/components/follow-button";
import UserLink from "@/features/users/components/user-link";
import { useLocale, useMessages } from "@/i18n";
import { formatCount, formatDate, hueFromId } from "@/lib/format";
import { AiIcon, CheckIcon, CommentIcon, CopyIcon, HeartIcon, ViewsIcon } from "@/lib/icons";
import { useCopyToClipboard } from "@/lib/use-copy-to-clipboard";
import { cn } from "@/lib/utils";
import IllustDownloadButton from "./illust-download-button";
import { SafeCaption } from "./safe-caption";

type Messages = ReturnType<typeof useMessages>;

function Badge({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[10px] uppercase tracking-wide",
                className,
            )}
        >
            {children}
        </span>
    );
}

function Badges({ illust }: { illust: Illust }) {
    const m = useMessages();
    const isAi = illust.illust_ai_type === 2;
    const r18 = illust.x_restrict === 1 ? "r18" : illust.x_restrict >= 2 ? "r18g" : null;
    const isUgoira = illust.type === "ugoira";
    if (!isAi && !r18 && !isUgoira) return null;
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {isUgoira && (
                <Tooltip>
                    <TooltipTrigger
                        render={
                            <Badge className="cursor-default bg-tertiary/10 text-tertiary">
                                {m.illust_type_ugoira()}
                            </Badge>
                        }
                    />
                    <TooltipContent>{m.illust_ugoira_static_notice()}</TooltipContent>
                </Tooltip>
            )}
            {isAi && (
                <Badge className="bg-violet-500/15 text-violet-600 dark:text-violet-400">
                    <HugeiconsIcon icon={AiIcon} size={11} strokeWidth={2} />
                    {m.illust_badge_ai()}
                </Badge>
            )}
            {r18 && (
                <Badge className="bg-destructive/12 text-destructive">
                    {r18 === "r18g" ? m.illust_badge_r18g() : m.illust_badge_r18()}
                </Badge>
            )}
        </div>
    );
}

// The figures, number over name, in equal columns (two when Pixiv omits the
// comment count).
function StatsGrid({ illust }: { illust: Illust }) {
    const m = useMessages();
    const items = [
        { icon: ViewsIcon, value: illust.total_view, label: m.illust_stat_views() },
        { icon: HeartIcon, value: illust.total_bookmarks, label: m.illust_stat_bookmarks() },
        ...(illust.total_comments != null
            ? [{ icon: CommentIcon, value: illust.total_comments, label: m.illust_stat_comments() }]
            : []),
    ];
    return (
        <div className="grid auto-cols-fr grid-flow-col">
            {items.map((item) => (
                <div key={item.label} className="flex flex-col gap-1">
                    <span className="font-semibold text-[15px] text-foreground tabular-nums leading-tight">
                        {formatCount(item.value)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-outline">
                        <HugeiconsIcon icon={item.icon} size={13} strokeWidth={1.8} />
                        {item.label}
                    </span>
                </div>
            ))}
        </div>
    );
}

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <>
            <dt className="text-outline">{label}</dt>
            <dd className="min-w-0 text-foreground/85 tabular-nums">{children}</dd>
        </>
    );
}

function CopyableId({ id }: { id: number }) {
    const m = useMessages();
    const { copied, copy } = useCopyToClipboard();
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <button
                        type="button"
                        onClick={() => copy(String(id))}
                        className="group/copy inline-flex cursor-pointer items-center gap-1.5 rounded transition-colors hover:text-primary"
                    >
                        {id}
                        <HugeiconsIcon
                            icon={copied ? CheckIcon : CopyIcon}
                            size={12}
                            strokeWidth={1.8}
                            className="text-outline transition-colors group-hover/copy:text-primary"
                        />
                    </button>
                }
            />
            <TooltipContent>{copied ? m.common_copied() : m.common_copy()}</TooltipContent>
        </Tooltip>
    );
}

function typeLabel(m: Messages, type: string): string {
    if (type === "manga") return m.illust_type_manga();
    if (type === "ugoira") return m.illust_type_ugoira();
    return m.illust_type_illust();
}

function IllustInfo({ illust, viewer }: { illust: Illust; viewer: ViewerBookmark }) {
    const m = useMessages();
    const { locale } = useLocale();
    const navigate = useNavigate();
    const { user } = illust;
    // Navigating to a tag search or author profile changes the route, which drops
    // the ?illust= param and closes the viewer automatically (no explicit close needed).
    const openTag = (name: string) => navigate(`/search/${encodeURIComponent(name)}`);

    const header = (
        <div className="flex flex-col gap-4">
            {/* pr clears the floating fullscreen/close buttons */}
            <div className="flex flex-col gap-2.5 pr-20">
                <Badges illust={illust} />
                <DialogTitle className="font-heading font-semibold text-[19px] text-foreground leading-snug">
                    {illust.title}
                </DialogTitle>
            </div>
            <div className="flex items-center gap-3">
                <UserLink userId={user.id} className="group/author flex min-w-0 flex-1 items-center gap-3">
                    <PximgImage
                        src={user.profile_image_urls.medium}
                        alt={user.name}
                        fallback={<Avatar hue={hueFromId(user.id)} initial={user.name[0] ?? "?"} size={36} />}
                        className="size-9 shrink-0 rounded-full ring-1 ring-hairline"
                    />
                    <div className="flex min-w-0 flex-col gap-px">
                        <div className="truncate font-medium text-[13.5px] text-foreground transition-colors group-hover/author:text-primary">
                            {user.name}
                        </div>
                        <div className="truncate text-[11.5px] text-outline">@{user.account}</div>
                    </div>
                </UserLink>
                <FollowButton key={user.id} userId={user.id} initialIsFollowed={user.is_followed} />
            </div>
        </div>
    );
    const caption = illust.caption ? (
        <SafeCaption
            html={illust.caption}
            className="text-[13px] text-foreground/80 leading-[1.75] [overflow-wrap:anywhere]"
        />
    ) : null;
    const tags =
        illust.tags.length > 0 || viewer.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
                <MyBookmarkTags viewer={viewer} />
                {illust.tags.map((tag) => (
                    <button
                        key={tag.name}
                        type="button"
                        onClick={() => openTag(tag.name)}
                        className="inline-flex h-7 max-w-full cursor-pointer items-center gap-1 rounded-full bg-muted px-2.5 text-foreground/80 text-xs outline-none transition-colors duration-150 ease-standard hover:bg-secondary hover:text-secondary-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                        <span className="text-outline">#</span>
                        <span className="truncate">{tag.name}</span>
                        {tag.translated_name && <span className="truncate text-outline">{tag.translated_name}</span>}
                    </button>
                ))}
            </div>
        ) : null;
    const facts = (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[12.5px]">
            <MetaRow label={m.illust_meta_size()}>
                {illust.width} × {illust.height}
            </MetaRow>
            <MetaRow label={m.illust_meta_created()}>{formatDate(illust.create_date, locale)}</MetaRow>
            {illust.page_count > 1 && <MetaRow label={m.illust_meta_pages()}>{illust.page_count}</MetaRow>}
            <MetaRow label={m.illust_meta_type()}>{typeLabel(m, illust.type)}</MetaRow>
            {/* Pixiv sends `{}` (id 0, empty title), not null, for works with no
                series — gate on the title we'd actually render, not object presence. */}
            {illust.series?.title && <MetaRow label={m.illust_meta_series()}>{illust.series.title}</MetaRow>}
            {illust.tools.length > 0 && <MetaRow label={m.illust_meta_tools()}>{illust.tools.join(", ")}</MetaRow>}
            <MetaRow label={m.illust_meta_id()}>
                <CopyableId id={illust.id} />
            </MetaRow>
        </dl>
    );

    // One 20px rhythm, in reading order: who made it, what they say, how it is
    // tagged; then every number gathered on one panel at the end.
    return (
        // The pane's inset (--pane-inset, set by the viewer) on every side, 2px more
        // at the bottom so the last block doesn't sit on the footer's rule.
        <div className="flex flex-col gap-5 px-(--pane-inset) pt-(--pane-inset) pb-[calc(var(--pane-inset)+2px)]">
            {header}
            {caption}
            {tags}
            {/* 16px on every side as seen: top and bottom give back the half-leading
                (2px each), measured on the rendered pixels. */}
            <div className="flex flex-col gap-4 rounded-xl bg-card px-4 py-3.5">
                <StatsGrid illust={illust} />
                <div className="h-px bg-hairline" />
                {facts}
            </div>
        </div>
    );
}

// The pane: the work's details scroll; what you can do with it stays pinned
// below (the source on the left, bookmark and download on the right). Keyed per work by the
// dialog, so local state (editor, download "sent", errors) starts fresh.
function IllustInfoPane({ illust }: { illust: Illust }) {
    const m = useMessages();
    const viewer = useViewerBookmark(illust);
    return (
        <>
            <ScrollArea className="min-h-0 flex-1" fade>
                <IllustInfo illust={illust} viewer={viewer} />
            </ScrollArea>
            {/* The source, quietly on the left; the two actions together on the right. */}
            <div className="flex h-16 shrink-0 items-center gap-2 border-hairline border-t px-(--pane-inset)">
                <a
                    href={`https://www.pixiv.net/artworks/${illust.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={m.illust_open_on_pixiv()}
                    // The mark sits on the inset; its 28px hover circle hangs outside it.
                    className="mr-auto -ml-[calc((28px-13px)/2)] flex size-7 shrink-0 items-center justify-center rounded-full text-outline/70 outline-none transition-colors duration-150 ease-standard hover:bg-foreground/5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                    <PixivIcon size={13} />
                </a>
                <MyBookmarkButton illust={illust} viewer={viewer} />
                <IllustDownloadButton illustId={illust.id} />
            </div>
        </>
    );
}

export default IllustInfoPane;
