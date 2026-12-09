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
import { THEME_PREFERENCE_KEY, themeSourceFromPreference } from "./theme";
import { applyWindowTheme, chromeArgs, chromeOptions, trackWindowChrome, type WindowChromeState } from "./window-chrome";
import { PreferenceStore, TRAY_KEY } from "./preferences";
import { createWindowsTray, setTrayMenu } from "./windows-tray";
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
let initialURL = CORE_BASE_URL;
let tray: Tray | null = null;
let createTray: (() => Tray) | undefined;
let quitting = false;
let quitReady = false;
let quitOperation: Promise<void> | null = null;
let cancelUpdateQuit: (() => void) | undefined;
let beginUpdateQuit: (() => void) | undefined;
let ordinaryQuitPending = false;

const keepsCoreRunning = () => process.platform === "darwin" || tray !== null;

function openMainWindow(): void {
    if (quitting) return;
    if (!mainWindow) {
        createMainWindow();
        return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
}

function openSettings(): void {
    if (quitting) return;
    initialURL = SETTINGS_URL;
    const existing = mainWindow;
    openMainWindow();
    if (!existing || core?.state !== "ready") return;
    const contents = existing.webContents;
    if (contents.getURL() === SETTINGS_URL) return;
    if (contents.isLoadingMainFrame() || !isTrustedCoreURL(contents.getURL())) loadMainURL(SETTINGS_URL);
    else contents.send("pixivbiu:open-settings");
}

const PRELOAD = path.join(__dirname, "preload.js");
const APP_ICON_NAME = process.platform === "win32" ? "icon.ico" : "icon.png";
const APP_ICON = app.isPackaged
    ? path.join(process.resourcesPath, APP_ICON_NAME)
    : path.join(__dirname, "..", "build", APP_ICON_NAME);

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

function showCoreState(state: CoreState, failure?: CoreFailure): void {
    if (!mainWindow || quitting) return;
    if (state === "failed") {
        failureURL = failurePage(failureMessages[failure ?? "start_failed"]);
        loadMainURL(failureURL);
    } else if (state === "starting") {
        failureURL = null;
        loadMainURL(startingPage());
    } else if (state === "ready") {
        failureURL = null;
        // A settings restart keeps the SPA mounted: its existing REST/SSE
        // reconnect paths pick up the supervisor's new port through the proxy.
        if (!mainDocumentURL || !isTrustedCoreURL(mainDocumentURL)) loadMainURL(initialURL);
    }
}

function resumeAfterFailedUpdate(): void {
    if (!quitReady) return;
    quitting = false;
    quitReady = false;
    core = createCore(showCoreState);
    if (!mainWindow) createMainWindow();
    void core.start();
}

async function prepareQuit(): Promise<void> {
    if (quitReady) return;
    if (quitOperation) return quitOperation;
    quitting = true;
    quitOperation = (async () => {
        await core?.stop();
        if (core?.state === "failed") throw new Error("The local service could not be stopped. Please try closing PixivBiu again.");
        quitReady = true;
    })().catch(error => {
        quitting = false;
        if (tray && !mainWindow) openMainWindow();
        else if (core?.state === "failed") showCoreState(core.state, core.failure);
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
            initialURL = CORE_BASE_URL;
        }
    });

    if (core?.state === "failed") showCoreState("failed", core.failure);
    else loadMainURL(core?.port != null ? initialURL : startingPage());
}

// Spawn the core now instead of after app.whenReady(): it needs only child
// processes, sockets and app paths, all usable before Electron is ready, so
// its startup overlaps Electron's. Before a window exists, showCoreState
// ignores transitions; createMainWindow reads the current state.
if (gotInstanceLock) {
    core = createCore(showCoreState);
    void core.start();

    app.whenReady().then(async () => {
        if (quitting) return;
        installMenu();
        installCoreProtocol(mainSession(), () => core?.port ?? null);
        const preferences = new PreferenceStore(path.join(app.getPath("userData"), "ui-preferences.json"));
        app.on("second-instance", openMainWindow);
        const saved = preferences.read();
        const makeWindowsTray = () => createWindowsTray(APP_ICON, preferences.read().PARAGLIDE_LOCALE ?? "en", openMainWindow, openSettings);
        createTray = makeWindowsTray;
        if (process.platform === "win32" && (saved[TRAY_KEY] ?? "true") === "true") {
            try {
                tray = makeWindowsTray();
            } catch {
                console.warn("[desktop] Could not restore Windows tray");
            }
        }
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
            return { ...preferences.read(), [TRAY_KEY]: String(tray !== null) };
        });
        ipcMain.handle("pixivbiu:preferences-write", (event, key: unknown, value: unknown) => {
            if (!isTrustedIPCEvent(event, mainWindow)) throw new Error("unauthorized_ipc");
            if (key === TRAY_KEY) {
                if (quitting) throw new Error("quit_pending");
                if (process.platform !== "win32" || (value !== "true" && value !== "false")) throw new Error("invalid_preference");
                const created = value === "true" && !tray ? makeWindowsTray() : null;
                try {
                    preferences.write(key, value);
                } catch (error) {
                    created?.destroy();
                    throw error;
                }
                if (created) tray = created;
                if (value === "false") {
                    tray?.destroy();
                    tray = null;
                }
                return;
            }
            preferences.write(key, value);
            if (tray && key === "PARAGLIDE_LOCALE" && typeof value === "string") setTrayMenu(tray, value, openMainWindow, openSettings);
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

        app.on("activate", () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                if (quitting) return;
                createMainWindow();
                void core?.start();
            }
        });
    });
}

// A live tray or the macOS Dock provides a way back to the running core.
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
    const hadTray = tray !== null;
    if (hadTray) {
        tray?.destroy();
        tray = null;
        mainWindow?.hide();
    }
    void prepareQuit().then(() => app.quit()).catch(error => {
        ordinaryQuitPending = false;
        cancelUpdateQuit?.();
        if (hadTray) {
            try { tray = createTray?.() ?? null; }
            catch { console.warn("[desktop] Could not restore Windows tray"); }
            openMainWindow();
        }
        dialog.showErrorBox("PixivBiu could not close", String(error.message));
    });
});
