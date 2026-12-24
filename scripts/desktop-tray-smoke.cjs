// Run with Windows or macOS Electron after building desktop and the host core.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow, dialog, Tray } = require('electron');

assert.ok(['win32', 'darwin'].includes(process.platform));
const mac = process.platform === 'darwin';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pixivbiu-tray-'));
app.setPath('appData', root);
app.setPath('sessionData', root);
app.setAppLogsPath(root);
process.env.LOCALAPPDATA = root;
delete process.env.PIXIVBIU_PIXIV_PROXY;

// Recover one queued transfer. Hold its response until the last window closes.
const output = path.join(root, 'page.png');
const payload = fs.readFileSync(path.join(__dirname, '../desktop/build/icon-src/ico-16.png'));
const source = http.createServer();
const request = once(source, 'request');
const listening = once(source, 'listening');
source.listen(0, '127.0.0.1');
async function seedDownload() {
    await listening;
    const dir = path.join(app.getPath('userData'), 'usr');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({
        refresh_token: 'fixture-refresh', access_token: 'fixture-access', user_id: 1,
        access_token_expires_at: new Date(Date.now() + 86400000).toISOString(),
    }));
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
        pixiv: { proxy: `http://127.0.0.1:${source.address().port}` }, download: { output_dir: root },
    }));
    fs.writeFileSync(path.join(dir, 'downloads.json'), JSON.stringify({
        version: 1, jobs: { fixture: { id: 'fixture', status: 'queued', illust_type: 'illust', tasks: [
            { id: 'page', job_id: 'fixture', status: 'queued', file_path: output, url: 'http://fixture.invalid/page.png' },
        ] } },
    }));
}

// Observe the real tray/menu and child without using OS pointer coordinates.
const setMenu = Tray.prototype.setContextMenu;
let tray, menu, core, quittingPid;
let rejectMenu = false;
Tray.prototype.setContextMenu = function (next) {
    if (rejectMenu) throw new Error('Fixture menu failure');
    setMenu.call(this, next);
    tray = this;
    menu = next;
};
const coreModule = require('../desktop/dist/core-process');
const createCore = coreModule.createCore;
coreModule.createCore = (...args) => {
    core = createCore(...args);
    const start = core.start.bind(core);
    let seeded;
    core.start = async () => { await (seeded ??= seedDownload()); return start(); };
    return core;
};
require('../desktop/dist/main');

async function openWindow() {
    for (let i = 0; i < 300; i++) {
        const win = BrowserWindow.getAllWindows()[0];
        // The document can finish loading before the SPA registers in-app navigation.
        if (win?.webContents.getURL().startsWith('pixivbiu://core/') && !win.webContents.isLoading()
            && await win.webContents.executeJavaScript(`!!document.querySelector('a[href="/settings"]')`)) return win;
        await delay(50);
    }
    throw new Error('Timed out waiting for the core window');
}

const deadline = setTimeout(() => { console.error('Tray smoke timed out'); app.exit(1); }, 45000);
async function closeWindow(win) {
    const closed = once(win, 'closed');
    win.close();
    await closed;
}
app.on('will-quit', () => {
    assert.ok(quittingPid);
    assert.equal(core.pid, null);
    assert.throws(() => process.kill(quittingPid, 0), { code: 'ESRCH' });
    clearTimeout(deadline);
    console.log(`${mac ? 'macOS menu bar' : 'Windows tray'} smoke passed: enable, disable, menu language, background download, window recreation, same core, quit`);
});

