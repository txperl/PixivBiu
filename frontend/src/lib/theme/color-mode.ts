import { useSyncExternalStore } from "react";
import { writePreference } from "@/lib/preferences";

// Light/dark appearance. The preference is a local UI choice (localStorage,
// mirrored by the desktop shell), not a backend setting, so it applies before
// login and per device. `system` follows prefers-color-scheme live.
//
// public/theme-init.js applies the same rules before first paint; keep the
// key, values, and class/colorScheme handling in sync with it.
export type ColorModePreference = "system" | "light" | "dark";
export type ColorMode = "light" | "dark";

export const COLOR_MODE_KEY = "pixivbiu.theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function isPreference(value: unknown): value is ColorModePreference {
    return value === "system" || value === "light" || value === "dark";
}

function readPreference(): ColorModePreference {
    try {
        const stored = window.localStorage.getItem(COLOR_MODE_KEY);
        return isPreference(stored) ? stored : "system";
    } catch {
        return "system";
    }
}

function systemMode(): ColorMode {
    return window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

// whenSystemMode settles once prefers-color-scheme resolves to `mode`, or
// after `timeoutMs`. On desktop the shell drives prefers-color-scheme from
// the stored theme (nativeTheme.themeSource, desktop/src/theme.ts), so this
// is when the native window material has taken the new appearance.
export function whenSystemMode(mode: ColorMode, timeoutMs: number): Promise<void> {
    const query = window.matchMedia?.(DARK_QUERY);
    if (!query || query.matches === (mode === "dark")) return Promise.resolve();
    return new Promise((resolve) => {
        const done = () => {
            window.clearTimeout(timer);
            query.removeEventListener("change", onChange);
            resolve();
        };
        const onChange = () => {
            if (query.matches === (mode === "dark")) done();
        };
        const timer = window.setTimeout(done, timeoutMs);
        query.addEventListener("change", onChange);
    });
}

export interface ColorModeState {
    preference: ColorModePreference;
    mode: ColorMode;
}

let snapshot: ColorModeState | null = null;
const listeners = new Set<() => void>();

function compute(preference: ColorModePreference): ColorModeState {
    return { preference, mode: preference === "system" ? systemMode() : preference };
}

function apply(next: ColorModeState): void {
    const root = document.documentElement;
    root.classList.toggle("dark", next.mode === "dark");
    // Native scrollbars, form controls and the canvas follow the page.
    root.style.colorScheme = next.mode;
    const changed = snapshot?.preference !== next.preference || snapshot?.mode !== next.mode;
    snapshot = next;
    if (changed) for (const listener of listeners) listener();
}

let watchingSystem = false;

// initColorMode re-reads the stored preference, applies it, and starts
// following OS appearance changes for `system`. Call at startup after desktop
// preferences are restored (they may differ from the value theme-init.js saw
// in localStorage). Idempotent.
export function initColorMode(): void {
    apply(compute(readPreference()));
    if (!watchingSystem) {
        watchingSystem = true;
        window.matchMedia?.(DARK_QUERY).addEventListener("change", () => {
            if (snapshot?.preference === "system") apply(compute("system"));
        });
    }
}

export function setColorModePreference(preference: ColorModePreference): void {
    void persistColorModePreference(preference);
    applyColorModePreference(preference);
}

// The two halves of setColorModePreference, for the theme reveal: apply
// re-colors the page; persist stores the choice, and on desktop that is what
// switches the native window material (desktop/src/theme.ts), so the reveal
// persists only after it has played.
export function applyColorModePreference(preference: ColorModePreference): void {
    apply(compute(preference));
}

export function persistColorModePreference(preference: ColorModePreference): Promise<void> {
    return writePreference(COLOR_MODE_KEY, preference);
}

// getColorMode is the current preference and the mode it resolves to.
export function getColorMode(): ColorModeState {
    if (!snapshot) initColorMode();
    return snapshot as ColorModeState;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

// useColorMode exposes the stored preference and the resolved mode.
export function useColorMode(): ColorModeState & { setPreference: (preference: ColorModePreference) => void } {
    const current = useSyncExternalStore(subscribe, getColorMode);
    return { ...current, setPreference: setColorModePreference };
}
