// Light/dark appearance for the shell. The SPA owns the choice (the
// "pixivbiu.theme" UI preference, see frontend/src/lib/theme/color-mode.ts);
// the shell mirrors it into nativeTheme.themeSource so native surfaces —
// window background, macOS vibrancy / Win11 mica, caption buttons, and the
// startup/failure pages' prefers-color-scheme — match the renderer.
// Free of Electron value imports so tests can exercise it directly.

export const THEME_PREFERENCE_KEY = "pixivbiu.theme";

export type ThemeSource = "system" | "light" | "dark";

// themeSourceFromPreference maps a stored preference value to a
// nativeTheme.themeSource, treating anything unknown as "system".
export function themeSourceFromPreference(value: unknown): ThemeSource {
    return value === "light" || value === "dark" ? value : "system";
}
