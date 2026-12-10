import os from "node:os";
import type { BrowserWindow, BrowserWindowConstructorOptions } from "electron";

// Per-platform window chrome: frameless title bars and frosted (translucent)
// backdrops. The SPA learns what the shell actually did via the
// --pixivbiu-frameless / --pixivbiu-frost args (see preload.ts), selecting
// matching layout and backdrop treatments when supported by the bundled SPA.

// Fallbacks matching the SPA's pre-JS surface tokens for each scheme
// (frontend/src/styles/material-you.css --md-sys-color-surface / on-surface).
// The shell pages below take the rest of their colours from the same scheme
// (seed #C8553D): on-surface-variant, outline-variant and primary.
const SOLID_BG = { light: "#fff8f6", dark: "#1a110f" } as const;
const WCO_SYMBOL = { light: "#231917", dark: "#f1dfdb" } as const;
const TRANSPARENT = "#00000000";

type Scheme = keyof typeof SOLID_BG;
const schemeOf = (dark: boolean): Scheme => (dark ? "dark" : "light");

// Height of the Windows caption-button overlay; the SPA's title bar uses
// env(titlebar-area-height) with a fallback that must match this value.
export const WCO_HEIGHT = 36;

export interface WindowChromeState {
    fullscreen: boolean;
}

// Read-only state: geometry remains Chromium's responsibility (WCO CSS env).
// Native and HTML fullscreen have separate lifetimes; either hides our chrome.
export function trackWindowChrome(win: BrowserWindow): () => WindowChromeState {
    let htmlFullscreen = false;
    const read = (): WindowChromeState => ({ fullscreen: win.isFullScreen() || htmlFullscreen });
    const publish = () => win.webContents.send("pixivbiu:window-chrome-state", read());
    win.on("enter-full-screen", publish);
    win.on("leave-full-screen", publish);
    win.webContents.on("enter-html-full-screen", () => {
        htmlFullscreen = true;
        publish();
    });
    win.webContents.on("leave-html-full-screen", () => {
        htmlFullscreen = false;
        publish();
    });
    win.webContents.on("did-finish-load", publish);
    return read;
}

// Mica requires Win11 22H2+ (build 22621, DWMWA_SYSTEMBACKDROP_TYPE).
function win32Build(): number {
    return Number(os.release().split(".")[2] ?? 0);
}

// frostCapable reports whether the OS can render a translucent window backdrop
// (macOS vibrancy, Win11 mica). Linux keeps a solid native-framed window —
// frameless/transparent windows are unreliable across compositors.
export function frostCapable(): boolean {
    if (process.platform === "darwin") return true;
    if (process.platform === "win32") return win32Build() >= 22621;
    return false;
}

export function framelessChrome(): boolean {
    return process.platform === "darwin" || process.platform === "win32";
}

// chromeOptions returns the window's chrome for the current platform. `dark`
// is nativeTheme.shouldUseDarkColors; it picks the solid fallback colors
// (frosted materials follow nativeTheme on their own).
export function chromeOptions(dark = false): BrowserWindowConstructorOptions {
    const scheme = schemeOf(dark);
    if (process.platform === "darwin") {
        return {
            titleBarStyle: "hiddenInset",
            // Lights sit inside the sidebar's top inset; the SPA pads the
            // sidebar by 44px to clear them.
            trafficLightPosition: { x: 18, y: 16 },
            // Finder/Notes source-list material; tracks light/dark and window
            // focus automatically. backgroundColor must be fully transparent
            // for the material to show (and it kills the first-paint flash).
            vibrancy: "sidebar",
            backgroundColor: TRANSPARENT,
        };
    }
    if (process.platform === "win32") {
        const frost = frostCapable();
        return {
            titleBarStyle: "hidden",
            titleBarOverlay: { ...captionOverlay(scheme, frost), height: WCO_HEIGHT },
            ...(frost
                ? { backgroundMaterial: "mica" as const, backgroundColor: TRANSPARENT }
                : { backgroundColor: SOLID_BG[scheme] }),
        };
    }
    return { backgroundColor: SOLID_BG[scheme] };
}

