import { app, Menu, nativeImage, Tray } from "electron";

export interface TrayActions {
    open(): void;
    openSettings(): void;
}

type Locale = "en" | "zh-CN" | "zh-TW" | "ja";

// Each platform's own wording: Windows tray menus "Exit"; macOS menus name the
// app on Quit and mark Settings with an ellipsis, like the app menu does.
const LABELS: Record<"win32" | "darwin", Record<Locale, [open: string, settings: string, quit: string]>> = {
    win32: {
        en: ["Open PixivBiu", "Settings", "Exit"],
        "zh-CN": ["打开 PixivBiu", "设置", "退出"],
        "zh-TW": ["開啟 PixivBiu", "設定", "結束"],
        ja: ["PixivBiu を開く", "設定", "終了"],
    },
    darwin: {
        en: ["Open PixivBiu", "Settings…", "Quit PixivBiu"],
        "zh-CN": ["打开 PixivBiu", "设置…", "退出 PixivBiu"],
        "zh-TW": ["開啟 PixivBiu", "設定…", "結束 PixivBiu"],
        ja: ["PixivBiu を開く", "設定…", "PixivBiu を終了"],
    },
};

export const supportsTray = process.platform === "win32" || process.platform === "darwin";

// Mirrors the SPA's navigator resolution (locale-provider.tsx) so the menu
// matches the UI before the SPA has saved a locale.
function toLocale(tag: string): Locale | null {
    const lower = tag.toLowerCase();
    if (/^zh-(tw|hant|hk|mo)/.test(lower)) return "zh-TW";
    if (lower.startsWith("zh")) return "zh-CN";
    if (lower.startsWith("ja")) return "ja";
    if (lower.startsWith("en")) return "en";
    return null;
}

export function trayLocale(saved: string | undefined): Locale {
    if (saved) return toLocale(saved) ?? "en";
    for (const tag of app.getPreferredSystemLanguages()) {
        const locale = toLocale(tag);
        if (locale) return locale;
    }
    return "en";
}

export function setTrayMenu(tray: Tray, locale: Locale, actions: TrayActions): void {
    const [open, settings, quit] = LABELS[process.platform === "darwin" ? "darwin" : "win32"][locale];
    tray.setContextMenu(Menu.buildFromTemplate([
        { label: open, click: actions.open },
        { type: "separator" },
        { label: settings, click: actions.openSettings },
        { label: quit, click: () => app.quit() },
    ]));
}

// Windows shows the colored app icon in the notification area. macOS uses a
// monochrome template image (the "Template" suffix) that follows the menu bar
// appearance; @2x is picked up beside it.
export function createTray(icon: string, locale: Locale, actions: TrayActions): Tray {
    const image = nativeImage.createFromPath(icon);
    if (image.isEmpty()) throw new Error("Tray icon is missing");
    const tray = new Tray(image);
    try {
        tray.setToolTip("PixivBiu");
        setTrayMenu(tray, locale, actions);
        // A macOS status item opens its menu on click; Windows opens the window
        // and keeps the menu on right-click.
        if (process.platform === "win32") {
            tray.on("click", actions.open);
            tray.on("double-click", actions.open);
        }
        return tray;
    } catch (error) {
        tray.destroy();
        throw error;
    }
}
