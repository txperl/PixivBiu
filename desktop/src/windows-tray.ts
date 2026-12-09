import { app, Menu, Tray } from "electron";

function menuLabels(locale: string) {
    switch (locale) {
        case "zh-CN": return ["打开 PixivBiu", "设置", "退出"];
        case "zh-TW": return ["開啟 PixivBiu", "設定", "結束"];
        case "ja": return ["PixivBiu を開く", "設定", "終了"];
        default: return ["Open PixivBiu", "Settings", "Exit"];
    }
}

export function setTrayMenu(tray: Tray, locale: string, open: () => void, openSettings: () => void): void {
    const [show, settings, quit] = menuLabels(locale);
    tray.setContextMenu(Menu.buildFromTemplate([
        { label: show, click: open },
        { type: "separator" },
        { label: settings, click: openSettings },
        { label: quit, click: () => app.quit() },
    ]));
}

export function createWindowsTray(icon: string, locale: string, open: () => void, openSettings: () => void): Tray {
    const tray = new Tray(icon);
    try {
        tray.setToolTip("PixivBiu");
        setTrayMenu(tray, locale, open, openSettings);
        tray.on("click", open);
        tray.on("double-click", open);
        return tray;
    } catch (error) {
        tray.destroy();
        throw error;
    }
}
