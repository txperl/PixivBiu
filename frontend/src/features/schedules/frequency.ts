import type { ScheduleTrigger } from "./api";

export type IntervalUnit = "m" | "h";
export type Interval = { amount: number; unit: IntervalUnit };

export const DEFAULT_TRIGGER: ScheduleTrigger = { every: "day", at: "03:00" };
export const COMMON_INTERVALS: readonly Interval[] = [
    { amount: 30, unit: "m" },
    { amount: 1, unit: "h" },
    { amount: 6, unit: "h" },
    { amount: 12, unit: "h" },
];

// The server takes 15 minutes to 7 days.
export const INTERVAL_RANGE: Record<IntervalUnit, readonly [min: number, max: number]> = { m: [15, 999], h: [1, 168] };

export function parseInterval(every: string): Interval {
    return { amount: Number.parseInt(every, 10), unit: every.endsWith("m") ? "m" : "h" };
}

export function clampInterval({ amount, unit }: Interval): Interval {
    const [min, max] = INTERVAL_RANGE[unit];
    return { amount: Math.min(max, Math.max(min, amount)), unit };
}

/** What the frequency picker holds: both kinds, so switching between them loses neither. */
export type FrequencyDraft = { daily: boolean; hour: number; minute: number; interval: Interval };

export function draftOf(trigger: ScheduleTrigger, previous?: FrequencyDraft): FrequencyDraft {
    const base = previous ?? { daily: true, hour: 3, minute: 0, interval: { amount: 6, unit: "h" } };
    if (!trigger.at) return { ...base, daily: false, interval: parseInterval(trigger.every) };
    const [hour, minute] = trigger.at.split(":").map(Number);
    return { ...base, daily: true, hour, minute };
}

export function triggerOf({ daily, hour, minute, interval }: FrequencyDraft): ScheduleTrigger {
    if (daily) return { every: "day", at: `${twoDigits(hour)}:${twoDigits(minute)}` };
    const { amount, unit } = clampInterval(interval);
    return { every: unit === "m" && amount % 60 === 0 ? `${amount / 60}h` : `${amount}${unit}` };
}

export const twoDigits = (n: number) => String(n).padStart(2, "0");
