import {
    CloudServerIcon,
    Download04Icon,
    GlobalIcon,
    Image01Icon,
    InformationCircleIcon,
    PaintBoardIcon,
    Settings03Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { FILE_KEY, GROUP_KEY, OUTPUT_DIR_KEY } from "./naming-tokens";
import type { ControlKind, FieldSpec } from "./types";

// Must match config.SchemaVersion in the Go backend. A mismatch surfaces a
// non-blocking warning banner (the typed ConfigView still drives values).
export const EXPECTED_SCHEMA_VERSION = "1";

// Breathing room above a section: where a nav click lands it, level with the
// pinned side nav (PageColumns' top-6).
export const SCROLL_OFFSET = 24;

// Frontend presentation overlay: one section-id → icon registry. Section ORDER
// is no longer carried here — it's derived from the schema (each category's
// earliest x-cfg-order, see compileSchema), so the struct declaration order is
// the single source of truth and this map can't drift out of sync with it.
// Titles and descriptions are i18n keys resolved at render time via
// useSectionTitle() / useSectionDescription() (keyed by the section id);
// everything else (fields, types, constraints) comes from GET /config/schema.
// `about` is rendered by a bespoke card (SettingsAbout) rather than as a normal
// section, but the nav still lists it, so its icon lives here too.
// Section ids mirror the backend cfg:"category=..." tags: `system` groups the
// server/log/inbox runtime internals, and the search knob rides under `pixiv`.
export const SECTION_ICONS: Record<string, IconSvgElement> = {
    app: GlobalIcon,
    pixiv: PaintBoardIcon,
    download: Download04Icon,
    image: Image01Icon,
    system: CloudServerIcon,
    about: InformationCircleIcon,
};

export const FALLBACK_SECTION_ICON: IconSvgElement = Settings03Icon;

// Per-key control override where the schema type alone is insufficient.
// The Go text/template path/filename fields get the dedicated "template"
// control: a monospace box plus a token-insertion palette and a live preview.
// pixiv.proxy gets the "proxy" control: its secret input plus a button that
// fills in the OS system proxy (overrides the sensitive→password default).
// image.upstream gets the "imageUpstream" control: a mirror preset picker
// (see image-upstream.ts) with a custom-URL input.
export const CONTROL_OVERRIDE: Record<string, ControlKind> = {
    [OUTPUT_DIR_KEY]: "template",
    [FILE_KEY]: "template",
    [GROUP_KEY]: "template",
    "pixiv.proxy": "proxy",
    "image.upstream": "imageUpstream",
};

// Advanced and internal (program-only) fields form one lower-priority tier:
// hidden behind the "advanced options" toggle, visually banded, and sorted to
// the bottom. The visibility check, the banding, and the ordering all share
// this single predicate so the three never drift apart.
export function isAdvanced(field: FieldSpec): boolean {
    return field.advanced || field.internal;
}

export function isFieldVisible(field: FieldSpec, showAdvanced: boolean): boolean {
    return showAdvanced || !isAdvanced(field);
}
