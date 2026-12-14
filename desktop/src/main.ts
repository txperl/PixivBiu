import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, session, shell, type Tray } from "electron";
import { createCore } from "./core-process";
import type { CoreSupervisor, CoreFailure, CoreState } from "./core-supervisor";
import { installCoreProtocol, registerCoreScheme } from "./core-protocol";
import { installMenu } from "./menu";
import { captureOAuthCode } from "./oauth-window";
import {
    CORE_BASE_URL,
    failurePage,
    startingPage,
    desktopFailureAction,
    isAllowedExternalURL,
    isPixivOAuthLoginURL,
    isTrustedCoreURL,
    isTrustedIPCEvent,
} from "./security";
import {
    THEME_PREFERENCE_KEY,
    WINDOW_MATERIAL_PREFERENCE_KEY,
    themeSourceFromPreference,
    translucentFromPreference,
} from "./theme";
import { applyWindowTheme, chromeArgs, chromeOptions, trackWindowChrome, type WindowChromeState } from "./window-chrome";
import { PreferenceStore, TRAY_KEY } from "./preferences";
import { createTray, setTrayMenu, supportsTray, trayLocale } from "./tray";
import { restoreWindowState, trackWindowState } from "./window-state";

// Keep this in sync with electron-builder.yml::appId. NSIS assigns the same
// AUMID to shortcuts; Windows needs the running process to claim it before the
// first window opens so taskbar grouping, pinning, and notification icons use
// the packaged application identity.
const APP_ID = "moe.tls.pixivbiu";
if (process.platform === "win32") app.setAppUserModelId(APP_ID);

// Keep local development separate from the installed app and its auth state.
if (!app.isPackaged) {
    app.setName("PixivBiu Development");
    app.setPath("userData", path.join(app.getPath("appData"), "PixivBiu Development"));
}

// Apply Chromium's OS-level sandbox to every renderer, including any future
// BrowserWindow that might otherwise omit its per-window sandbox flag.
app.enableSandbox();

// One window, one core. A second launch focuses the existing window rather than
// starting a second sidecar against the same user-data dir.
const gotInstanceLock = app.requestSingleInstanceLock();
if (!gotInstanceLock) {
    app.quit();
}

registerCoreScheme();

let mainWindow: BrowserWindow | null = null;
let readWindowChrome: (() => WindowChromeState) | null = null;
let core: CoreSupervisor | null = null;
let failureURL: string | null = null;
let mainDocumentURL: string | null = null;
const SETTINGS_URL = CORE_BASE_URL + "settings";
// A one-shot route for the next SPA load (Settings opened without a live SPA).
let pendingURL: string | null = null;
let preferences: PreferenceStore | null = null;
let keepRunning = false;
let tray: Tray | null = null;
let quitting = false;
let quitReady = false;
let quitOperation: Promise<void> | null = null;
let cancelUpdateQuit: (() => void) | undefined;
let beginUpdateQuit: (() => void) | undefined;
let ordinaryQuitPending = false;

// Closing the window keeps the core running when there is a way back: the
// Dock on macOS, the tray on Windows. Otherwise closing the window quits.
const keepsCoreRunning = () => keepRunning && (process.platform === "darwin" || tray !== null);

