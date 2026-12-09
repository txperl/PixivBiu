import {
    Download04Icon,
    GlobalIcon,
    Image01Icon,
    InformationCircleIcon,
    PaintBoardIcon,
    Settings03Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { canonicalDuration, formatDuration, parseDuration } from "./duration";
import { FILE_KEY, GROUP_KEY, OUTPUT_DIR_KEY } from "./naming-tokens";
import type { ControlKind, FieldSpec, SectionSpec } from "./types";

// Must match config.SchemaVersion in the Go backend. A mismatch surfaces a
// non-blocking warning banner (the typed ConfigView still drives values).
export const EXPECTED_SCHEMA_VERSION = "1";

// Breathing room above a section: where a nav click lands it, level with the
// pinned side nav (PageColumns' top-6).
export const SCROLL_OFFSET = 24;

// Frontend presentation overlay: one section-id → nav icon registry. Section
// ORDER is not carried here; it's derived from the schema (each category's
// earliest x-cfg-order, see compileSchema). Titles are i18n keys resolved at
// render time via useSectionTitle(). `about` (the bespoke About card) and
// `advanced` (every advanced field, grouped by category) are page sections
// with no category of their own in the primary list.
export const ABOUT_SECTION = "about";
export const ADVANCED_SECTION = "advanced";

export const SECTION_ICONS: Record<string, IconSvgElement> = {
    app: GlobalIcon,
    pixiv: PaintBoardIcon,
    download: Download04Icon,
    image: Image01Icon,
    [ABOUT_SECTION]: InformationCircleIcon,
    [ADVANCED_SECTION]: Settings03Icon,
};

export const FALLBACK_SECTION_ICON: IconSvgElement = Settings03Icon;

// Per-key control override where the schema type alone is insufficient.
// - "template": the Go text/template path/filename fields; the value itself is
//   the button that opens the token editor.
// - "proxy": pixiv.proxy's secret input plus a button that fills in the OS
//   system proxy (overrides the sensitive→password default).
// - "imageUpstream": a mirror preset picker (see image-upstream.ts) with a
//   custom-URL input.
// - "select": a dropdown. Integers and durations are picked from fixed
//   choices (FIELD_CHOICES), never typed, so nobody has to know the value
//   format. Enums need no entry: they are "select" by default.
// - "segmented": a few named modes side by side, for the enums worth seeing
//   at a glance. Quantities and longer lists stay dropdowns, which keep the
//   row short.
export const CONTROL_OVERRIDE: Record<string, ControlKind> = {
    [OUTPUT_DIR_KEY]: "template",
    [FILE_KEY]: "template",
    [GROUP_KEY]: "template",
    "pixiv.proxy": "proxy",
    "image.upstream": "imageUpstream",
    "image.cache.max_size_mb": "select",
    "search.sample.pages": "select",
    "search.sample.concurrency": "select",
    "download.max_concurrent": "select",
    "download.http_timeout": "select",
    "download.retry.max": "select",
    "download.retry.initial_backoff": "select",
    "download.ugoira.format": "segmented",
    "app.update.channel": "segmented",
};

// The choices offered for a field picked from a list, when its schema range
// is too wide (download.max_concurrent allows 1–64) or it has none (any
// duration). Durations are in milliseconds. A field without an entry offers
// its enum, or every integer in its range.
export const FIELD_CHOICES: Record<string, number[]> = {
    "image.cache.max_size_mb": [0, 512, 1024, 2048, 5120, 10240, 20480],
    "download.max_concurrent": [1, 2, 3, 4, 6, 8, 12, 16],
    "download.http_timeout": [15_000, 30_000, 60_000, 120_000, 300_000],
    "download.retry.max": [0, 1, 2, 3, 4, 5],
    "download.retry.initial_backoff": [500, 1000, 2000, 5000],
};

// The spelling a value is offered and compared in: durations canonicalized
// ("60s" is the "1m" choice), anything else as is.
export function choiceValue(field: FieldSpec, value: string): string {
    return field.isDuration ? canonicalDuration(value) : value;
}

// The values a select offers: the schema enum, else the
// FIELD_CHOICES list, else the integer range. `keep` are values that must stay
// offered even off the list: the value as loaded (one set by hand in the
// config file) and the current draft, so a custom value never vanishes from
// the control while it is being changed.
export function choiceValues(field: FieldSpec, keep: string[]): string[] {
    if (field.enum?.length) return field.enum;
    const toNumber = (v: string) => (field.isDuration ? parseDuration(v) : v.trim() === "" ? null : Number(v));
    const { minimum: min, maximum: max } = field;
    const list =
        FIELD_CHOICES[field.key] ??
        (min != null && max != null ? Array.from({ length: max - min + 1 }, (_, i) => min + i) : []);
    const all = new Set(list);
    for (const v of keep) {
        const n = toNumber(v);
        if (n !== null && Number.isFinite(n)) all.add(n);
    }
    return [...all].sort((a, b) => a - b).map((n) => (field.isDuration ? formatDuration(n) : String(n)));
}

// Advanced and internal (program-only) fields form one lower-priority tier,
// collected into the Advanced section instead of the everyday ones. The
// about-category fields (update settings) always go there too: the About card
// itself only shows the version and update flow.
export function isAdvanced(field: FieldSpec): boolean {
    return field.advanced || field.internal || field.category === ABOUT_SECTION;
}

export interface SplitSections {
    // Everyday sections, holding only their everyday fields.
    primary: SectionSpec[];
    // One group per category with advanced fields: the update group first (it
    // belongs to About, the first section), then groups in page order, with
    // categories that have no everyday section last. Editable fields come
    // before config-file-only ones.
    advanced: SectionSpec[];
}

export function splitSections(sections: SectionSpec[]): SplitSections {
    const primary = sections
        .map((s) => ({ ...s, fields: s.fields.filter((f) => !isAdvanced(f)) }))
        .filter((s) => s.fields.length > 0);
    const inPrimary = new Set(primary.map((s) => s.category));
    const rank = (category: string) => (category === ABOUT_SECTION ? 0 : inPrimary.has(category) ? 1 : 2);
    const advanced = sections
        .map((s) => {
            const fields = s.fields.filter(isAdvanced);
            return { ...s, fields: [...fields.filter((f) => !f.internal), ...fields.filter((f) => f.internal)] };
        })
        .filter((s) => s.fields.length > 0)
        // Array.prototype.sort is stable, so equal ranks keep schema order.
        .sort((a, b) => rank(a.category) - rank(b.category));
    return { primary, advanced };
}
