import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import Segmented from "@/components/segmented";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/features/auth";
import {
    DEFAULT_RANKING_MODE,
    modeFor,
    periodOf,
    RANKING_PERIODS,
    RANKING_VARIANTS,
    type RankingMode,
    variantKeyOf,
} from "@/features/ranking/api";
import { periodLabel, variantLabel } from "@/features/ranking/ranking-labels";
import { type Restrict, userDetailQueryOptions } from "@/features/users/api";
import { useLocale, useMessages } from "@/i18n";
import { type ApiError, useApiErrorMessage } from "@/lib/api";
import { ChevronDownIcon, ChevronLeftIcon, PlusIcon, SearchIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import {
    type CreateScheduleRequest,
    createSchedule,
    type Schedule,
    type ScheduleSource,
    type ScheduleSourceType,
    type ScheduleTrigger,
    schedulesQueryOptions,
} from "../api";
import { DEFAULT_TRIGGER } from "../frequency";
import { isSameSource, RANKING_LIMITS } from "../schedule-source";
import { sourceTypeName } from "../schedule-text";
import { usePatchSchedules } from "../use-schedules";
import AuthorPicker, { type Author, AuthorAvatar } from "./author-picker";
import { FIELD_BUTTON } from "./field-button";
import FrequencyMenu from "./frequency-menu";
import Morph from "./morph";
import SourceTiles from "./source-tiles";

type Limit = (typeof RANKING_LIMITS)[number];
type IsTaken = (source: ScheduleSource) => boolean;

function useIsTaken(): IsTaken {
    // The page keeps the list fresh; this only reads it.
    const { data: schedules } = useQuery({ ...schedulesQueryOptions(), enabled: false });
    return (source) => schedules?.some((s) => isSameSource(s.source, source)) ?? false;
}

function BackButton({ onClick }: { onClick: () => void }) {
    const m = useMessages();
    return (
        <button
            type="button"
            aria-label={m.common_back()}
            onClick={onClick}
            className="-ml-2 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/8 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
            <HugeiconsIcon icon={ChevronLeftIcon} size={18} strokeWidth={1.5} />
        </button>
    );
}

type PanelProps = {
    // The source to start on, skipping the choice.
    start?: ScheduleSourceType;
    onDone: () => void;
};

// Choose a source, then settle it. An author takes a step between, to find them.
function CreatePanel({ start, onDone }: PanelProps) {
    const m = useMessages();
    const isTaken = useIsTaken();
    const [type, setType] = useState(start);
    const [authorInput, setAuthorInput] = useState("");
    const [author, setAuthor] = useState<Author | null>(null);
    const [direction, setDirection] = useState<"forward" | "back" | null>(null);

    const back = () => {
        setDirection("back");
        if (author) setAuthor(null);
        else setType(undefined);
    };
    const backButton = (author || !start) && <BackButton onClick={back} />;

    let step: ReactNode;
    if (!type) {
        step = (
            <div className="p-2">
                <SourceTiles
                    isDone={(t) =>
                        (t === "following" || t === "bookmarks") &&
                        isTaken({ type: t, restrict: "public" }) &&
                        isTaken({ type: t, restrict: "private" })
                    }
                    onPick={(t) => {
                        setDirection("forward");
                        setType(t);
                    }}
                />
            </div>
        );
    } else if (type === "user" && !author) {
        step = (
            <AuthorPicker
                input={authorInput}
                onInputChange={setAuthorInput}
                leading={
                    backButton || (
                        <HugeiconsIcon
                            icon={SearchIcon}
                            size={18}
                            strokeWidth={1.5}
                            className="shrink-0 text-muted-foreground"
                        />
                    )
                }
                isDone={(a) => isTaken({ type: "user", user_id: a.id })}
                onPick={(a) => {
                    setDirection("forward");
                    setAuthor(a);
                }}
            />
        );
    } else {
        step = (
            <>
                <div className="flex h-14 items-center gap-2 px-4">
                    {backButton}
                    {author && <AuthorAvatar author={author} size={28} />}
                    <h2 className="m-0 min-w-0 truncate font-medium text-[15px]">
                        {author?.name ?? sourceTypeName(m, type)}
                    </h2>
                </div>
                <SettingsForm type={type} author={author} isTaken={isTaken} onDone={onDone} />
            </>
        );
    }
    return (
        <Morph>
            <div
                key={`${type ?? ""}:${author?.id ?? ""}`}
                className={cn(
                    direction && "fade-in-0 animate-in duration-200 motion-reduce:animate-none",
                    direction === "forward" && "slide-in-from-right-3",
                    direction === "back" && "slide-in-from-left-3",
                )}
            >
                {step}
            </div>
        </Morph>
    );
}

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
    const Name = htmlFor ? "label" : "span";
    return (
        <div className="flex min-h-13 items-center justify-between gap-4 py-2">
            <Name htmlFor={htmlFor} className="font-medium">
                {label}
            </Name>
            {children}
        </div>
    );
}

