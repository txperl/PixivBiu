import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import ActionIconButton from "@/components/action-icon-button";
import PximgImage from "@/components/pximg-image";
import { Sheet } from "@/components/sheet";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { useIllustViewer } from "@/features/illusts/illust-viewer";
import { useLocale, useMessages } from "@/i18n";
import { type ApiError, useApiErrorMessage } from "@/lib/api";
import { DeleteIcon, RunNowIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { deleteSchedule, runSchedule, type Schedule, type UpdateScheduleRequest, updateSchedule } from "../api";
import { compareSources, groupOf, SOURCE_GROUPS, type SourceGroup } from "../schedule-source";
import { runErrorText, sourceName, untilText } from "../schedule-text";
import { usePatchSchedules } from "../use-schedules";
import FrequencyMenu from "./frequency-menu";
import Presence from "./presence";
import SourceMark from "./source-mark";

const THUMB_LIMIT = 5;

// The second line: how far a run is, or when the next one is.
function Status({ schedule, error, now }: { schedule: Schedule; error: ApiError | null; now: number }) {
    const m = useMessages();
    const { locale } = useLocale();
    const errorMessage = useApiErrorMessage();
    const { state, progress, enabled, last_run, next_run_at } = schedule;

    if (progress?.listed && !error) {
        return (
            <Progress
                value={(progress.done / Math.max(1, progress.total)) * 100}
                aria-label={sourceName(m, schedule.source)}
                className={cn("mt-2.5 mb-1 transition-opacity", !enabled && "opacity-50")}
            />
        );
    }
    let text: ReactNode;
    if (error) text = <span className="text-destructive">{errorMessage(error)}</span>;
    else if (state === "running") {
        text = (
            <span className="font-medium text-primary">
                {progress
                    ? m.schedules_listing({ count: progress.total.toLocaleString(locale) })
                    : m.schedules_running()}
            </span>
        );
    } else if (state === "queued") text = m.schedules_queued();
    else if (!enabled || !next_run_at) text = m.schedules_paused();
    else {
        text = (
            <>
                {last_run?.error && <span className="text-destructive">{runErrorText(m, last_run.error)} · </span>}
                <time dateTime={next_run_at} title={new Date(next_run_at).toLocaleString(locale)}>
                    {untilText(m, next_run_at, now)}
                </time>
            </>
        );
    }
    return <p className="m-0 mt-1 truncate text-muted-foreground text-xs tabular-nums">{text}</p>;
}

function ScheduleRow({ schedule, now }: { schedule: Schedule; now: number }) {
    const m = useMessages();
    const { locale } = useLocale();
    const { openById } = useIllustViewer();
    const patchList = usePatchSchedules();

    const update = useMutation<Schedule, ApiError, UpdateScheduleRequest>({
        mutationFn: (body) => updateSchedule(schedule.id, body),
        onSuccess: (next) => patchList((list) => list.map((s) => (s.id === next.id ? next : s))),
    });
    const run = useMutation<void, ApiError>({ mutationFn: () => runSchedule(schedule.id) });
    const remove = useMutation<void, ApiError>({
        mutationFn: () => deleteSchedule(schedule.id),
        onSuccess: () => patchList((list) => list.filter((s) => s.id !== schedule.id)),
    });

    // The row shows a choice at once, and falls back if it is refused.
    // Pausing also ends the run.
    const shown: Schedule = update.isPending
        ? { ...schedule, ...update.variables, state: update.variables.enabled === false ? "idle" : schedule.state }
        : schedule;
    const name = sourceName(m, shown.source);
    const { progress } = shown;

    return (
        <div className="group grid @xl:grid-cols-[auto_minmax(0,1fr)_auto_auto] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-sheet py-4 transition-colors hover:bg-muted/30">
            <div className={cn("transition-opacity", !shown.enabled && "opacity-50")}>
                <SourceMark source={shown.source} running={shown.state === "running"} />
            </div>
            <div>
                <p className="m-0 truncate font-medium text-foreground text-sm">{name}</p>
                <Status schedule={shown} error={update.error ?? run.error ?? remove.error} now={now} />
            </div>
            {/* On a narrow page, a line of its own. */}
            <div className="@2xs:@max-xl:col-[2/-1] @max-xl:col-[1/-1] @max-xl:row-start-2 flex @max-xl:flex-wrap items-center gap-x-4 gap-y-2">
                {progress?.listed && (
                    <span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
                        {progress.done.toLocaleString(locale)} / {progress.total.toLocaleString(locale)}
                    </span>
                )}

                <div className="@max-xl:ml-auto flex shrink-0 items-center opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 has-data-popup-open:opacity-100 [@media(hover:none)]:opacity-100">
                    {shown.enabled && shown.state === "idle" && (
                        <ActionIconButton
                            icon={RunNowIcon}
                            title={m.schedules_run()}
                            onAction={() => run.mutateAsync().catch(() => {})}
                        />
                    )}
                    <ActionIconButton
                        icon={DeleteIcon}
                        title={m.schedules_delete()}
                        onAction={() => remove.mutateAsync().catch(() => {})}
                        confirm={{
                            body: m.schedules_delete_confirm(),
                            confirmLabel: m.schedules_delete(),
                            danger: true,
                        }}
                    />
                </div>

                <div className="@2xl:flex hidden shrink-0 gap-1.5">
                    {shown.recent.slice(0, THUMB_LIMIT).map((work) => (
                        <button
                            key={work.illust_id}
                            type="button"
                            aria-label={work.title}
                            title={work.title}
                            onClick={() => openById(work.illust_id)}
                            className="@max-4xl:nth-[n+4]:hidden cursor-pointer rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                        >
                            <PximgImage
                                src={work.preview_url}
                                alt=""
                                fallback={<div className="size-12 rounded-lg bg-muted/60" />}
                                className="size-12 rounded-lg"
                            />
                        </button>
                    ))}
                </div>

                {/* As wide as its widest phrase, so the thumbnails line up.
                    On a line of its own, it comes first, its text under the name. */}
                <div className="@max-xl:-order-1 @max-xl:-ml-3 flex @xl:w-32 shrink-0 @xl:justify-end">
                    <FrequencyMenu quiet value={shown.trigger} onChange={(trigger) => update.mutate({ trigger })} />
                </div>
            </div>

            <Switch
                aria-label={`${m.schedules_enabled()}: ${name}`}
                checked={shown.enabled}
                onCheckedChange={(enabled) => update.mutate({ enabled })}
            />
        </div>
    );
}

// Keeps "in 3 h" true while the page stays open.
function useNow(): number {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const update = () => setNow(Date.now());
        update();
        const timer = setInterval(update, 30_000);
        return () => clearInterval(timer);
    }, []);
    return now;
}