// Caption buttons float over the frost; solid surface color when mica is
// unavailable. Symbols follow the scheme either way.
function captionOverlay(scheme: Scheme, frost: boolean): { color: string; symbolColor: string } {
    return { color: frost ? TRANSPARENT : SOLID_BG[scheme], symbolColor: WCO_SYMBOL[scheme] };
}

// applyWindowTheme re-colors an existing window's solid chrome after a
// nativeTheme change. Translucent windows only need the caption symbols:
// the native material itself tracks nativeTheme.
export function applyWindowTheme(win: BrowserWindow, dark: boolean): void {
    const scheme = schemeOf(dark);
    const frost = frostCapable();
    if (process.platform === "win32") {
        win.setTitleBarOverlay({ ...captionOverlay(scheme, frost), height: WCO_HEIGHT });
        if (!frost) win.setBackgroundColor(SOLID_BG[scheme]);
        return;
    }
    if (process.platform !== "darwin") win.setBackgroundColor(SOLID_BG[scheme]);
}

// chromeArgs are appended to the renderer's argv so the preload bridge can
// report the shell's actual chrome to the SPA (frontend/src/lib/desktop.ts).
export function chromeArgs(): string[] {
    return [
        ...(framelessChrome() ? ["--pixivbiu-frameless"] : []),
        ...(frostCapable() ? ["--pixivbiu-frost"] : []),
    ];
}

// Startup/failure documents load before the SPA. Give them the same reserved
// strip without granting these data documents access to core-origin IPC.
export function shellPageChrome({ nativeBackdrop = false }: { nativeBackdrop?: boolean } = {}): string {
    const height = process.platform === "win32" ? WCO_HEIGHT : process.platform === "darwin" ? 44 : 0;
    const frost = nativeBackdrop && frostCapable();
    return `<style>
        :root {
            --chrome-height: ${height}px;
            --shell-page-background: ${frost ? "transparent" : SOLID_BG.light};
            --shell-page-foreground: ${WCO_SYMBOL.light};
            --shell-page-muted: #534340;
            --shell-page-matrix-base: #d8c2bd;
            --shell-page-accent: #904b3c;
            color-scheme: light dark;
            background: transparent;
        }
        /* prefers-color-scheme follows nativeTheme.themeSource, which the
           shell sets from the SPA's appearance preference (theme.ts). */
        @media (prefers-color-scheme: dark) {
            :root {
                ${frost ? "" : `--shell-page-background: ${SOLID_BG.dark};`}
                --shell-page-foreground: ${WCO_SYMBOL.dark};
                --shell-page-muted: #d8c2bd;
                --shell-page-matrix-base: #534340;
                --shell-page-accent: #ffb4a4;
            }
        }
        @media (forced-colors: active) {
            :root { --shell-page-background: Canvas; }
        }
        ${process.platform === "win32" ? `:root { --chrome-height: max(${WCO_HEIGHT}px, calc(env(titlebar-area-y, 0px) + env(titlebar-area-height, ${WCO_HEIGHT}px))); }` : ""}
        :root[data-window-fullscreen] { --chrome-height: 0px; }
        body { margin: 0; font: 14px/1.6 system-ui,sans-serif; background: var(--shell-page-background); color: var(--shell-page-foreground); }
        .window-titlebar { height: var(--chrome-height); overflow: hidden; app-region: drag; -webkit-app-region: drag; user-select: none; }
        .window-titlebar span { display: block; box-sizing: border-box; margin-left: env(titlebar-area-x, 0px); width: env(titlebar-area-width, 0px); padding: 0 16px; overflow: hidden; white-space: nowrap; font-size: 12px; line-height: var(--chrome-height); opacity: .6; }
        main { padding: 3rem; }
        a { color: var(--shell-page-accent); app-region: no-drag; -webkit-app-region: no-drag; }
    </style>`;
}