// The first ranking without a task, so the form doesn't open on a taken one.
function firstFreeMode(isTaken: IsTaken): RankingMode {
    for (const period of RANKING_PERIODS) {
        for (const { mode } of RANKING_VARIANTS[period]) {
            if (!RANKING_LIMITS.some((limit) => isTaken({ type: "ranking", mode, limit }))) return mode;
        }
    }
    return DEFAULT_RANKING_MODE;
}

type SettingsFormProps = {
    type: ScheduleSourceType;
    author: Author | null;
    isTaken: IsTaken;
    onDone: () => void;
};

function SettingsForm({ type, author, isTaken, onDone }: SettingsFormProps) {
    const m = useMessages();
    const { locale } = useLocale();
    const errorMessage = useApiErrorMessage();
    const patchList = usePatchSchedules();
    const existingId = useId();
    const myId = useAuth().status?.user_id;
    const [restrict, setRestrict] = useState<Restrict>(() =>
        (type === "following" || type === "bookmarks") && isTaken({ type, restrict: "public" }) ? "private" : "public",
    );
    const [mode, setMode] = useState<RankingMode>(() => firstFreeMode(isTaken));
    const [limit, setLimit] = useState<Limit>(50);
    const [trigger, setTrigger] = useState<ScheduleTrigger>(DEFAULT_TRIGGER);
    const [includeExisting, setIncludeExisting] = useState(false);

    // Whose profile tells how many works there are already, where one does.
    const countedId = type === "user" ? author?.id : type === "bookmarks" ? myId : undefined;
    const profile = useQuery({ ...userDetailQueryOptions(countedId ?? 0), enabled: countedId !== undefined }).data
        ?.profile;

    const create = useMutation<Schedule, ApiError, CreateScheduleRequest>({
        mutationFn: createSchedule,
        onSuccess: (created) => {
            onDone();
            // The changed event may have fetched it already.
            patchList((list) => [...list.filter((s) => s.id !== created.id), created]);
        },
    });

    let source: ScheduleSource;
    let count: number | undefined;
    switch (type) {
        case "following":
            source = { type, restrict };
            break;
        case "bookmarks":
            source = { type, restrict };
            if (restrict === "public") count = profile?.total_illust_bookmarks_public;
            break;
        case "ranking":
            source = { type, mode, limit };
            count = limit;
            break;
        case "user":
            source = { type, user_id: author?.id };
            if (profile) count = profile.total_illusts + profile.total_manga;
            break;
    }
    // Once sent, the task in the list is this one, also while the panel closes.
    const sent = create.isPending || create.isSuccess;
    const taken = !sent && isTaken(source);

    // The button says what pressing it sets off.
    let action = m.schedules_create();
    if (taken) action = m.schedules_exists();
    else if ((type === "ranking" || includeExisting) && count !== 0) {
        action =
            count === undefined
                ? m.schedules_create_download_existing()
                : m.schedules_create_download({ count: count.toLocaleString(locale) });
    }

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!taken && !sent) create.mutate({ source, trigger, include_existing: includeExisting });
    };
    const period = periodOf(mode);

    return (
        <form onSubmit={submit} className="px-4 pb-4">
            <div className="divide-y divide-foreground/6 border-foreground/6 border-t">
                {(type === "following" || type === "bookmarks") && (
                    <Row label={m.schedules_scope()}>
                        <Segmented
                            aria-label={m.schedules_scope()}
                            items={[
                                { value: "public", label: m.bookmark_public() },
                                { value: "private", label: m.bookmark_private() },
                            ]}
                            value={restrict}
                            onChange={setRestrict}
                        />
                    </Row>
                )}
                {type === "ranking" && (
                    <>
                        <Row label={m.schedules_ranking_period()}>
                            <Segmented
                                aria-label={m.schedules_ranking_period()}
                                items={RANKING_PERIODS.map((value) => ({ value, label: periodLabel(m, value) }))}
                                value={period}
                                onChange={(next) => setMode(modeFor(next, "all"))}
                            />
                        </Row>
                        {RANKING_VARIANTS[period].length > 1 && (
                            <Row label={m.schedules_ranking_board()}>
                                <DropdownMenu>
                                    <DropdownMenuTrigger
                                        render={
                                            <button type="button" className={FIELD_BUTTON}>
                                                {variantLabel(m, variantKeyOf(mode))}
                                                <HugeiconsIcon icon={ChevronDownIcon} size={14} strokeWidth={2} />
                                            </button>
                                        }
                                    />
                                    <DropdownMenuContent align="end" className="w-auto min-w-36">
                                        <DropdownMenuRadioGroup
                                            value={mode}
                                            onValueChange={(next: RankingMode) => setMode(next)}
                                        >
                                            {RANKING_VARIANTS[period].map((v) => (
                                                <DropdownMenuRadioItem key={v.mode} value={v.mode}>
                                                    {variantLabel(m, v.key)}
                                                </DropdownMenuRadioItem>
                                            ))}
                                        </DropdownMenuRadioGroup>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </Row>
                        )}
                        <Row label={m.schedules_ranking_size()}>
                            <Segmented
                                aria-label={m.schedules_ranking_size()}
                                items={RANKING_LIMITS.map((n) => ({ value: `${n}`, label: `${n}` }))}
                                value={`${limit}`}
                                onChange={(next) => setLimit(Number(next) as Limit)}
                            />
                        </Row>
                    </>
                )}
                <Row label={m.schedules_frequency()}>
                    <FrequencyMenu value={trigger} onChange={setTrigger} />
                </Row>
                {type !== "ranking" && (
                    <Row label={m.schedules_include_existing()} htmlFor={existingId}>
                        <Switch id={existingId} checked={includeExisting} onCheckedChange={setIncludeExisting} />
                    </Row>
                )}
            </div>
            {create.error && (
                <p role="alert" className="m-0 pt-1 pb-2 text-destructive text-xs">
                    {create.error.code === "conflict" ? m.schedules_exists() : errorMessage(create.error)}
                </p>
            )}
            <Button type="submit" className="mt-2 h-9 w-full rounded-full tabular-nums" disabled={taken || sent}>
                {action}
            </Button>
        </form>
    );
}