// Every reopen path (Dock, tray, second launch) lands here. A new window also
// retries a core that failed while no window was open.
function openMainWindow(): void {
    if (quitting) return;
    if (!mainWindow) {
        createMainWindow();
        void core?.start();
        return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
}

// A mounted SPA navigates in place; otherwise the next SPA load opens Settings.
function openSettings(): void {
    if (quitting) return;
    const existing = mainWindow;
    pendingURL = SETTINGS_URL;
    openMainWindow();
    if (!existing || core?.state !== "ready") return;
    const contents = existing.webContents;
    const url = contents.getURL();
    if (contents.isLoadingMainFrame() || !isTrustedCoreURL(url)) {
        loadMainURL(takeEntryURL());
        return;
    }
    pendingURL = null;
    if (url !== SETTINGS_URL) contents.send("pixivbiu:open-settings");
}

function takeEntryURL(): string {
    const url = pendingURL ?? CORE_BASE_URL;
    pendingURL = null;
    return url;
}

const trayActions = { open: openMainWindow, openSettings };

// The tray exists exactly while keep-running is on and the app is not quitting.
function syncTray(): void {
    const wanted = keepRunning && !quitting;
    if (!wanted) {
        tray?.destroy();
        tray = null;
    } else if (!tray) {
        tray = createTray(TRAY_ICON, trayLocale(preferences?.read().PARAGLIDE_LOCALE), trayActions);
    }
}

function trySyncTray(): void {
    try {
        syncTray();
    } catch {
        console.warn("[desktop] Could not create the tray icon");
    }
}

const PRELOAD = path.join(__dirname, "preload.js");
const APP_ICON_NAME = process.platform === "win32" ? "icon.ico" : "icon.png";
const resource = (name: string) => app.isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(__dirname, "..", "build", name);
const APP_ICON = resource(APP_ICON_NAME);
const TRAY_ICON = process.platform === "darwin" ? resource("trayTemplate.png") : APP_ICON;

const failureMessages: Record<CoreFailure, string> = {
    start_failed: "The local service could not start. Check the logs, then try again.",
    incompatible_core: app.isPackaged
        ? "This desktop package includes an incompatible component. Please install a matching desktop release."
        : "The development core does not support the desktop lifecycle protocol. Rebuild the core with make dist, then try again.",
    startup_timeout: "The local service took too long to start. Check the logs, then try again.",
    core_exited: "The local service stopped unexpectedly. Your saved data is still available. Try again to reconnect.",
    stop_failed: "The local service could not be stopped. Check the logs before trying again.",
};

function loadMainURL(url: string): void {
    mainDocumentURL = url;
    void mainWindow?.loadURL(url).catch(() => {
        // A newer lifecycle state can supersede an in-flight navigation.
        // Browser/network error details may contain user URLs; keep them local.
        console.error("[desktop] Main document navigation did not complete");
    });
}

// The startup page shows the window material only when the SPA will.
function prefersTranslucentWindow(): boolean {
    return translucentFromPreference(preferences?.read()[WINDOW_MATERIAL_PREFERENCE_KEY]);
}

function showCoreState(state: CoreState, failure?: CoreFailure): void {
    if (!mainWindow || quitting) return;
    if (state === "failed") {
        failureURL = failurePage(failureMessages[failure ?? "start_failed"]);
        loadMainURL(failureURL);
    } else if (state === "starting") {
        failureURL = null;
        loadMainURL(startingPage({ translucent: prefersTranslucentWindow() }));
    } else if (state === "ready") {
        failureURL = null;
        // A settings restart keeps the SPA mounted: its existing REST/SSE
        // reconnect paths pick up the supervisor's new port through the proxy.
        if (!mainDocumentURL || !isTrustedCoreURL(mainDocumentURL)) loadMainURL(takeEntryURL());
    }
}

function resumeAfterFailedUpdate(): void {
    if (!quitReady) return;
    quitting = false;
    quitReady = false;
    core = createCore(showCoreState);
    trySyncTray();
    if (!mainWindow) createMainWindow();
    void core.start();
}

async function prepareQuit(): Promise<void> {
    if (quitReady) return;
    if (quitOperation) return quitOperation;
    // In the background mode the app disappears at once while the core drains;
    // otherwise the window stays available during cleanup.
    const background = keepsCoreRunning();
    quitting = true;
    syncTray();
    if (background) mainWindow?.hide();
    quitOperation = (async () => {
        await core?.stop();
        if (core?.state === "failed") throw new Error("The local service could not be stopped. Please try closing PixivBiu again.");
        quitReady = true;
    })().catch(error => {
        // Bring back a way to retry.
        quitting = false;
        trySyncTray();
        if (core?.state === "failed") showCoreState(core.state, core.failure);
        if (background) openMainWindow();
        throw error;
    }).finally(() => { quitOperation = null; });
    return quitOperation;
}

// Never initialize defaultSession: even an empty persistent cookie store can
// request the OS encryption key. Protocol, network and permissions share this session.
const mainSession = () => session.fromPartition("pixivbiu-main");

// Reopening from the Dock or tray shares the running core and existing IPC.
function createMainWindow(): void {
    const state = restoreWindowState();
    const win = new BrowserWindow({
        ...state.bounds,
        minWidth: 960,
        minHeight: 600,
        show: false,
        title: "PixivBiu",
        // Windows normally falls back to the executable icon; Linux does not
        // have an embedded executable icon, so setting this explicitly also
        // keeps development windows and less conventional WMs branded.
        ...(process.platform === "darwin" ? {} : { icon: APP_ICON }),
        ...chromeOptions(nativeTheme.shouldUseDarkColors),
        webPreferences: {
            session: mainSession(),
            preload: PRELOAD,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            devTools: !app.isPackaged,
            additionalArguments: chromeArgs(),
        },
    });
    mainWindow = win;
    readWindowChrome = trackWindowChrome(win);
    trackWindowState(win);
    if (state.isMaximized) win.maximize();

    // External links (target=_blank, "View on GitHub", etc.) open in the OS
    // browser; the window only ever hosts the custom-protocol SPA.
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (isAllowedExternalURL(url)) {
            void shell.openExternal(url);
        }
        return { action: "deny" };
    });

    // Page-initiated navigation is locked to the core origin. loadURL from the
    // main process (including the data: failure page) doesn't fire this event.
    win.webContents.on("will-navigate", (e, url) => {
        const action = desktopFailureAction(win.webContents.getURL(), failureURL, url);
        if (action) {
            e.preventDefault();
            if (action === "retry" && !quitting) void core?.start();
            if (action === "logs") void shell.openPath(app.getPath("logs"));
            return;
        }
        if (core?.port == null || !isTrustedCoreURL(url)) e.preventDefault();
    });

    win.once("ready-to-show", () => {
        if (!ordinaryQuitPending) win.show();
    });
    win.on("close", event => {
        // Keep a window available during cleanup when close also means quit.
        if (!keepsCoreRunning() && !quitReady) {
            event.preventDefault();
            if (!ordinaryQuitPending) app.quit();
        }
    });
    win.on("closed", () => {
        if (mainWindow === win) {
            mainWindow = null;
            readWindowChrome = null;
            mainDocumentURL = null;
            pendingURL = null;
        }
    });

    if (core?.state === "failed") showCoreState("failed", core.failure);
    else loadMainURL(core?.port != null ? takeEntryURL() : startingPage({ translucent: prefersTranslucentWindow() }));
}

