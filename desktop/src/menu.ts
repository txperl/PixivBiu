import { app, Menu, type MenuItemConstructorOptions } from "electron";

// installMenu sets the application menu.
//
// macOS: a minimal standard-roles menu — required for Cmd+C/V/X/A to work in
// text fields and to provide Cmd+W/H/M/Q, plus Settings… (Cmd+,), which opens
// the same page as the tray menu. DevTools entries are dev-only;
// Reload stays in production as a harmless recovery tool for the local SPA.
//
// Windows/Linux: packaged builds drop the default menu entirely (including
// its stock accelerators like Ctrl+Shift+I). Dev keeps Electron's default menu
// for reload/devtools.
export function installMenu({ openSettings }: { openSettings: () => void }): void {
    if (process.platform !== "darwin") {
        if (app.isPackaged) Menu.setApplicationMenu(null);
        return;
    }

    const viewItems: MenuItemConstructorOptions[] = [
        { role: "reload" },
        ...(app.isPackaged ? [] : [{ role: "forceReload" as const }, { role: "toggleDevTools" as const }]),
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
    ];

    Menu.setApplicationMenu(
        Menu.buildFromTemplate([
            {
                label: app.name,
                submenu: [
                    { role: "about" },
                    { type: "separator" },
                    { label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSettings },
                    { type: "separator" },
                    { role: "services" },
                    { type: "separator" },
                    { role: "hide" },
                    { role: "hideOthers" },
                    { role: "unhide" },
                    { type: "separator" },
                    { role: "quit" },
                ],
            },
            { role: "fileMenu" },
            { role: "editMenu" },
            { label: "View", submenu: viewItems },
            { role: "windowMenu" },
        ]),
    );
}
