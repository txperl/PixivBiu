import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import vm from "node:vm";
import test from "node:test";

const require = createRequire(import.meta.url);
const { PreferenceStore } = require("../desktop/dist/preferences.js");

function loadWithElectron(file, electron, overrides = {}) {
    const filename = path.resolve(import.meta.dirname, "../desktop/dist", file);
    const localRequire = createRequire(filename);
    const exports = {};
    vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
        exports,
        require: (name) => name === "electron" ? electron : localRequire(name),
        console, setTimeout, clearTimeout, queueMicrotask, URL, Headers, Response, ReadableStream, AbortController,
        ...overrides,
    }, { filename });
    return exports;
}

test("UI preferences survive restart, reject arbitrary keys and retain last commit after failure", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixivbiu-preferences-"));
    try {
        const file = path.join(dir, "prefs.json");
        const store = new PreferenceStore(file);
        store.write("PARAGLIDE_LOCALE", "ja");
        store.write("pixivbiu.search.history.v1", '["猫"]');
        const snapshot = store.read();
        snapshot.PARAGLIDE_LOCALE = "en";
        assert.equal(new PreferenceStore(file).read().PARAGLIDE_LOCALE, "ja");
        for (const key of ["refresh_token", "../other", "__proto__", null]) {
            assert.throws(() => store.write(key, "value"), /invalid_preference/);
        }
        assert.throws(() => store.write("PARAGLIDE_LOCALE", {}), /invalid_preference/);
        assert.throws(() => store.write("PARAGLIDE_LOCALE", "x".repeat(65537)), /invalid_preference/);
        // Make the destination unreplaceable; both the prior file and memory survive.
        fs.renameSync(file, `${file}.saved`);
        fs.mkdirSync(file);
        assert.throws(() => store.write("PARAGLIDE_LOCALE", "en"), /preference_write_failed/);
        assert.equal(store.read().PARAGLIDE_LOCALE, "ja");
        assert.equal(new PreferenceStore(`${file}.saved`).read().PARAGLIDE_LOCALE, "ja");
        assert.equal(fs.readdirSync(dir).some(name => name.endsWith(".tmp")), false);
        fs.rmdirSync(file);
        fs.writeFileSync(file, "broken json");
        assert.deepEqual(new PreferenceStore(file).read(), {});
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("core protocol uses the supplied session and cancels upstream streams", async () => {
    let handler;
    let signal;
    const electron = { protocol: { handle: () => assert.fail("default protocol used") } };
    const { installCoreProtocol } = loadWithElectron("core-protocol.js", electron);
    const ses = {
        protocol: { handle: (_scheme, fn) => { handler = fn; } },
        fetch: async (url, init) => {
            assert.equal(url, "http://127.0.0.1:4001/api/v1/events");
            signal = init.signal;
            return new Response(new ReadableStream());
        },
    };
    installCoreProtocol(ses, () => 4001);
    const request = new Request("pixivbiu://core/api/v1/events");
    const response = await handler(request);
    assert.equal(signal.aborted, false);
    await response.body.cancel();
    assert.equal(signal.aborted, true);
    assert.equal((await handler(new Request("pixivbiu://evil/"))).status, 404);
});

test("core protocol sends images through its own pool and cancels them upstream", async () => {
    let handler;
    const electron = { protocol: { handle: () => assert.fail("default protocol used") } };
    const { installCoreProtocol } = loadWithElectron("core-protocol.js", electron);
    let closed;
    const upstreamClosed = new Promise((resolve) => { closed = resolve; });
    const seen = [];
    const server = http.createServer((req, res) => {
        seen.push(`${req.method} ${req.url} origin=${req.headers.origin ?? "-"}`);
        res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" });
        if (req.url.includes("hold")) {
            res.write("partial");
            res.on("close", closed);
            return;
        }
        res.end(req.method === "HEAD" ? undefined : "jpeg-bytes");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
        const ses = {
            protocol: { handle: (_scheme, fn) => { handler = fn; } },
            fetch: async (url) => assert.fail(`image went through ses.fetch: ${url}`),
        };
        installCoreProtocol(ses, () => server.address().port);
        const image = "pixivbiu://core/api/v1/proxy/img?url=https%3A%2F%2Fi.pximg.net%2Fa.jpg";

        const response = await handler(new Request(image, { headers: { Origin: "pixivbiu://core" } }));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), "jpeg-bytes");
        assert.equal(response.headers.get("content-type"), "image/jpeg");
        assert.match(response.headers.get("cache-control"), /immutable/);
        assert.ok(response.headers.get("content-security-policy"));
        assert.equal(response.headers.get("transfer-encoding"), null);
        assert.equal((await handler(new Request(image, { method: "HEAD" }))).body, null);

        const held = await handler(new Request(`${image}&hold=1`));
        const reader = held.body.getReader();
        assert.equal(new TextDecoder().decode((await reader.read()).value), "partial");
        await reader.cancel();
        // The core must see the client leave to cancel its fill.
        const timeout = new Promise((resolve) => setTimeout(() => resolve("still open"), 3000).unref());
        assert.equal(await Promise.race([upstreamClosed.then(() => "closed"), timeout]), "closed");
        assert.deepEqual(seen.map((s) => s.split("?")[0]), ["GET /api/v1/proxy/img", "HEAD /api/v1/proxy/img", "GET /api/v1/proxy/img"]);
        const stamp = await handler(new Request("pixivbiu://core/api/v1/comment-stamps/304/image"));
        assert.equal(await stamp.text(), "jpeg-bytes");
        assert.equal(seen.at(-1), "GET /api/v1/comment-stamps/304/image origin=-");
        const emoji = await handler(new Request("pixivbiu://core/api/v1/comment-emojis/304/image"));
        assert.equal(await emoji.text(), "jpeg-bytes");
        assert.equal(seen.at(-1), "GET /api/v1/comment-emojis/304/image origin=-");
        assert.ok(seen.every((s) => s.endsWith("origin=-")), "renderer Origin is stripped");
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
});

test("OAuth attempts isolate memory sessions and clean success, dismissal, load failure and timeout", async () => {
    const sessions = [];
    const windows = [];
    let timer;
    class Window extends EventEmitter {
        constructor(options) {
            super();
            this.options = options;
            this.webContents = new EventEmitter();
            this.webContents.setWindowOpenHandler = fn => { this.popup = fn; };
            windows.push(this);
        }
        loadURL() { return this.fail ? Promise.reject(new Error("load failed")) : Promise.resolve(); }
        isDestroyed() { return this.destroyed === true; }
        close() { this.destroy(); }
        destroy() { this.destroyed = true; this.emit("closed"); }
    }
    const electron = {
        app: { isPackaged: true }, BrowserWindow: Window,
        session: { fromPartition: (name, options) => {
            assert.equal(name.startsWith("persist:"), false);
            assert.equal(options.cache, false);
            const cleared = [];
            const ses = {
                name, cleared,
                setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
                webRequest: { onBeforeRequest(filter, fn) { ses.capture = filter === null ? null : fn; } },
            };
            for (const op of ["clearStorageData", "clearCache", "clearAuthCache", "closeAllConnections"]) {
                ses[op] = async () => { cleared.push(op); };
            }
            sessions.push(ses);
            return ses;
        } },
    };
    const { captureOAuthCode } = loadWithElectron("oauth-window.js", electron, {
        setTimeout: fn => { timer = fn; return 1; }, clearTimeout() {},
    });
    const login = "https://app-api.pixiv.net/web/v1/login";
    const first = captureOAuthCode(login);
    assert.equal(windows[0].popup().action, "deny");
    sessions[0].capture({ url: "https://app-api.pixiv.net/web/v1/users/auth/pixiv/callback?code=test" }, result => assert.equal(result.cancel, true));
    assert.equal(await first, "test");
    const second = captureOAuthCode(login);
    windows[1].close();
    await assert.rejects(second, /oauth_cancelled/);
    const third = captureOAuthCode(login);
    timer();
    await assert.rejects(third, /oauth_timeout/);
    Window.prototype.loadURL = () => Promise.reject(new Error("load failed"));
    await assert.rejects(captureOAuthCode(login), /load failed/);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(new Set(sessions.map(s => s.name)).size, 4);
    for (const ses of sessions) {
        assert.equal(ses.capture, null);
        assert.equal(ses.cleared.length, 4);
    }
    assert.equal(windows.every(w => w.isDestroyed()), true);
});

for (const updatePreparing of [false, true]) {
test('Windows window close waits for cleanup and cancels updates (already preparing: ' + updatePreparing + ')', async () => {
    const windows = [];
    let release;
    const barrier = new Promise(resolve => { release = resolve; });
    let stops = 0;
    let completedQuits = 0;
    let updateBarrier;
    let cancelledUpdate = false;
    const app = Object.assign(new EventEmitter(), {
        isPackaged: true, getPath: () => '/fixture', enableSandbox() {}, setAppUserModelId() {},
        requestSingleInstanceLock: () => true, whenReady: () => Promise.resolve(),
        quit() {
            const event = { prevented: false, preventDefault() { this.prevented = true; } };
            app.emit('before-quit', event);
            if (!event.prevented) completedQuits++;
        },
    });
    class Window extends EventEmitter {
        static getAllWindows() { return windows; }
        constructor() {
            super();
            windows.push(this);
            this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, getURL: () => this.url || '' });
        }
        loadURL(url) { this.url = url; return Promise.resolve(); }
        show() {}
        maximize() {}
    }
    let notify;
    const core = {
        state: 'ready', port: 4000,
        async start() { notify('ready'); },
        async stop() { if (!updatePreparing) assert.equal(cancelledUpdate, true, 'ordinary quit cancels pending updates before cleanup'); stops++; await barrier; this.state = 'stopped'; this.port = null; },
    };
    const ses = { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} };
    const electron = { app, BrowserWindow: Window, dialog: { showErrorBox: () => assert.fail('unexpected quit failure') },
        ipcMain: { handle() {} }, session: { fromPartition: () => ses }, shell: {},
        nativeTheme: { themeSource: 'system', shouldUseDarkColors: false, on() {} } };
    const filename = path.resolve(import.meta.dirname, '../desktop/dist/main.js');
    const localRequire = createRequire(filename);
    const modules = {
        './core-process': { createCore(fn) { notify = fn; return core; } },
        './core-protocol': { installCoreProtocol() {}, registerCoreScheme() {} },
        './menu': { installMenu() {} }, './oauth-window': { captureOAuthCode() {} },
        './updater': { initUpdater(_window, prepareQuit) { updateBarrier = prepareQuit; return { beginQuit() { cancelledUpdate = true; }, cancelQuit() {} }; } },
        './window-chrome': { chromeArgs: () => [], chromeOptions: () => ({}), applyWindowTheme() {}, trackWindowChrome: () => () => ({ fullscreen: false }) },
        './preferences': { PreferenceStore: class { read() { return { 'pixivbiu.theme': 'dark' }; } write() {} } },
        './window-state': { restoreWindowState: () => ({ bounds: {} }), trackWindowState() {} },
    };
    loadWithElectron('main.js', electron, {
        __dirname: path.dirname(filename), process: { platform: 'win32', resourcesPath: '/fixture' },
        require: name => name === 'electron' ? electron : modules[name] || localRequire(name),
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(electron.nativeTheme.themeSource, 'dark', 'saved appearance applies before the first window');
    const close = () => {
        const event = { prevented: false, preventDefault() { this.prevented = true; } };
        windows[0].emit('close', event);
        return event.prevented;
    };
    const priorUpdate = updatePreparing ? updateBarrier() : undefined;
    assert.equal(close(), true);
    assert.equal(close(), true);
    assert.equal(cancelledUpdate, true, 'closing during explicit preparation must cancel the pending install');
    const updaterAlsoQuitting = updateBarrier();
    assert.equal(stops, 1);
    assert.equal(completedQuits, 0);
    release();
    await priorUpdate;
    await updaterAlsoQuitting;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(completedQuits, 1);
    assert.equal(close(), false);
});
}

test('window chrome preserves native Linux frames and Windows caption controls across OS versions', () => {
    for (const [platform, release, frost] of [['linux', '6.8.0', false], ['win32', '10.0.19045', false], ['win32', '10.0.22621', true], ['darwin', '24.0.0', true]]) {
        const { chromeOptions, chromeArgs, shellPageChrome } = loadWithElectron('window-chrome.js', {}, {
            process: { platform }, require: name => name === 'node:os' ? { release: () => release } : require(name),
        });
        const options = chromeOptions();
        assert.equal(chromeArgs().includes('--pixivbiu-frost'), frost);
        assert.equal(chromeArgs().includes('--pixivbiu-frameless'), platform !== 'linux');
        assert.ok(shellPageChrome({ nativeBackdrop: true }).includes(`--shell-page-background: ${frost ? 'transparent' : '#fff8f6'}`));
        assert.match(shellPageChrome(), /--shell-page-background: #fff8f6/);
        if (platform === 'linux') {
            assert.equal(options.titleBarStyle, undefined);
            assert.equal(options.titleBarOverlay, undefined);
            assert.match(shellPageChrome(), /--chrome-height: 0px/);
        } else if (platform === 'win32') {
            assert.equal(options.titleBarStyle, 'hidden');
            assert.equal(options.titleBarOverlay.height, 36);
            assert.equal(options.backgroundMaterial, frost ? 'mica' : undefined);
            assert.match(shellPageChrome(), /titlebar-area-height/);
        } else {
            assert.equal(options.titleBarStyle, 'hiddenInset');
        }
    }
});

test('appearance preference is persisted and drives native chrome colors', () => {
    const { THEME_PREFERENCE_KEY, themeSourceFromPreference } = require('../desktop/dist/theme.js');
    assert.equal(THEME_PREFERENCE_KEY, 'pixivbiu.theme');
    for (const [value, source] of [['dark', 'dark'], ['light', 'light'], ['system', 'system'], ['bogus', 'system'], [undefined, 'system']]) {
        assert.equal(themeSourceFromPreference(value), source);
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixivbiu-theme-'));
    try {
        const file = path.join(dir, 'prefs.json');
        new PreferenceStore(file).write(THEME_PREFERENCE_KEY, 'dark');
        assert.equal(new PreferenceStore(file).read()[THEME_PREFERENCE_KEY], 'dark');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }

    for (const [platform, release, frost] of [['linux', '6.8.0', false], ['win32', '10.0.19045', false], ['win32', '10.0.22621', true], ['darwin', '24.0.0', true]]) {
        const { chromeOptions, applyWindowTheme, shellPageChrome } = loadWithElectron('window-chrome.js', {}, {
            process: { platform }, require: name => name === 'node:os' ? { release: () => release } : require(name),
        });
        const dark = chromeOptions(true);
        if (!frost) assert.equal(dark.backgroundColor, '#1a110f');
        if (platform === 'win32') assert.equal(dark.titleBarOverlay.symbolColor, '#f1dfdb');
        // Solid shell pages switch background with the native scheme; frost stays transparent.
        assert.equal(shellPageChrome({ nativeBackdrop: true }).includes('--shell-page-background: #1a110f'), !frost);
        assert.match(shellPageChrome(), /prefers-color-scheme: dark[\s\S]*--shell-page-background: #1a110f/);

        const calls = [];
        const win = { setBackgroundColor: c => calls.push(['bg', c]), setTitleBarOverlay: o => calls.push(['overlay', o.symbolColor, o.color]) };
        applyWindowTheme(win, true);
        if (platform === 'darwin') assert.deepEqual(calls, []);
        if (platform === 'linux') assert.deepEqual(calls, [['bg', '#1a110f']]);
        if (platform === 'win32') {
            assert.deepEqual(calls[0], ['overlay', '#f1dfdb', frost ? '#00000000' : '#1a110f']);
            assert.equal(calls.some(([kind]) => kind === 'bg'), !frost);
        }
    }
});

test('chrome state handles nested native/HTML fullscreen and page reloads without collapsing maximize', () => {
    const { trackWindowChrome } = require('../desktop/dist/window-chrome.js');
    let fullscreen = false;
    const sent = [];
    const win = Object.assign(new EventEmitter(), {
        isFullScreen: () => fullscreen,
        webContents: Object.assign(new EventEmitter(), { send: (channel, state) => sent.push([channel, state]) }),
    });
    const read = trackWindowChrome(win);
    assert.deepEqual(read(), { fullscreen: false });
    win.emit('maximize');
    assert.deepEqual(read(), { fullscreen: false });
    fullscreen = true;
    win.emit('enter-full-screen');
    win.webContents.emit('enter-html-full-screen');
    fullscreen = false;
    win.emit('leave-full-screen');
    assert.deepEqual(read(), { fullscreen: true });
    win.webContents.emit('leave-html-full-screen');
    win.webContents.emit('did-finish-load');
    assert.deepEqual(sent.map(([, state]) => state.fullscreen), [true, true, true, false, false]);
    assert.equal(sent.every(([channel]) => channel === 'pixivbiu:window-chrome-state'), true);
});

test('sandboxed chrome bridge forwards only state and removes subscription listeners', async () => {
    const ipc = Object.assign(new EventEmitter(), {
        invoke: async channel => {
            assert.equal(channel, 'pixivbiu:window-chrome-read');
            return { fullscreen: false };
        },
    });
    let bridge;
    const attributes = new Map();
    const location = { protocol: 'pixivbiu:' };
    loadWithElectron('preload.js', {
        ipcRenderer: ipc,
        contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
    }, {
        process: { platform: 'win32', arch: 'x64', argv: ['--pixivbiu-frameless'] },
        location, document: { documentElement: { toggleAttribute: (name, value) => attributes.set(name, value) } },
    });
    assert.equal((await bridge.windowChrome.read()).fullscreen, false);
    const received = [];
    const unsubscribe = bridge.windowChrome.onState(state => received.push(state.fullscreen));
    ipc.emit('pixivbiu:window-chrome-state', {}, { fullscreen: true });
    assert.deepEqual(received, [true]);
    assert.equal(attributes.size, 0, 'core documents own their frontend state');
    unsubscribe();
    location.protocol = 'data:';
    ipc.emit('pixivbiu:window-chrome-state', {}, { fullscreen: false });
    assert.deepEqual(received, [true]);
    assert.equal(attributes.get('data-window-fullscreen'), false, 'authored data documents follow notifications');
});
