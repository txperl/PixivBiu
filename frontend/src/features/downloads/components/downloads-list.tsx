import { HugeiconsIcon } from "@hugeicons/react";
import { memo, type ReactNode, useState } from "react";
import PximgImage from "@/components/pximg-image";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DownloadApiError, DownloadJob, DownloadStatus, DownloadTask } from "@/features/downloads";
import { isTerminalStatus, useDownloadMutations } from "@/features/downloads";
import ActionIconButton from "@/features/downloads/components/action-icon-button";
import { useIllustViewer } from "@/features/illusts/illust-viewer";
import { useLocale, useMessages } from "@/i18n";
import { formatBytes, formatRelativeTime, hueFromId } from "@/lib/format";
import { ChevronDownIcon, ChevronRightIcon, CloseIcon, DeleteIcon, RefreshIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

// Per-page byte sizes aren't known until each page's download starts (Pixiv's
// metadata omits them), so a byte-ratio progress would only reflect the started
// subset and snap backward as new sizes land. Weight each page equally instead —
// the task count is known up front — with partial credit for the page in flight.
// Single-image works and ugoira have one task, so this reduces to byte progress.
function jobProgress(job: DownloadJob) {
    const tasks = job.tasks;
    let total = 0;
    let fraction = 0;
    for (const t of tasks) {
        if (t.size_bytes > 0) total += t.size_bytes;
        if (isTerminalStatus(t.status)) {
            fraction += 1;
        } else if (t.status === "running" && t.size_bytes > 0) {
            fraction += Math.min(1, t.downloaded_bytes / t.size_bytes);
        }
    }
    if (tasks.length === 0) return { total, pct: job.status === "completed" ? 100 : 0 };
    return { total, pct: Math.min(100, (fraction / tasks.length) * 100) };
}

function useStatusLabels(): Record<DownloadStatus, string> {
    const m = useMessages();
    return {
        queued: m.status_queued(),
        running: m.status_running(),
        completed: m.status_completed(),
        failed: m.status_failed(),
        cancelled: m.status_cancelled(),
    };
}

// A finished download is the list's resting state and gets no label; only the
// states that still need attention do.
const STATUS_BADGE: Partial<Record<DownloadStatus, "secondary" | "destructive" | "outline">> = {
    queued: "secondary",
    failed: "destructive",
    cancelled: "outline",
};

const PERCENT_CLASS = "w-9 shrink-0 text-right font-mono text-muted-foreground text-xs tabular-nums";

function TaskRow({ task }: { task: DownloadTask }) {
    const labels = useStatusLabels();
    const size = task.size_bytes > 0 ? task.size_bytes : task.downloaded_bytes;
    let state: ReactNode;
    if (task.status === "completed") state = formatBytes(size);
    else if (task.status === "running") {
        state = task.size_bytes > 0 ? `${Math.round((task.downloaded_bytes / task.size_bytes) * 100)}%` : "—";
    } else state = labels[task.status];

    return (
        <li className="text-xs">
            <div className="flex items-center gap-3">
                <Tooltip>
                    <TooltipTrigger
                        render={
                            <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
                                {task.file_path.split("/").pop() ?? task.file_path}
                            </span>
                        }
                    />
                    <TooltipContent>{task.file_path}</TooltipContent>
                </Tooltip>
                <span
                    className={cn(
                        "shrink-0 font-mono tabular-nums",
                        task.status === "failed" ? "text-destructive" : "text-muted-foreground",
                    )}
                >
                    {state}
                </span>
            </div>
            {task.error && <p className="wrap-break-word m-0 mt-0.5 text-destructive">{task.error}</p>}
        </li>
    );
}

type JobRowProps = {
    job: DownloadJob;
    compact: boolean;
    error?: DownloadApiError;
    submitError?: DownloadApiError;
    cancel: (jobId: string) => Promise<void>;
    submit: (illustId: number) => Promise<DownloadJob | null>;
    remove: (jobId: string) => Promise<void>;
};

function JobRowInner({ job, compact, error, submitError, cancel, submit, remove }: JobRowProps) {
    const m = useMessages();
    const { locale } = useLocale();
    const labels = useStatusLabels();
    const { openById } = useIllustViewer();
    const [expanded, setExpanded] = useState(false);
    const { total, pct } = jobProgress(job);
    const hue = hueFromId(job.illust_id);
    const terminal = isTerminalStatus(job.status);
    const running = job.status === "running";
    const title = job.title || m.downloads_untitled();
    const open = () => openById(job.illust_id);
    const badge = STATUS_BADGE[job.status];

    const typeLabel =
        job.illust_type === "manga"
            ? m.downloads_type_manga()
            : job.illust_type === "ugoira"
              ? m.downloads_type_ugoira()
              : m.downloads_type_illust();
    const failure = job.status === "failed" ? job.tasks.find((t) => t.error)?.error : undefined;
    const created = formatRelativeTime(job.created_at, locale);
    const facts = [
        typeLabel,
        job.tasks.length > 1 && m.downloads_task_count({ count: job.tasks.length }),
        terminal && total > 0 && formatBytes(total),
    ].filter(Boolean);

    // A retry is a fresh job, so the failed record it replaces goes away.
    const retry = async () => {
        if (await submit(job.illust_id)) await remove(job.id);
    };

    const thumb = compact ? "size-10" : "size-12";

    return (
        // The whole row toggles its files; the chevron is the same action for
        // the keyboard. Clicks on a control, in the file list, or in a popover
        // (portalled, but it still bubbles here) are not the row's.
        // biome-ignore lint/a11y/useKeyWithClickEvents: the chevron button is the keyboard path
        <li
            onClick={(e) => {
                const target = e.target as Element;
                if (!e.currentTarget.contains(target) || target.closest("button, a, [data-row-files]")) return;
                setExpanded((v) => !v);
            }}
            className={cn(
                "group flex cursor-pointer px-sheet transition-colors hover:bg-muted/30",
                // The page gives each record room; the home panel stays tight.
                compact ? "gap-3 py-3" : "gap-4 py-4",
                error && "ring-1 ring-destructive/40 ring-inset",
            )}
        >
            <button
                type="button"
                tabIndex={-1}
                aria-hidden
                onClick={open}
                className="shrink-0 cursor-pointer self-start"
            >
                <PximgImage
                    src={job.preview_url}
                    alt=""
                    fallback={
                        <div
                            className={cn("rounded-lg", thumb)}
                            style={{ background: `light-dark(oklch(0.86 0.06 ${hue}), oklch(0.4 0.06 ${hue}))` }}
                        />
                    }
                    className={cn("rounded-lg", thumb)}
                />
            </button>

            <div className="min-w-0 flex-1">
                <div className={cn("flex items-center gap-3", compact ? "min-h-10" : "min-h-12")}>
                    <div className="min-w-0 flex-1">
                        <button
                            type="button"
                            onClick={open}
                            className="block max-w-full cursor-pointer truncate text-left font-medium text-foreground text-sm underline-offset-4 hover:underline"
                        >
                            {title}
                        </button>
                        {running ? (
                            <Progress value={pct} aria-label={title} className="mt-2" />
                        ) : failure ? (
                            <p className={cn("m-0 truncate text-destructive text-xs", !compact && "mt-1")}>{failure}</p>
                        ) : (
                            <p className={cn("m-0 truncate text-muted-foreground text-xs", !compact && "mt-1")}>
                                {facts.join(" · ")}
                                {created && (
                                    <>
                                        {" · "}
                                        <time
                                            dateTime={job.created_at}
                                            title={new Date(job.created_at).toLocaleString(locale)}
                                        >
                                            {created}
                                        </time>
                                    </>
                                )}
                            </p>
                        )}
                    </div>

                    {running && <span className={PERCENT_CLASS}>{Math.round(pct)}%</span>}
                    {badge && <Badge variant={badge}>{labels[job.status]}</Badge>}

                    {/* Row actions stay out of the way until the row is pointed
                        at, focused, or mid-confirmation; touch has no hover,
                        so there they are always shown. */}
                    <div className="flex shrink-0 items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 has-data-popup-open:opacity-100 [@media(hover:none)]:opacity-100">
                        {!compact && !terminal && (
                            <ActionIconButton
                                icon={CloseIcon}
                                title={m.downloads_action_cancel()}
                                onAction={() => cancel(job.id)}
                                confirm={{
                                    body: m.downloads_action_cancel_confirm(),
                                    confirmLabel: m.common_confirm(),
                                    danger: true,
                                }}
                                error={error}
                            />
                        )}
                        {!compact && job.status === "completed" && (
                            <ActionIconButton
                                icon={RefreshIcon}
                                title={m.downloads_action_redownload()}
                                onAction={async () => {
                                    await submit(job.illust_id);
                                }}
                                confirm={{
                                    body: m.downloads_action_redownload_confirm(),
                                    confirmLabel: m.downloads_action_redownload(),
                                }}
                                error={submitError}
                            />
                        )}
                        {!compact && (job.status === "failed" || job.status === "cancelled") && (
                            <ActionIconButton
                                icon={RefreshIcon}
                                title={m.downloads_action_retry()}
                                onAction={retry}
                                error={submitError}
                            />
                        )}
                        {!compact && terminal && (
                            <ActionIconButton
                                icon={DeleteIcon}
                                title={m.downloads_action_remove()}
                                onAction={() => remove(job.id)}
                                error={error}
                            />
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={() => setExpanded((v) => !v)}
                        aria-label={expanded ? m.downloads_collapse_tasks() : m.downloads_expand_tasks()}
                        aria-expanded={expanded}
                        className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted/60"
                    >
                        <HugeiconsIcon
                            icon={expanded ? ChevronDownIcon : ChevronRightIcon}
                            size={16}
                            strokeWidth={1.5}
                        />
                    </button>
                </div>

                {expanded && (
                    <ul
                        data-row-files=""
                        className="m-0 mt-2 cursor-default list-none space-y-1.5 border-muted/40 border-t p-0 pt-2.5"
                    >
                        {job.tasks.map((t) => (
                            <TaskRow key={t.id} task={t} />
                        ))}
                    </ul>
                )}
            </div>
        </li>
    );
}

const JobRow = memo(JobRowInner);

const LIST_CLASS = "m-0 list-none divide-y divide-muted/40 p-0";

type DownloadsListProps = {
    jobs: DownloadJob[];
    // Read-only rows, for the home page panel.
    compact?: boolean;
};

function DownloadsList({ jobs, compact = false }: DownloadsListProps) {
    const { cancel, remove, submit, lastError } = useDownloadMutations();
    return (
        <ul className={LIST_CLASS}>
            {jobs.map((job) => (
                <JobRow
                    key={job.id}
                    job={job}
                    compact={compact}
                    error={lastError[job.id]}
                    submitError={lastError[`submit:${job.illust_id}`]}
                    cancel={cancel}
                    submit={submit}
                    remove={remove}
                />
            ))}
        </ul>
    );
}

const SKELETON_ROWS = ["a", "b", "c", "d", "e", "f"];

// Stands in for the list's first load, row for row.
export function DownloadsListSkeleton() {
    return (
        <ul className={LIST_CLASS} aria-hidden>
            {SKELETON_ROWS.map((key) => (
                <li key={key} className="flex items-center gap-4 px-sheet py-4">
                    <Skeleton className="size-12 rounded-lg" />
                    <div className="flex-1 space-y-2">
                        <Skeleton className="h-3.5 w-2/5" />
                        <Skeleton className="h-3 w-1/4" />
                    </div>
                </li>
            ))}
        </ul>
    );
}

export default DownloadsList;
