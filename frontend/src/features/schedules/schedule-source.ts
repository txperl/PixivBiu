import type { IconSvgElement } from "@hugeicons/react";
import { RANKING_PERIODS, RANKING_VARIANTS, type RankingMode } from "@/features/ranking/api";
import { FollowIcon, HeartIcon, RankIcon, UserIcon } from "@/lib/icons";
import type { ScheduleSource, ScheduleSourceType } from "./api";

export const SOURCE_TYPES: readonly ScheduleSourceType[] = ["following", "bookmarks", "ranking", "user"];

export const SOURCE_ICONS: Record<ScheduleSourceType, IconSvgElement> = {
    following: FollowIcon,
    bookmarks: HeartIcon,
    ranking: RankIcon,
    user: UserIcon,
};

export const RANKING_LIMITS = [50, 100, 200] as const;

const MODE_ORDER: RankingMode[] = RANKING_PERIODS.flatMap((period) => RANKING_VARIANTS[period].map((v) => v.mode));

/** Whether two sources are the same one; the server allows a single task for each. */
export function isSameSource(a: ScheduleSource, b: ScheduleSource): boolean {
    if (a.type !== b.type) return false;
    switch (a.type) {
        case "following":
        case "bookmarks":
            return a.restrict === b.restrict;
        case "ranking":
            return a.mode === b.mode && a.limit === b.limit;
        case "user":
            return a.user_id === b.user_id;
    }
}

// The list's sections, authors last since they are the ones that grow.
export type SourceGroup = "personal" | "ranking" | "user";
export const SOURCE_GROUPS: readonly SourceGroup[] = ["personal", "ranking", "user"];

export function groupOf(source: ScheduleSource): SourceGroup {
    return source.type === "following" || source.type === "bookmarks" ? "personal" : source.type;
}

/**
 * Orders the tasks of one section by what they are, never by state, so nothing
 * moves when a task is paused: following before bookmarks and public before
 * private, rankings as their page lists them, authors by name.
 */
export function compareSources(a: ScheduleSource, b: ScheduleSource, locale: string): number {
    if (a.type === "user" && b.type === "user") {
        return (a.user_name ?? "").localeCompare(b.user_name ?? "", locale) || (a.user_id ?? 0) - (b.user_id ?? 0);
    }
    return rank(a) - rank(b);
}

function rank(source: ScheduleSource): number {
    if (source.type === "ranking") return MODE_ORDER.indexOf(source.mode ?? "day") * 1000 + (source.limit ?? 0);
    return SOURCE_TYPES.indexOf(source.type) * 2 + (source.restrict === "private" ? 1 : 0);
}
