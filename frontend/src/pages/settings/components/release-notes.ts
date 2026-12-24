// Pure helpers for the release-notes dialog. Each release's notes follow the
// format of scripts/release-notes.mjs: an optional highlight paragraph, then
// "### New / Improved / Fixed" groups.

// The notes in the UI language, or in English for a release published without
// that translation. `locale` is the language the text is really in.
export function localizedNotes(notes: Record<string, string>, locale: string): { locale: string; text: string } {
    return notes[locale] ? { locale, text: notes[locale] } : { locale: "en", text: notes.en ?? "" };
}

export type NoteGroup = "new" | "improved" | "fixed" | "highlights";

// Only English titles are listed: a translation's are already in its language
// and show as written. Releases published before the shared generator used
// GoReleaser's and the desktop script's titles; both map onto the current groups.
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
