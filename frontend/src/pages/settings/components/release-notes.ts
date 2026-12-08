// Pure helpers for the release-notes dialog. Notes follow the format written by
// scripts/release-notes.mjs: "## vX" per version (stitched by the core or the
// desktop shell when an update spans several), an optional highlight paragraph,
// then "### New / Improved / Fixed" groups.

// A single-version update arrives without a version heading; give it one so a
// single hop and a multi-version jump share one layout.
export function withVersionHeading(notes: string, version: string): string {
    if (/^#{1,2}\s/m.test(notes)) return notes;
    return `## ${version}\n\n${notes}`;
}

export type NoteGroup = "new" | "improved" | "fixed" | "highlights";

// Releases published before the shared generator used GoReleaser's and the
// desktop script's titles; both map onto the current groups.
const groupTitles = new Map<string, NoteGroup>([
    ["new", "new"],
    ["features", "new"],
    ["improved", "improved"],
    ["performance", "improved"],
    ["fixed", "fixed"],
    ["bug fixes", "fixed"],
    ["highlights", "highlights"],
]);

export function noteGroup(title: string): NoteGroup | undefined {
    return groupTitles.get(title.trim().toLowerCase());
}
