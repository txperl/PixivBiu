import { useSyncExternalStore } from "react";
import { writePreference } from "@/lib/preferences";
import { DEFAULT_SEED_COLOR, setColorScheme } from "./dynamic-color";

// The Material You seed colour. Like light/dark (color-mode.ts), it is a local
// UI preference (localStorage, mirrored by the desktop shell), not a backend
// setting, so it applies before login and per device.
export const SEED_COLOR_KEY = "pixivbiu.seed-color";

// The choices: terracotta, then traditional Japanese colours around the hue
// wheel, each far enough from its neighbours to make a distinct scheme.
export const SEED_COLORS = [
    { id: "terracotta", hex: DEFAULT_SEED_COLOR },
    { id: "amber", hex: "#F8B500" }, // 山吹色
    { id: "pine", hex: "#316745" }, // 千歳緑
    { id: "teal", hex: "#478384" }, // 青碧
    { id: "lapis", hex: "#1E50A2" }, // 瑠璃色
    { id: "aster", hex: "#867BA9" }, // 紫苑色
    { id: "azalea", hex: "#F2558F" }, // 躑躅色, the brand pink
] as const;

export type SeedColorId = (typeof SEED_COLORS)[number]["id"];

const HEX = /^#[0-9A-F]{6}$/;

function readSeedColor(): string {
    try {
        const stored = window.localStorage.getItem(SEED_COLOR_KEY)?.toUpperCase();
        return stored && HEX.test(stored) ? stored : DEFAULT_SEED_COLOR;
    } catch {
        return DEFAULT_SEED_COLOR;
    }
}

let current: string | null = null;
const listeners = new Set<() => void>();

function apply(hex: string): void {
    setColorScheme(hex);
    if (current === hex) return;
    current = hex;
    for (const listener of listeners) listener();
}

// initSeedColor re-reads the stored seed and generates its scheme. Call at
// startup after desktop preferences are restored. Idempotent.
export function initSeedColor(): void {
    apply(readSeedColor());
}

export function setSeedColor(hex: string): void {
    apply(hex);
    void writePreference(SEED_COLOR_KEY, hex);
}

export function getSeedColor(): string {
    if (current === null) initSeedColor();
    return current as string;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useSeedColor(): string {
    return useSyncExternalStore(subscribe, getSeedColor);
}