// The tasks by kind of source, or `empty` when there are none.
function ScheduleList({ schedules, empty }: { schedules: Schedule[]; empty: ReactNode }) {
    const m = useMessages();
    const { locale } = useLocale();
    const now = useNow();
    const titles: Record<SourceGroup, string> = {
        personal: m.nav_group_personal(),
        ranking: m.nav_ranking(),
        user: m.schedules_source_user(),
    };
    const sections = SOURCE_GROUPS.map((group) => ({
        group,
        tasks: schedules
            .filter(({ source }) => groupOf(source) === group)
            .sort((a, b) => compareSources(a.source, b.source, locale)),
    })).filter(({ tasks }) => tasks.length > 0);

    return (
        <Presence items={sections} keyOf={({ group }) => group} empty={empty}>
            {({ group, tasks }) => (
                <section className="flex flex-col gap-3 pb-8">
                    <h2 className="m-0 px-1 font-semibold text-base text-foreground">{titles[group]}</h2>
                    <Sheet className="@container divide-y divide-muted/40">
                        <Presence items={tasks} keyOf={({ id }) => id}>
                            {(schedule) => <ScheduleRow schedule={schedule} now={now} />}
                        </Presence>
                    </Sheet>
                </section>
            )}
        </Presence>
    );
}

export default ScheduleList;
