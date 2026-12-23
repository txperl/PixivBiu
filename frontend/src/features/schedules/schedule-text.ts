import { rankingLabel } from "@/features/ranking/ranking-labels";
import type { useMessages } from "@/i18n";
import type { ScheduleRunError, ScheduleSource, ScheduleSourceType, ScheduleTrigger } from "./api";
import { parseInterval } from "./frequency";

type Messages = ReturnType<typeof useMessages>;

export function sourceTypeName(m: Messages, type: ScheduleSourceType): string {
    switch (type) {
        case "following":
            return m.schedules_following();
        case "bookmarks":
            return m.schedules_bookmarks();
        case "ranking":
            return m.nav_ranking();
        case "user":
            return m.schedules_source_user();
    }
}

export function sourceName(m: Messages, source: ScheduleSource): string {
    switch (source.type) {
        case "following":
            return source.restrict === "private" ? m.schedules_following_private() : m.schedules_following();
        case "bookmarks":
            return source.restrict === "private" ? m.schedules_bookmarks_private() : m.schedules_bookmarks();
        case "user":
            return source.user_name || String(source.user_id);
        case "ranking":
            return `${rankingLabel(m, source.mode ?? "day")} · ${m.schedules_top({ count: source.limit ?? 0 })}`;
    }
}

export function triggerText(m: Messages, trigger: ScheduleTrigger): string {
    if (trigger.at) return m.schedules_every_day_at({ time: trigger.at });
    const { amount, unit } = parseInterval(trigger.every);
    if (unit === "m") return m.schedules_every_minutes({ count: amount });
    return amount === 1 ? m.schedules_every_hour() : m.schedules_every_hours({ count: amount });
}

export function runErrorText(m: Messages, error: ScheduleRunError): string {
    switch (error) {
        case "rate_limited":
            return m.schedules_error_rate_limited();
        case "network":
            return m.schedules_error_network();
        case "pixiv":
            return m.schedules_error_pixiv();
        case "internal":
            return m.schedules_error_internal();
    }
}

// How long until `iso`, at most a week. Not formatRelativeTime: date-fns words
// the future as "within 3 hours" in Chinese.
export function untilText(m: Messages, iso: string, now: number): string {
    const minutes = Math.max(1, Math.round((Date.parse(iso) - now) / 60_000));
    if (minutes < 60) return m.schedules_in_minutes({ count: minutes });
    const hours = Math.round(minutes / 60);
    if (hours < 48) return m.schedules_in_hours({ count: hours });
    return m.schedules_in_days({ count: Math.round(hours / 24) });
}