app.whenReady().then(async () => {
    const win = await openWindow();
    await win.loadURL('pixivbiu://core/settings');
    const write = (key, value) => win.webContents.executeJavaScript(
        `window.pixivbiu.preferences.write(${JSON.stringify(key)}, ${JSON.stringify(value)})`);
    const key = 'pixivbiu.keep-running';
    assert.ok(tray && !tray.isDestroyed());
    const toggle = 'document.getElementById("keep-running")';
    for (let i = 0; i < 100 && !await win.webContents.executeJavaScript(`!!${toggle}`); i++) await delay(50);
    assert.equal(await win.webContents.executeJavaScript(`${toggle}.checked`), true);
    await win.webContents.executeJavaScript(`${toggle}.click()`);
    for (let i = 0; i < 100 && !tray.isDestroyed(); i++) await delay(20);
    assert.ok(tray.isDestroyed());
    rejectMenu = true;
    await assert.rejects(write(key, 'true'));
    assert.equal(await win.webContents.executeJavaScript(
        `window.pixivbiu.preferences.read().then(values => values[${JSON.stringify(key)}])`), 'false');
    rejectMenu = false;
    await win.webContents.executeJavaScript(`${toggle}.click()`);
    for (let i = 0; i < 100 && tray.isDestroyed(); i++) await delay(20);
    assert.ok(!tray.isDestroyed());
    await write(key, 'false');
    assert.ok(tray.isDestroyed());
    await write(key, 'true');
    await write('PARAGLIDE_LOCALE', 'ja');
    assert.deepEqual(menu.items.map(item => item.type), ['normal', 'separator', 'normal', 'normal']);
    assert.equal(menu.items[0].label, 'PixivBiu を開く');
    assert.equal(menu.items[2].label, mac ? '設定…' : '設定');
    assert.equal(menu.items[3].label, '終了');
    // A macOS status item opens its menu on click; Windows opens the window.
    assert.equal(tray.listenerCount('click') > 0, !mac);
    const pid = core.pid;
    assert.ok(pid);
    const [req, res] = await request;
    assert.equal(req.url, 'http://fixture.invalid/page.png');
    await closeWindow(win);
    assert.ok(win.isDestroyed());
    if (mac) assert.ok(app.dock.isVisible());
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(payload);
    for (let i = 0; i < 100 && !fs.existsSync(output); i++) await delay(50);
    assert.deepEqual(fs.readFileSync(output), payload);
    source.close();
    assert.equal((await fetch(`http://127.0.0.1:${core.port}/api/v1/health`)).status, 200);
    app.emit('second-instance');
    const reopened = await openWindow();
    assert.equal(core.pid, pid);
    await closeWindow(reopened);
    if (mac) {
        app.emit('activate', {}, false);
        await closeWindow(await openWindow());
    } else {
        tray.emit('click');
        const shown = await openWindow();
        tray.emit('double-click');
        assert.deepEqual(BrowserWindow.getAllWindows(), [shown]);
        await closeWindow(shown);
    }
    menu.items[0].click();
    const current = await openWindow();
    await current.webContents.executeJavaScript('window.traySmoke = true');
    menu.items[2].click();
    for (let i = 0; i < 100 && !current.webContents.getURL().endsWith('/settings'); i++) await delay(50);
    assert.equal(current.webContents.getURL(), 'pixivbiu://core/settings');
    assert.ok(await current.webContents.executeJavaScript('window.traySmoke'));
    assert.equal(core.pid, pid);
    await closeWindow(BrowserWindow.getAllWindows()[0]);
    menu.items[2].click();
    const settings = await openWindow();
    assert.equal(settings.webContents.getURL(), 'pixivbiu://core/settings');
    await closeWindow(settings);
    const stop = core.stop.bind(core);
    const errorShown = new Promise(resolve => { dialog.showErrorBox = resolve; });
    core.stop = async () => { throw new Error('Fixture stop failure'); };
    menu.items[3].click();
    await errorShown;
    const recovered = await openWindow();
    assert.ok(!tray.isDestroyed());
    let finishStop;
    const barrier = new Promise(resolve => { finishStop = resolve; });
    core.stop = async () => { await barrier; return stop(); };
    quittingPid = pid;
    menu.items[3].click();
    assert.ok(tray.isDestroyed());
    assert.equal(recovered.isVisible(), false);
    finishStop();
}).catch(error => { console.error(error); app.exit(1); });
