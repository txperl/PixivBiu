import { endOfISOWeek, endOfMonth, format, isValid, parse, startOfISOWeek, startOfMonth } from "date-fns";
import type { RankingPeriod } from "@/features/ranking/api";

// Pixiv ranks a day, a week or a month by its end date: `date` is the last day
// of the period, and no date means the latest ranking Pixiv has published. The
// picker chooses calendar periods (Monday–Sunday weeks, calendar months), and
// sends their last day. Pixiv's weekly ranking covers the 7 days ending then,
// so a week matches exactly; the monthly one covers 30 days, close to the month.
//
// Dates are local-midnight Date values or `yyyy-MM-dd` keys. They name a day on
// Pixiv's calendar, so no timezone conversion happens after the latest is found.

const KEY_FORMAT = "yyyy-MM-dd";

// The first ranking Pixiv publishes. Variants that started later answer an
// earlier date with an empty list.
export const RANKING_FIRST_DATE = "2007-09-13";

export function parseRankingDate(key: string | undefined): Date | undefined {
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return undefined;
    const date = parse(key, KEY_FORMAT, new Date());
    return isValid(date) ? date : undefined;
}

export function rankingDateKey(date: Date): string {
    return format(date, KEY_FORMAT);
}

const DAY_MS = 86_400_000;
const JST_OFFSET_MS = 9 * 3_600_000;
const PUBLISH_HOUR_JST = 12;

// Pixiv publishes a day's rankings at about noon JST the next day: the latest
// is yesterday in Japan after noon, the day before before it. It bounds the
// choice and marks the current period; an undated request still gets Pixiv's
// own latest.
export function latestRankingDate(now: Date = new Date()): string {
    const shifted = new Date(now.getTime() + JST_OFFSET_MS - PUBLISH_HOUR_JST * 3_600_000 - DAY_MS);
    return shifted.toISOString().slice(0, 10);
}

export function periodStart(date: Date, period: RankingPeriod): Date {
    if (period === "week") return startOfISOWeek(date);
    if (period === "month") return startOfMonth(date);
    return date;
}

export function periodEnd(date: Date, period: RankingPeriod): Date {
    if (period === "week") return endOfISOWeek(date);
    if (period === "month") return endOfMonth(date);
    return date;
}

// The canonical URL date for a period: its last day, or undefined when the
// period holds the latest ranking. A date before the first ranking moves to it.
export function resolveRankingDate(
    date: string | undefined,
    period: RankingPeriod,
    latest: string,
): string | undefined {
    const parsed = parseRankingDate(date);
    if (!parsed) return undefined;
    const end = rankingDateKey(periodEnd(parsed, period));
    if (end >= latest) return undefined;
    if (end < RANKING_FIRST_DATE) return resolveRankingDate(RANKING_FIRST_DATE, period, latest);
    return end;
}

// The days a period covers, for the calendar's selection and the label.
export function periodRange(date: string | undefined, period: RankingPeriod, latest: string) {
    const anchor = parseRankingDate(date ?? latest) ?? new Date();
    return { from: periodStart(anchor, period), to: periodEnd(anchor, period) };
}

// "Dec 14", "Dec 8 – Dec 14" or "November 2026" in the UI locale. Days add the
// year when it is not the latest ranking's; a month always has it, since a
// month alone reads as a name ("十月").
export function formatRankingPeriod(date: string, period: RankingPeriod, locale: string, latest: string): string {
    const { from, to } = periodRange(date, period, latest);
    if (period === "month") {
        return new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(to);
    }
    const withYear = to.getFullYear() !== parseRankingDate(latest)?.getFullYear();
    const day = new Intl.DateTimeFormat(locale, {
        year: withYear ? "numeric" : undefined,
        month: "short",
        day: "numeric",
    });
    return period === "week" ? `${day.format(from)} – ${day.format(to)}` : day.format(to);
}
