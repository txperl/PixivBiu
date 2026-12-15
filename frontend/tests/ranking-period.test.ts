import { describe, expect, test } from "bun:test";
import {
    formatRankingPeriod,
    latestRankingDate,
    RANKING_FIRST_DATE,
    resolveRankingDate,
} from "../src/features/ranking/ranking-period";

describe("latestRankingDate", () => {
    test("turns over at noon in Japan, whatever the viewer's timezone", () => {
        expect(latestRankingDate(new Date("2026-12-15T11:59:00+09:00"))).toBe("2026-12-13");
        expect(latestRankingDate(new Date("2026-12-15T12:00:00+09:00"))).toBe("2026-12-14");
        // 20:00 in New York on the 14th is 10:00 on the 15th in Japan.
        expect(latestRankingDate(new Date("2026-12-14T20:00:00-05:00"))).toBe("2026-12-13");
        expect(latestRankingDate(new Date("2027-01-01T13:00:00+09:00"))).toBe("2026-12-31");
    });
});

describe("resolveRankingDate", () => {
    // Tuesday 15 December 2026, after noon: the latest ranking is Monday the 14th.
    const latest = "2026-12-14";

    test("keeps an earlier day and drops the latest one", () => {
        expect(resolveRankingDate("2026-12-03", "day", latest)).toBe("2026-12-03");
        expect(resolveRankingDate("2026-12-14", "day", latest)).toBeUndefined();
        expect(resolveRankingDate("2026-12-20", "day", latest)).toBeUndefined();
        expect(resolveRankingDate(undefined, "day", latest)).toBeUndefined();
        expect(resolveRankingDate("2026-02-30", "day", latest)).toBeUndefined();
    });

    test("snaps to the Sunday ending a Monday–Sunday week", () => {
        expect(resolveRankingDate("2026-12-03", "week", latest)).toBe("2026-12-06");
        expect(resolveRankingDate("2026-11-30", "week", latest)).toBe("2026-12-06");
        expect(resolveRankingDate("2026-12-09", "week", latest)).toBe("2026-12-13");
        // The unfinished week that holds the latest day is the latest weekly ranking.
        expect(resolveRankingDate("2026-12-14", "week", latest)).toBeUndefined();
        expect(resolveRankingDate("2026-12-20", "week", latest)).toBeUndefined();
        // A Sunday latest ends its week, which is still the latest.
        expect(resolveRankingDate("2026-12-07", "week", "2026-12-13")).toBeUndefined();
    });

    test("snaps to the last day of a month", () => {
        expect(resolveRankingDate("2026-11-03", "month", latest)).toBe("2026-11-30");
        expect(resolveRankingDate("2026-02-10", "month", latest)).toBe("2026-02-28");
        expect(resolveRankingDate("2026-12-01", "month", latest)).toBeUndefined();
    });

    test("moves dates before the first ranking onto it", () => {
        expect(resolveRankingDate("2001-01-01", "day", latest)).toBe(RANKING_FIRST_DATE);
        expect(resolveRankingDate("2001-01-01", "week", latest)).toBe("2007-09-16");
        expect(resolveRankingDate("2001-01-01", "month", latest)).toBe("2007-09-30");
    });

    test("carries a date across a period switch", () => {
        const week = resolveRankingDate("2026-11-04", "week", latest);
        expect(week).toBe("2026-11-08");
        expect(resolveRankingDate(week, "month", latest)).toBe("2026-11-30");
        expect(resolveRankingDate(week, "day", latest)).toBe("2026-11-08");
    });
});

describe("formatRankingPeriod", () => {
    const latest = "2026-12-14";

    test("labels each period, with the year on months and on days from another year", () => {
        expect(formatRankingPeriod("2026-12-03", "day", "en", latest)).toBe("Dec 3");
        expect(formatRankingPeriod("2026-12-06", "week", "en", latest)).toBe("Nov 30 – Dec 6");
        expect(formatRankingPeriod("2025-12-31", "day", "en", latest)).toBe("Dec 31, 2025");
        expect(formatRankingPeriod("2026-11-30", "month", "en", latest)).toBe("November 2026");
        expect(formatRankingPeriod("2026-11-30", "month", "zh-CN", latest)).toBe("2026年11月");
        expect(formatRankingPeriod("2026-12-03", "day", "zh-CN", latest)).toBe("12月3日");
    });
});