// Spawn the core now instead of after app.whenReady(): it needs only child
// processes, sockets and app paths, all usable before Electron is ready, so
// its startup overlaps Electron's. Before a window exists, showCoreState
// ignores transitions; createMainWindow reads the current state.
if (gotInstanceLock) {
    core = createCore(showCoreState);
    void core.start();
    app.on("second-instance", () => void app.whenReady().then(openMainWindow));

    app.whenReady().then(async () => {
        if (quitting) return;
        installMenu({ openSettings });
        installCoreProtocol(mainSession(), () => core?.port ?? null);
        const store = new PreferenceStore(path.join(app.getPath("userData"), "ui-preferences.json"));
        preferences = store;
        const saved = store.read();
        keepRunning = supportsTray && saved[TRAY_KEY] !== "false";
        trySyncTray();
        // Follow the SPA's appearance preference natively (theme.ts), before
        // the first window is created so it opens in the right colors.
        nativeTheme.themeSource = themeSourceFromPreference(saved[THEME_PREFERENCE_KEY]);
        nativeTheme.on("updated", () => {
            if (mainWindow) applyWindowTheme(mainWindow, nativeTheme.shouldUseDarkColors);
        });
        ipcMain.handle("pixivbiu:window-chrome-read", (event) => {
            if (!isTrustedIPCEvent(event, mainWindow)) throw new Error("unauthorized_ipc");
            return readWindowChrome?.();
        });
        ipcMain.handle("pixivbiu:preferences-read", (event) => {
            if (!isTrustedIPCEvent(event, mainWindow)) throw new Error("unauthorized_ipc");
            return { ...store.read(), [TRAY_KEY]: String(keepsCoreRunning()) };
        });
        ipcMain.handle("pixivbiu:preferences-write", (event, key: unknown, value: unknown) => {
            if (!isTrustedIPCEvent(event, mainWindow)) throw new Error("unauthorized_ipc");
            if (key === TRAY_KEY) {
                if (quitting) throw new Error("quit_pending");
                if (!supportsTray || (value !== "true" && value !== "false")) throw new Error("invalid_preference");
                // The lifecycle change commits only once the tray matches it.
                const previous = keepRunning;
                keepRunning = value === "true";
                try {
                    syncTray();
                    store.write(key, value);
                } catch (error) {
                    keepRunning = previous;
                    trySyncTray();
                    throw error;
                }
                return;
            }
            store.write(key, value);
            if (tray && key === "PARAGLIDE_LOCALE" && typeof value === "string") setTrayMenu(tray, trayLocale(value), trayActions);
            if (key === THEME_PREFERENCE_KEY) nativeTheme.themeSource = themeSourceFromPreference(value);
        });

        // Renderer permission policy: deny everything except the clipboard
        // access the SPA actually uses (login paste, copy buttons), scoped to
        // the core origin.
        mainSession().setPermissionRequestHandler((webContents, permission, cb, details) => {
            const allowed = permission === "clipboard-read" || permission === "clipboard-sanitized-write";
            cb(
                allowed &&
                    !!core &&
                    webContents === mainWindow?.webContents &&
                    isTrustedCoreURL(details.requestingUrl),
            );
        });
        mainSession().setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
            const allowed = permission === "clipboard-read" || permission === "clipboard-sanitized-write";
            return (
                allowed &&
                !!core &&
                webContents === mainWindow?.webContents &&
                isTrustedCoreURL(requestingOrigin)
            );
        });

        // Automated Pixiv OAuth: validate the URL is the Pixiv host we expect,
        // then open the capture window and return the authorization code.
        ipcMain.handle("pixivbiu:oauth-capture", (event, loginUrl: unknown) => {
            if (!isTrustedIPCEvent(event, mainWindow)) throw new Error("unauthorized_ipc");
            if (typeof loginUrl !== "string" || !isPixivOAuthLoginURL(loginUrl)) {
                throw new Error("invalid_login_url");
            }
            return captureOAuthCode(loginUrl, mainWindow ?? undefined);
        });

        createMainWindow();
        // Loaded here rather than imported at the top: electron-updater and its
        // dependencies take ~100 ms to load, which used to delay spawning the core
        // and showing the window. Still synchronous with window creation, so its
        // IPC handlers exist before the renderer can send anything.
        const { initUpdater } = require("./updater") as typeof import("./updater");
        const updateLifecycle = initUpdater(() => mainWindow, prepareQuit, resumeAfterFailedUpdate);
        cancelUpdateQuit = updateLifecycle?.cancelQuit;
        beginUpdateQuit = updateLifecycle?.beginQuit;

        // macOS focuses visible windows itself; recreate or restore otherwise.
        app.on("activate", (_event, hasVisibleWindows) => {
            if (!hasVisibleWindows) openMainWindow();
        });
    });
}

app.on("window-all-closed", () => {
    if (!keepsCoreRunning()) app.quit();
});

// The core is a child tied to this app — never leave it orphaned.
app.on("before-quit", (event) => {
    beginUpdateQuit?.();
    if (quitReady || !gotInstanceLock) return;
    event.preventDefault();
    if (ordinaryQuitPending) return;
    ordinaryQuitPending = true;
    void prepareQuit().then(() => app.quit()).catch(error => {
        ordinaryQuitPending = false;
        cancelUpdateQuit?.();
        dialog.showErrorBox("PixivBiu could not close", String(error.message));
    });
});
