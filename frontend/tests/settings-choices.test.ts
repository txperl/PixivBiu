import { describe, expect, test } from "bun:test";
import { canonicalDuration, formatDuration, parseDuration } from "../src/features/settings/duration";
import { choiceValue, choiceValues, splitSections } from "../src/features/settings/presentation";
import type { FieldSpec, SectionSpec } from "../src/features/settings/types";

function field(over: Partial<FieldSpec>): FieldSpec {
    return {
        key: "x",
        category: "download",
        type: "integer",
        control: "select",
        default: undefined,
        isDuration: false,
        sensitive: false,
        restartRequired: false,
        advanced: false,
        internal: false,
        order: 0,
        ...over,
    };
}

describe("duration strings", () => {
    test("parse Go durations to milliseconds", () => {
        expect(parseDuration("60s")).toBe(60_000);
        expect(parseDuration("1m30s")).toBe(90_000);
        expect(parseDuration("250ms")).toBe(250);
        expect(parseDuration("1.5s")).toBe(1500);
        expect(parseDuration("0")).toBe(0);
    });

    test("reject anything that isn't one", () => {
        expect(parseDuration("")).toBeNull();
        expect(parseDuration("60")).toBeNull();
        expect(parseDuration("1m junk")).toBeNull();
        expect(parseDuration("abc")).toBeNull();
    });

    test("format to the shortest spelling the backend accepts", () => {
        expect(formatDuration(60_000)).toBe("1m");
        expect(formatDuration(90_000)).toBe("1m30s");
        expect(formatDuration(500)).toBe("500ms");
        expect(formatDuration(3_600_000)).toBe("1h");
        expect(canonicalDuration("60s")).toBe("1m");
        expect(canonicalDuration("not a duration")).toBe("not a duration");
    });
});

describe("choice lists", () => {
    const maxConcurrent = field({ key: "download.max_concurrent", minimum: 1, maximum: 64 });
    const timeout = field({ key: "download.http_timeout", type: "string", isDuration: true });

    test("offer the preset list", () => {
        expect(choiceValues(maxConcurrent, ["4"])).toEqual(["1", "2", "3", "4", "6", "8", "12", "16"]);
    });

    test("keep a hand-set value as a choice, in order", () => {
        expect(choiceValues(maxConcurrent, ["5", "6"])).toEqual(["1", "2", "3", "4", "5", "6", "8", "12", "16"]);
    });

    test("fall back to the schema range without presets", () => {
        const concurrency = field({ key: "search.sample.concurrency", minimum: 1, maximum: 3 });
        expect(choiceValues(concurrency, ["2"])).toEqual(["1", "2", "3"]);
    });

    test("treat equal durations as one choice", () => {
        expect(choiceValues(timeout, ["60s"])).toEqual(["15s", "30s", "1m", "2m", "5m"]);
        expect(choiceValue(timeout, "60s")).toBe("1m");
        expect(choiceValues(timeout, ["45s"])).toEqual(["15s", "30s", "45s", "1m", "2m", "5m"]);
    });
});

describe("splitSections", () => {
    const icon = [] as unknown as SectionSpec["icon"];
    test("moves advanced, internal and update fields to the Advanced groups", () => {
        const sections: SectionSpec[] = [
            { category: "app", icon, fields: [field({ key: "app.language", category: "app" })] },
            { category: "about", icon, fields: [field({ key: "app.update.enabled", category: "about" })] },
            {
                category: "download",
                icon,
                fields: [
                    field({ key: "download.store_file", internal: true }),
                    field({ key: "download.max_concurrent" }),
                    field({ key: "download.retry.max", advanced: true }),
                ],
            },
            { category: "system", icon, fields: [field({ key: "log.level", category: "system", advanced: true })] },
        ];
        const { primary, advanced } = splitSections(sections);
        expect(primary.map((s) => [s.category, s.fields.map((f) => f.key)])).toEqual([
            ["app", ["app.language"]],
            ["download", ["download.max_concurrent"]],
        ]);
        // Updates first, then page order, categories without an everyday
        // section last; editable before config-file-only.
        expect(advanced.map((s) => [s.category, s.fields.map((f) => f.key)])).toEqual([
            ["about", ["app.update.enabled"]],
            ["download", ["download.retry.max", "download.store_file"]],
            ["system", ["log.level"]],
        ]);
    });
});