/** The panel is open or not, and was opened by a tile on the empty page or by the button. */
export type CreateState = { open: boolean; from?: { type: ScheduleSourceType; anchor: Anchor } };

type Anchor = Pick<Element, "getBoundingClientRect">;

export function openFrom(type: ScheduleSourceType, tile: HTMLElement): CreateState {
    return { open: true, from: { type, anchor: anchorAt(tile) } };
}

// A tile's place on the page, kept after the first task replaces the tiles
// while the panel is still closing over it.
function anchorAt(tile: HTMLElement): Anchor {
    let rect = tile.getBoundingClientRect();
    return {
        getBoundingClientRect: () => {
            if (tile.isConnected) rect = tile.getBoundingClientRect();
            return rect;
        },
    };
}

type CreateScheduleProps = { state: CreateState; onStateChange: (state: CreateState) => void };

// The one place tasks are made. The panel mounts with each opening, so it
// always starts fresh; from a tile, on that tile's source.
function CreateSchedule({ state: { open, from }, onStateChange }: CreateScheduleProps) {
    const m = useMessages();
    // Keeps `from`, so the panel doesn't change while it closes.
    const close = () => onStateChange({ open: false, from });
    return (
        <Popover open={open} onOpenChange={(next) => (next ? onStateChange({ open: true }) : close())}>
            <PopoverTrigger render={<Button size="sm" />}>
                <HugeiconsIcon icon={PlusIcon} />
                {m.schedules_new()}
            </PopoverTrigger>
            <PopoverContent
                anchor={from?.anchor}
                align={from ? "center" : "end"}
                sideOffset={8}
                // Slides up when short of room: flipping would make it jump
                // between steps of different heights.
                collisionAvoidance={{ side: "shift", align: "shift", fallbackAxisSide: "none" }}
                className="w-95 max-w-[calc(100vw-1.5rem)] gap-0 overflow-hidden rounded-2xl p-0 shadow-lg"
            >
                <CreatePanel key={from?.type} start={from?.type} onDone={close} />
            </PopoverContent>
        </Popover>
    );
}

export default CreateSchedule;
