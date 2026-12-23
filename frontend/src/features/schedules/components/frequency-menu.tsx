import { HugeiconsIcon } from "@hugeicons/react";
import { useRef, useState } from "react";
import Chip from "@/components/chip";
import Segmented from "@/components/segmented";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMessages } from "@/i18n";
import { ChevronDownIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { ScheduleTrigger } from "../api";
import {
    COMMON_INTERVALS,
    clampInterval,
    draftOf,
    type FrequencyDraft,
    INTERVAL_RANGE,
    type Interval,
    type IntervalUnit,
    triggerOf,
    twoDigits,
} from "../frequency";
import { triggerText } from "../schedule-text";
import { FIELD_BUTTON } from "./field-button";
import Morph from "./morph";
import NumberTile from "./number-tile";

type FrequencyMenuProps = {
    value: ScheduleTrigger;
    onChange: (value: ScheduleTrigger) => void;
    // In a list row: plain text until pointed at.
    quiet?: boolean;
};

// How often a task runs, as one phrase that opens the choices: every day at a
// time, or at an interval. The phrase follows along, and closing keeps what it
// says; Escape goes back.
function FrequencyMenu({ value, onChange, quiet }: FrequencyMenuProps) {
    const m = useMessages();
    const [open, setOpen] = useState(false);
    // Whether the phrase says the draft: until the panel is gone, when the new
    // value has arrived.
    const [drafting, setDrafting] = useState(false);
    const [draft, setDraft] = useState(() => draftOf(value));

    const finish = (final: FrequencyDraft) => {
        setOpen(false);
        const next = triggerOf(final);
        if (next.every !== value.every || next.at !== value.at) onChange(next);
    };

    return (
        <Popover
            open={open}
            onOpenChange={(next, details) => {
                if (next) {
                    setDraft(draftOf(value, draft));
                    setDrafting(true);
                    setOpen(true);
                } else if (details.reason === "escape-key") {
                    setDrafting(false);
                    setOpen(false);
                } else finish(draft);
            }}
            onOpenChangeComplete={(next) => {
                if (!next) setDrafting(false);
            }}
        >
            <PopoverTrigger
                render={
                    <button
                        type="button"
                        className={cn(
                            FIELD_BUTTON,
                            quiet &&
                                "bg-transparent pl-3 text-muted-foreground hover:text-foreground data-popup-open:text-foreground",
                        )}
                    >
                        <span className="sr-only">{m.schedules_frequency()}: </span>
                        {triggerText(m, drafting ? triggerOf(draft) : value)}
                        <HugeiconsIcon icon={ChevronDownIcon} size={14} strokeWidth={2} />
                    </button>
                }
            />
            <PopoverContent
                align="end"
                aria-label={m.schedules_frequency()}
                className="w-66 gap-0 overflow-hidden rounded-2xl p-0"
            >
                <Morph>
                    <div className="flex flex-col gap-3 p-3">
                        <Segmented
                            fill
                            aria-label={m.schedules_frequency()}
                            items={[
                                { value: "day", label: m.schedules_every_day() },
                                { value: "interval", label: m.schedules_interval() },
                            ]}
                            value={draft.daily ? "day" : "interval"}
                            onChange={(kind) => setDraft({ ...draft, daily: kind === "day" })}
                        />
                        {draft.daily ? (
                            <TimeFields draft={draft} onChange={setDraft} onDone={() => finish(draft)} />
                        ) : (
                            <IntervalFields
                                value={draft.interval}
                                onChange={(interval) => setDraft({ ...draft, interval })}
                                onDone={() => finish(draft)}
                            />
                        )}
                    </div>
                </Morph>
            </PopoverContent>
        </Popover>
    );
}

type TimeFieldsProps = {
    draft: FrequencyDraft;
    onChange: (draft: FrequencyDraft) => void;
    onDone: () => void;
};

function TimeFields({ draft, onChange, onDone }: TimeFieldsProps) {
    const m = useMessages();
    const minuteRef = useRef<HTMLInputElement>(null);
    return (
        <div className="grid grid-cols-[1fr_1rem_1fr] items-center text-center">
            <NumberTile
                aria-label={m.schedules_unit_hours()}
                value={draft.hour}
                format={twoDigits}
                max={23}
                onChange={(hour) => onChange({ ...draft, hour })}
                onFilled={() => minuteRef.current?.focus()}
                onStep={(by) => onChange({ ...draft, hour: (draft.hour + by + 24) % 24 })}
                onDone={onDone}
            />
            <span aria-hidden className="font-medium text-2xl text-muted-foreground">
                :
            </span>
            <NumberTile
                ref={minuteRef}
                aria-label={m.schedules_unit_minutes()}
                value={draft.minute}
                format={twoDigits}
                max={59}
                onChange={(minute) => onChange({ ...draft, minute })}
                onStep={(by) => onChange({ ...draft, minute: (nextMultiple(draft.minute, by, 5) + 60) % 60 })}
                onDone={onDone}
            />
        </div>
    );
}

type IntervalFieldsProps = {
    value: Interval;
    onChange: (value: Interval) => void;
    onDone: () => void;
};

function IntervalFields({ value, onChange, onDone }: IntervalFieldsProps) {
    const m = useMessages();
    const units: { unit: IntervalUnit; label: string }[] = [
        { unit: "m", label: m.schedules_unit_minutes() },
        { unit: "h", label: m.schedules_unit_hours() },
    ];
    return (
        <>
            <div className="grid grid-cols-2 gap-4">
                <NumberTile
                    aria-label={m.schedules_interval()}
                    value={value.amount}
                    max={INTERVAL_RANGE[value.unit][1]}
                    onChange={(amount) => onChange({ ...value, amount })}
                    onStep={(by) => {
                        const amount = nextMultiple(value.amount, by, value.unit === "m" ? 5 : 1);
                        onChange(clampInterval({ ...value, amount }));
                    }}
                    onDone={onDone}
                />
                <div className="relative grid h-14 grid-rows-2 rounded-xl bg-control p-1">
                    {/* Slides between the two as a segmented choice does. */}
                    <span
                        aria-hidden
                        className={cn(
                            "pointer-events-none absolute inset-x-1 top-1 h-6 rounded-lg bg-popover transition-transform duration-200 ease-emphasized motion-reduce:transition-none",
                            value.unit === "h" && "translate-y-full",
                        )}
                    />
                    {units.map(({ unit, label }) => (
                        <button
                            key={unit}
                            type="button"
                            aria-pressed={unit === value.unit}
                            onClick={() => onChange(clampInterval({ ...value, unit }))}
                            className="relative cursor-pointer rounded-lg text-muted-foreground text-xs outline-none transition-colors duration-200 ease-emphasized hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:font-medium aria-pressed:text-foreground motion-reduce:transition-none"
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
                {COMMON_INTERVALS.map((interval) => (
                    <Chip
                        key={`${interval.amount}${interval.unit}`}
                        size="sm"
                        className="px-0"
                        onClick={() => onChange(interval)}
                    >
                        {interval.unit === "m"
                            ? m.schedules_minutes({ count: interval.amount })
                            : m.schedules_hours({ count: interval.amount })}
                    </Chip>
                ))}
            </div>
        </>
    );
}

// The next multiple of `step` up or down from n.
function nextMultiple(n: number, by: 1 | -1, step: number): number {
    return by > 0 ? (Math.floor(n / step) + 1) * step : (Math.ceil(n / step) - 1) * step;
}

export default FrequencyMenu;
