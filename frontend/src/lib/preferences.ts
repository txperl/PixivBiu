import type {} from "./desktop";

// Mirror the shell's explicit allowlist. localStorage remains the synchronous
// working copy (and the persistent store in browsers); desktop hydrates it
// before importing App so module-level readers and Paraglide see saved values.
const KEYS = [
    "PARAGLIDE_LOCALE",
    "pixivbiu.general-filters",
    "pixivbiu.search.history.v1",
    "pixivbiu.activity-bar",
    "pixivbiu.theme",
] as const;

export async function restoreDesktopPreferences(): Promise<void> {
    const bridge = window.pixivbiu;
    if (!bridge) return;
    try {
        const values = await bridge.preferences.read();
        for (const key of KEYS) {
            const value = values[key];
            if (typeof value === "string") window.localStorage.setItem(key, value);
        }
    } catch {
        console.warn("Could not restore desktop UI preferences");
    }
}

// writePreference stores a UI preference. The returned promise settles once
// the desktop shell has it (immediately in browsers) and never rejects, so
// callers may ignore it; the theme reveal waits on it because the shell moves
// the native window material when the theme preference lands (theme.ts).
export function writePreference(key: string, value: string): Promise<void> {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // Browser privacy policy or quota can make localStorage unavailable.
    }
    const bridge = window.pixivbiu;
    if (!bridge) return Promise.resolve();
    return bridge.preferences.write(key, value).catch(() => {
        console.warn("Could not save desktop UI preference");
    });
}
