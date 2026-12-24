// Run with desktop's Electron binary. Uses only a synthetic local server and a
// temporary profile; never starts the core or reads real account/keychain data.
const { app, BrowserWindow, ipcMain, session } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { registerCoreScheme, installCoreProtocol } = require("../desktop/dist/core-protocol");
const { PreferenceStore } = require("../desktop/dist/preferences");
const { isTrustedIPCEvent } = require("../desktop/dist/security");
const ts = require("../frontend/node_modules/typescript");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixivbiu-session-smoke-"));
app.setPath("userData", dir);
app.enableSandbox();
registerCoreScheme();
const sessions = [];
app.on("session-created", ses => sessions.push(ses));
app.on("window-all-closed", () => {});
const timeout = setTimeout(() => { console.error("Native session smoke timed out"); app.exit(1); }, 30000);
let server;
let win;
const held = [];
let onImage;

app.whenReady().then(async () => {
    const ses = session.fromPartition("pixivbiu-main");
    assert.equal(ses.isPersistent(), false);
    const store = new PreferenceStore(path.join(dir, "ui-preferences.json"));
    store.write("PARAGLIDE_LOCALE", "ja");
    const modules = new Map(["preferences", "desktop"].map(name => {
        const source = fs.readFileSync(path.join(__dirname, `../frontend/src/lib/${name}.ts`), "utf8");
        return [`/${name}`, ts.transpileModule(source, {
            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        }).outputText];
    }));
    modules.set("/adapter.js", 'import * as preferences from "/preferences"; window.preferences = preferences;');
    server = http.createServer((req, res) => {
        if (req.url.startsWith("/api/v1/proxy/img")) {
            res.writeHead(200, { "Content-Type": "image/jpeg" });
            res.write("partial");
            if (req.url.includes("abort")) setTimeout(() => res.destroy(), 100); // core aborting mid-stream
            else {
                held.push(res);
                onImage?.(res);
            }
        } else if (req.url === "/api/v1/health") {
            res.setHeader("Content-Type", "application/json");
            res.end('{"status":"ok"}');
        } else if (modules.has(req.url)) {
            res.setHeader("Content-Type", "application/javascript");
            res.end(modules.get(req.url));
        } else {
            res.setHeader("Content-Type", "text/html");
            res.end('<!doctype html><script type="module" src="/adapter.js"></script>Session smoke fixture');
        }
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    installCoreProtocol(ses, () => server.address().port);
    ipcMain.handle("pixivbiu:preferences-read", event => {
        assert.equal(isTrustedIPCEvent(event, win), true);
        return store.read();
    });
    ipcMain.handle("pixivbiu:preferences-write", (event, key, value) => {
        assert.equal(isTrustedIPCEvent(event, win), true);
        store.write(key, value);
    });
    const open = async () => {
        win = new BrowserWindow({ show: false, webPreferences: {
            session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false,
            preload: path.join(__dirname, "../desktop/dist/preload.js"),
        } });
        await win.loadURL("pixivbiu://core/");
    };
    await open();
    assert.equal(await win.webContents.executeJavaScript(`(async () => {
        await preferences.restoreDesktopPreferences();
        return localStorage.getItem("PARAGLIDE_LOCALE");
    })()`), "ja");
    await win.webContents.executeJavaScript(`preferences.writePreference("PARAGLIDE_LOCALE", "zh-CN")`);
    // An ordered read acts as an IPC barrier after the adapter's async write.
    assert.equal(await win.webContents.executeJavaScript(`window.pixivbiu.preferences.read().then(v => v.PARAGLIDE_LOCALE)`), "zh-CN");
    assert.equal(new PreferenceStore(path.join(dir, "ui-preferences.json")).read().PARAGLIDE_LOCALE, "zh-CN");
    await win.webContents.executeJavaScript(`localStorage.clear()`);
    win.destroy();
    await open();
    assert.equal(await win.webContents.executeJavaScript(`preferences.restoreDesktopPreferences().then(() => localStorage.getItem("PARAGLIDE_LOCALE"))`), "zh-CN");
    assert.equal(sessions.every(s => !s.isPersistent()), true);

    // Images use their own pool: more than Chromium's 6 per-host connections
    // stay open at once, and an API call still completes while they are held.
    await win.webContents.executeJavaScript(`window.heldImages = Array.from({ length: 10 }, (_, i) =>
        fetch("/api/v1/proxy/img?url=x&i=" + i).then(r => r.text())); true`);
    for (const start = Date.now(); held.length < 10; await new Promise(r => setTimeout(r, 20))) {
        assert.ok(Date.now() - start < 5000, `only ${held.length} image requests reached the core`);
    }
    assert.equal(await win.webContents.executeJavaScript(`Promise.race([
        fetch("/api/v1/health").then(r => r.json()).then(j => j.status),
        new Promise(r => setTimeout(() => r("queued behind images"), 3000)),
    ])`), "ok");
    // A renderer that drops an image mid-download must close the core request,
    // or the core keeps fetching images the user scrolled past.
    const dropped = new Promise(resolve => { onImage = res => res.once("close", resolve); });
    await win.webContents.executeJavaScript(`(() => { const c = new AbortController();
        fetch("/api/v1/proxy/img?url=x&drop=1", { signal: c.signal }).then(r => r.body.getReader().read()).then(() => c.abort()).catch(() => {});
        return true; })()`);
    assert.equal(await Promise.race([dropped.then(() => "closed"), new Promise(r => setTimeout(() => r("still open"), 3000))]), "closed");
    for (const res of held) res.end("-rest");
    assert.deepEqual(await win.webContents.executeJavaScript(`Promise.all(window.heldImages)`), Array(10).fill("partial-rest"));
    // A stream the core aborts must fail in the renderer, not end as a short image.
    assert.equal(await win.webContents.executeJavaScript(`fetch("/api/v1/proxy/img?url=x&abort=1").then(r =>
        r.status === 200 ? r.text().then(() => "ended cleanly", () => "failed") : "status " + r.status)`), "failed");
    console.log("Native smoke passed: memory-only sessions, protocol proxy, image pool, sandboxed preload, preference commit and window recreation");
}).catch(error => {
    console.error(error);
    process.exitCode = 1;
}).finally(async () => {
    clearTimeout(timeout);
    if (win && !win.isDestroyed()) win.destroy();
    for (const res of held) res.destroy();
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
    app.exit(process.exitCode || 0);
});
