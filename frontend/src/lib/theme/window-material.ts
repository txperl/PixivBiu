import { useSyncExternalStore } from "react";
import { writePreference } from "@/lib/preferences";

// The window material: whether the desktop shell's native material (macOS
// vibrancy, Win11 mica) shows through the sidebars. Like light/dark
// (color-mode.ts), a local UI preference; translucent by default. The shell
// reports whether the OS can draw the material (platform.frost); <html
// data-frost> marks that it is showing, which styles/desktop.css, the frost:
// variant and the theme transitions read. The OS "reduce transparency"
// setting makes it solid too. Solid takes the same opaque surfaces as a
// browser, covering the material, which the window keeps.
export type WindowMaterial = "translucent" | "solid";

export const WINDOW_MATERIAL_KEY = "pixivbiu.window-material";

const REDUCED_QUERY = "(prefers-reduced-transparency: reduce)";

function readPreference(): WindowMaterial {
    try {
        return window.localStorage.getItem(WINDOW_MATERIAL_KEY) === "solid" ? "solid" : "translucent";
    } catch {
        return "translucent";
    }
}

let current: WindowMaterial | null = null;
let watching = false;
const listeners = new Set<() => void>();

export function windowMaterialSupported(): boolean {
    return window.pixivbiu?.platform.frost === true;
}

function apply(): void {
    if (!windowMaterialSupported()) return;
    const reduced = window.matchMedia?.(REDUCED_QUERY).matches ?? false;
    document.documentElement.toggleAttribute("data-frost", current !== "solid" && !reduced);
}

// initWindowMaterial re-reads the stored preference and marks <html>. Call
// before first paint, and again once desktop preferences are restored.
// Idempotent.
export function initWindowMaterial(): void {
    const next = readPreference();
    const changed = current !== null && current !== next;
    current = next;
    apply();
    if (changed) for (const listener of listeners) listener();
    if (watching || !windowMaterialSupported()) return;
    watching = true;
    window.matchMedia?.(REDUCED_QUERY).addEventListener("change", apply);
}

export function setWindowMaterial(next: WindowMaterial): void {
    if (current === next) return;
    current = next;
    apply();
    for (const listener of listeners) listener();
    void writePreference(WINDOW_MATERIAL_KEY, next);
}

function getWindowMaterial(): WindowMaterial {
    if (current === null) current = readPreference();
    return current;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

// useWindowMaterial returns the preference, not whether the material shows.
export function useWindowMaterial(): WindowMaterial {
    return useSyncExternalStore(subscribe, getWindowMaterial);
}
