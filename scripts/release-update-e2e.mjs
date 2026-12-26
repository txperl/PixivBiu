#!/usr/bin/env node
// Local end-to-end rehearsal of one unified release and every update path it
// serves, on a macOS host. Nothing is published and no release credentials are
// used.
//
// A loopback GitHub serves the endpoints the real clients call (releases.atom,
// releases/latest, the releases API, Range-capable asset downloads) for the
// main repository and the legacy PixivBiu-Desktop feed. Releases are cut in a
// throwaway clone of the working tree by the release workflow's own step
// scripts (via a `gh` stand-in), real GoReleaser and real electron-builder with
// the production config. Deviations from CI, all forced by running locally:
// assets are uploaded to the loopback GitHub instead of github.com; the app is
// signed with a disposable identity and gets an isolated name/bundle ID; the
// feed host is the loopback server; the core build adds one -X flag pointing
// its updater at that server, and the shell reads release notes from it too;
// Windows/Linux assets are placeholders.
//
// The rehearsal cuts the next minor release after the newest stable tag (X.Y+1.0)
// and a later patch (X.Y+1.2) with a changelog in every UI language; X.Y+1.1 is
// a placeholder with English notes only. Scenarios, all with real installs and
// restarts:
//   CLI      The newest stable release (built from its tag) self-updates to
//            X.Y+1.0, then X.Y+1.2, ignoring a semver-higher beta.
//   Bridge   Desktop 1.0.6 (built from desktop-v1.0.6) updates from the legacy
//            feed to X.Y+1.0, mirrored there by the workflow's bridge job.
//   Crossover  The bridged app updates to X.Y+1.2 from the main repository,
//            after showing both releases' notes in every UI language.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { changelogLocales, commentTranslation, fenceChangelog, groupLabels, readChangelog } from "./release-notes.mjs";

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const yaml = require(path.join(repo, "desktop/node_modules/js-yaml"));
const id = `${Date.now()}-${randomUUID().slice(0, 8)}`;
const root = path.join(repo, "desktop/out/release-e2e", id);
const work = path.join(root, "work");
const reports = path.join(root, "reports");
const clone = path.join(work, "clone");
const runnerTemp = path.join(work, "runner");
const assetStore = path.join(work, "github");
const PRODUCT = `PixivBiu Release E2E ${id}`;
const APP_ID = `moe.tls.pixivbiu.release-e2e.${id}`;
const PKG = `pixivbiu-release-e2e-${id}`;
const stableTags = execFileSync("git", ["tag", "-l", "v*"], { cwd: repo, encoding: "utf8" }).split("\n")
  .map((tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2]), Number(m[3])])
  .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
assert.ok(stableTags.length, "no stable v* tag; fetch tags first");
const [major, minor, patch] = stableTags.at(-1);
const BASE = `${major}.${minor}.${patch}`;
const FIRST = `${major}.${minor + 1}.0`;
const HOTFIX = `${major}.${minor + 1}.1`;
const SECOND = `${major}.${minor + 1}.2`;
const BETA = `${major}.${minor + 2}.0-beta.1`;
const LEGACY_DESKTOP = "desktop-v1.0.6";
const MAIN = "txperl/PixivBiu";
const LEGACY = "txperl/PixivBiu-Desktop";
const installed = path.join(work, "Install Dir", `${PRODUCT}.app`);
const executable = path.join(installed, "Contents/MacOS", PRODUCT);
const signing = path.join(work, "signing");
const keychain = path.join(signing, "e2e.keychain-db");
const password = randomUUID();
const library = (...parts) => path.join(os.homedir(), "Library", ...parts);
const footprint = [
  library("Application Support", PRODUCT), library("Caches", PRODUCT), library("Caches", `${PKG}-updater`),
  library("Caches", `${APP_ID}.ShipIt`), library("Caches", APP_ID), library("Logs", PRODUCT),
  library("Preferences", `${APP_ID}.plist`), library("Saved Application State", `${APP_ID}.savedState`),
  library("HTTPStorages", APP_ID), library("WebKit", APP_ID),
];
const userData = library("Application Support", PRODUCT);
const abort = new AbortController();
const result = { passed: false, id, versions: { base: BASE, first: FIRST, second: SECOND, beta: BETA }, host: { platform: process.platform, arch: process.arch, release: os.release() }, deviations: [], checks: [], timings: {} };
let server, port, signIdentity, minisign, deadProxy, cli;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => abort.abort(new Error(`interrupted by ${signal}`)));
const watchdog = setTimeout(() => abort.abort(new Error("E2E exceeded 90 minutes")), 90 * 60 * 1000);
watchdog.unref();

const json = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
const log = (line) => { console.log(line); fs.appendFileSync(path.join(reports, "progress.log"), `${new Date().toISOString()} ${line}\n`); };
const passed = (check) => { result.checks.push(check); log(`PASS: ${check}`); };
const sha256 = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const checkpoint = () => abort.signal.throwIfAborted();

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port: free } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return free;
}

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(CSC_|WIN_CSC_|APPLE_|GH_|GITHUB_)/.test(key)) delete env[key];
  return { ...env, CSC_IDENTITY_AUTO_DISCOVERY: "false", ...extra };
}

// Every command runs in its own process group so cancellation reaches builds.
async function run(label, file, args, { cwd = repo, env = cleanEnv(), timeout = 600000, capture = false } = {}) {
  checkpoint();
  const started = Date.now();
  let output = "", tail = "", failure;
  const child = spawn(file, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const record = (data) => fs.appendFileSync(path.join(reports, "commands.log"), data);
  fs.appendFileSync(path.join(reports, "commands.log"), `\n$ [${label}] ${file} ${args.join(" ").replaceAll(password, "[redacted]")}\n`);
  child.stdout.on("data", (data) => { record(data); tail = (tail + data).slice(-4000); if (capture) output += data; });
  child.stderr.on("data", (data) => { record(data); tail = (tail + data).slice(-4000); });
  const stop = (reason) => {
    if (failure) return;
    failure = reason;
    try { process.kill(-child.pid, "SIGTERM"); } catch {}
    setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, 3000).unref();
  };
  const cancel = () => stop(abort.signal.reason);
  const timer = setTimeout(() => stop(new Error(`${label} timed out`)), timeout);
  abort.signal.addEventListener("abort", cancel, { once: true });
  try {
    const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("close", resolve); });
    if (failure) throw failure;
    if (code !== 0) throw new Error(`${label} exited ${code}:\n${tail}`);
    result.timings[label] = Date.now() - started;
    return output.trim();
  } finally {
    clearTimeout(timer);
    abort.signal.removeEventListener("abort", cancel);
  }
}

async function until(probe, label, timeout = 60000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    checkpoint();
    let value;
    try { value = await probe(); } catch {}
    if (value) return value;
    assert.ok(Date.now() < deadline, `timed out: ${label}`);
    await delay(250);
  }
}

// ---------------------------------------------------------------------------
// Loopback GitHub
// ---------------------------------------------------------------------------

const repos = new Map();
let created = 0;
const repoState = (name) => {
  if (!repos.has(name)) repos.set(name, { releases: [], latest: null });
  return repos.get(name);
};
const findRelease = (name, tag) => repoState(name).releases.find((r) => r.tag === tag);
const baseUrl = () => `http://127.0.0.1:${port}`;

function createRelease(name, { tag, title = tag, body = "", draft = true, prerelease = false, latest = false }) {
  assert.ok(!findRelease(name, tag), `${name} ${tag} already exists`);
  const release = { tag, name: title, body, draft, prerelease, created: ++created, publishedAt: draft ? null : new Date().toISOString(), assets: new Map() };
  repoState(name).releases.push(release);
  if (latest) repoState(name).latest = tag;
  return release;
}

function putAsset(name, tag, assetName, bytes) {
  const release = findRelease(name, tag);
  assert.ok(release, `${name} ${tag} missing`);
  const file = path.join(assetStore, name, tag, assetName);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  release.assets.set(assetName, file);
}

function editRelease(name, tag, patch) {
  const release = findRelease(name, tag);
  assert.ok(release, `${name} ${tag} missing`);
  for (const key of ["name", "body", "prerelease"]) if (patch[key] !== undefined) release[key] = patch[key];
  if (patch.draft === false && release.draft) {
    release.draft = false;
    release.publishedAt = new Date().toISOString();
  }
  if (patch.latest === true) repoState(name).latest = tag;
}

function apiRelease(name, release) {
  return {
    tag_name: release.tag,
    name: release.name,
    body: release.body,
    draft: release.draft,
    prerelease: release.prerelease,
    html_url: `${baseUrl()}/${name}/releases/tag/${release.tag}`,
    published_at: release.publishedAt,
    assets: [...release.assets].map(([assetName, file]) => ({
      name: assetName,
      size: fs.statSync(file).size,
      browser_download_url: `${baseUrl()}/${name}/releases/download/${release.tag}/${encodeURIComponent(assetName)}`,
    })),
  };
}

const escapeXml = (text) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
const published = (name) => repoState(name).releases.filter((r) => !r.draft).sort((a, b) => b.created - a.created);

function serveFile(request, response, file) {
  const size = fs.statSync(file).size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
  let start = 0, end = size - 1;
  if (range) {
    start = range[1] === "" ? size - Number(range[2]) : Number(range[1]);
    end = range[1] !== "" && range[2] !== "" ? Math.min(Number(range[2]), size - 1) : size - 1;
    response.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1, "Accept-Ranges": "bytes" });
  } else {
    response.writeHead(200, { "Content-Length": size, "Accept-Ranges": "bytes", "Content-Type": "application/octet-stream" });
  }
  if (request.method === "HEAD") return response.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on("error", () => response.destroy());
  response.on("close", () => stream.destroy());
  stream.pipe(response);
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function handle(request, response) {
  const url = new URL(request.url, baseUrl());
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const send = (status, body, type = "application/json") => {
    const payload = typeof body === "string" ? body : JSON.stringify(body);
    response.writeHead(status, { "Content-Type": type, "Content-Length": Buffer.byteLength(payload) });
    response.end(payload);
  };
  if (parts[0] !== "__admin") {
    fs.appendFileSync(path.join(reports, "github-requests.jsonl"), `${JSON.stringify({ time: Date.now(), method: request.method, path: url.pathname, range: request.headers.range, agent: request.headers["user-agent"] })}\n`);
  }

  if (parts[0] === "__admin") {
    const name = `${parts[1]}/${parts[2]}`;
    const tag = parts[4];
    if (request.method === "POST" && parts.length === 4) {
      const body = JSON.parse(await readBody(request));
      createRelease(name, { tag: body.tag, title: body.name, body: body.body, draft: body.draft });
      return send(201, { ok: true });
    }
    const release = findRelease(name, tag);
    if (!release) return send(404, { message: "Not Found" });
    if (parts.length === 5 && request.method === "GET") {
      return send(200, { tag_name: release.tag, name: release.name, body: release.body, draft: release.draft, prerelease: release.prerelease, assets: [...release.assets.keys()] });
    }
    if (parts.length === 5 && request.method === "PATCH") {
      editRelease(name, tag, JSON.parse(await readBody(request)));
      return send(200, { ok: true });
    }
    if (parts[5] === "assets" && request.method === "PUT") {
      putAsset(name, tag, parts[6], await readBody(request));
      return send(200, { ok: true });
    }
    if (parts[5] === "assets" && request.method === "GET") {
      const file = release.assets.get(parts[6]);
      return file ? serveFile(request, response, file) : send(404, { message: "Not Found" });
    }
    return send(400, { message: "unsupported admin call" });
  }

  // REST API as electron-updater (custom host: /api/v3) and the core see it.
  // Anonymous callers never see drafts, exactly like api.github.com.
  if (parts[0] === "api" && parts[1] === "v3" && parts[2] === "repos") {
    const name = `${parts[3]}/${parts[4]}`;
    if (parts[5] !== "releases") return send(404, { message: "Not Found" });
    if (parts[6] === "latest") {
      const latest = repoState(name).latest && findRelease(name, repoState(name).latest);
      return latest && !latest.draft ? send(200, apiRelease(name, latest)) : send(404, { message: "Not Found" });
    }
    if (parts.length === 6) {
      const limit = Number(url.searchParams.get("per_page") ?? 30);
      return send(200, published(name).slice(0, limit).map((r) => apiRelease(name, r)));
    }
    return send(404, { message: "Not Found" });
  }

  // github.com: the Atom feed and public downloads.
  if (parts[2] === "releases.atom") {
    const name = `${parts[0]}/${parts[1]}`;
    const entries = published(name).map((r) => [
      "<entry>",
      `<id>tag:github.com,2008:Repository/1/${escapeXml(r.tag)}</id>`,
      `<updated>${r.publishedAt}</updated>`,
      `<link rel="alternate" type="text/html" href="${baseUrl()}/${name}/releases/tag/${escapeXml(r.tag)}"/>`,
      `<title>${escapeXml(r.name)}</title>`,
      `<content type="html">${escapeXml(r.body || "No content.")}</content>`,
      "</entry>",
    ].join(""));
    return send(200, `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><id>tag:github.com,2008:/${name}/releases</id><title>Release notes from ${parts[1]}</title>${entries.join("")}</feed>`, "application/atom+xml");
  }
  if (parts[2] === "releases" && parts[3] === "download") {
    const name = `${parts[0]}/${parts[1]}`;
    const release = findRelease(name, parts[4]);
    const file = release && !release.draft && release.assets.get(parts[5]);
    return file ? serveFile(request, response, file) : send(404, "Not Found", "text/plain");
  }
  return send(404, { message: "Not Found" });
}

// ---------------------------------------------------------------------------
// Preparation
// ---------------------------------------------------------------------------

async function prepare() {
  assert.equal(process.platform, "darwin", "run this on macOS");
  assert.equal(process.arch, "arm64", "this rehearsal installs the arm64 build; run it on Apple silicon");
  for (const tool of ["go", "bun", "goreleaser", "minisign", "openssl", "npm"]) {
    assert.equal(spawnSync("which", [tool]).status, 0, `${tool} is required`);
  }
  for (const target of footprint) assert.ok(!fs.existsSync(target), `isolated identity already exists: ${target}`);
  result.commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  result.dirty = execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" }).trim() !== "";

  server = http.createServer((request, response) => {
    handle(request, response).catch((error) => {
      fs.appendFileSync(path.join(reports, "github-errors.log"), `${error.stack}\n`);
      response.destroy();
    });
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  port = server.address().port;
  deadProxy = await freePort();
  log(`loopback GitHub on ${baseUrl()}`);

  // Release signing key (the UPDATE_PUBLIC_KEYS / MINISIGN_SECRET_KEY pair).
  fs.mkdirSync(signing, { mode: 0o700 });
  await run("Create minisign key", "minisign", ["-G", "-W", "-p", path.join(signing, "minisign.pub"), "-s", path.join(signing, "minisign.key")]);
  minisign = {
    publicKey: fs.readFileSync(path.join(signing, "minisign.pub"), "utf8").trim().split("\n").at(-1),
    secretKey: fs.readFileSync(path.join(signing, "minisign.key"), "utf8"),
  };

  // Code-signing identity shared by every build, standing in for the Developer ID.
  fs.writeFileSync(path.join(signing, "openssl.cnf"), `[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=PixivBiu Release E2E ${id}\n[ext]\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n`);
  await run("Create certificate", "openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-config", path.join(signing, "openssl.cnf"), "-keyout", path.join(signing, "key.pem"), "-out", path.join(signing, "cert.pem")]);
  const legacy = /^OpenSSL 3\./.test(await run("OpenSSL version", "openssl", ["version"], { capture: true })) ? ["-legacy"] : [];
  await run("Export identity", "openssl", ["pkcs12", "-export", ...legacy, "-inkey", path.join(signing, "key.pem"), "-in", path.join(signing, "cert.pem"), "-out", path.join(signing, "identity.p12"), "-passout", `pass:${password}`]);
  await run("Create keychain", "security", ["create-keychain", "-p", password, keychain]);
  await run("Unlock keychain", "security", ["unlock-keychain", "-p", password, keychain]);
  await run("Import identity", "security", ["import", path.join(signing, "identity.p12"), "-k", keychain, "-P", password, "-T", "/usr/bin/codesign"]);
  await run("Allow codesign", "security", ["set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", password, keychain]);
  signIdentity = (await run("Read fingerprint", "openssl", ["x509", "-in", path.join(signing, "cert.pem"), "-noout", "-fingerprint", "-sha1"], { capture: true })).split("=")[1].replaceAll(":", "");

  // A clone of the working tree with this change as its newest commit, the
  // loopback updater endpoint as one chore commit, and two release tags.
  log("snapshotting the working tree into a throwaway clone");
  await run("Clone", "git", ["clone", "--quiet", repo, clone]);
  const git = (...args) => run(`git ${args[0]}`, "git", args, { cwd: clone, capture: true });
  await git("config", "user.name", "Release E2E");
  await git("config", "user.email", "release-e2e@example.invalid");
  await git("config", "commit.gpgsign", "false");
  await git("config", "tag.gpgsign", "false");
  for (const file of (await git("ls-files", "-z")).split("\0").filter(Boolean)) fs.rmSync(path.join(clone, file), { force: true });
  const tree = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: repo, encoding: "utf8" }).split("\0").filter(Boolean);
  for (const file of tree) {
    const source = path.join(repo, file);
    if (!fs.existsSync(source) || file.startsWith("desktop/out/")) continue;
    fs.mkdirSync(path.dirname(path.join(clone, file)), { recursive: true });
    fs.cpSync(source, path.join(clone, file), { verbatimSymlinks: true });
  }
  await git("add", "-A");
  await git("commit", "--allow-empty", "-qm", "feat(release): publish core and desktop as one release");
  const goreleaser = path.join(clone, ".goreleaser.yaml");
  const marker = '      - -X main.updateTrustedKeysRaw={{ envOrDefault "UPDATE_PUBLIC_KEYS" "" }}\n';
  const config = fs.readFileSync(goreleaser, "utf8");
  assert.ok(config.includes(marker), "GoReleaser trust-anchor ldflag moved");
  fs.writeFileSync(goreleaser, config.replace(marker, `${marker}      - -X github.com/txperl/PixivBiu/internal/update.githubAPI=${baseUrl()}/api/v3\n`));
  const shellUpdater = path.join(clone, "desktop/src/updater.ts");
  const updaterSource = fs.readFileSync(shellUpdater, "utf8");
  assert.ok(updaterSource.includes('"https://api.github.com/repos/"'), "the shell's release-notes endpoint moved");
  fs.writeFileSync(shellUpdater, updaterSource.replace('"https://api.github.com/repos/"', `"${baseUrl()}/api/v3/repos/"`));
  await git("commit", "-qam", "chore(e2e): point both updaters at the loopback GitHub");
  await git("tag", "-a", `v${FIRST}`, "-m", "One version for the core, the desktop app, and Docker.");
  await git("commit", "--allow-empty", "-qm", "fix: keep downloads going after a network change");
  await git("commit", "--allow-empty", "-qm", "feat(desktop): remember the window on every display");
  const changelog = path.join(clone, "docs/changelog", `v${SECOND}`);
  fs.mkdirSync(changelog, { recursive: true });
  for (const locale of changelogLocales()) {
    const [added, , fixed] = groupLabels(locale);
    fs.writeFileSync(path.join(changelog, `${locale}.md`), `Highlight (${locale}).\n\n### ${added}\n\n- Added (${locale})\n\n### ${fixed}\n\n- Fixed (${locale})\n`);
  }
  await git("add", "-A");
  await git("commit", "-qm", "docs: write the changelog");
  await git("tag", `v${SECOND}`);
  result.deviations.push(
    "Assets go to a loopback GitHub, not github.com (gh is a shim; GoReleaser runs with --skip=publish; electron-builder with --publish never)",
    "Apps carry an isolated name/bundle ID and a disposable signing identity (ad-hoc nested, identity on the outer bundle, as in test:install:mac); no notarization",
    "The feed host is the loopback server (publish.host/protocol override); owner/repo stay production",
    "The core build adds -X internal/update.githubAPI so the CLI updater reaches the loopback server; the shell's release-notes endpoint is replaced likewise",
    "Windows and Linux assets are placeholders; macOS builds both architectures, the arm64 build is installed",
  );
}

// ---------------------------------------------------------------------------
// Old clients, built from their release tags
// ---------------------------------------------------------------------------

async function extractTag(tag, dir) {
  fs.mkdirSync(dir, { recursive: true });
  await run(`Archive ${tag}`, "bash", ["-c", `git archive "${tag}" | tar -x -C "${dir}"`], { cwd: repo });
}

function isolation({ output, version }) {
  return [
    `-c.productName=${PRODUCT}`,
    `-c.appId=${APP_ID}`,
    `-c.extraMetadata.name=${PKG}`,
    `-c.extraMetadata.productName=${PRODUCT}`,
    ...(version ? [`-c.extraMetadata.version=${version}`] : []),
    "-c.mac.artifactName=PixivBiu-Desktop-${version}-darwin-${arch}.${ext}",
    `-c.publish.host=127.0.0.1:${port}`,
    "-c.publish.protocol=http",
    "-c.mac.identity=-",
    "-c.mac.hardenedRuntime=false",
    "-c.mac.notarize=false",
    `-c.afterSign=${path.join(repo, "scripts/release-e2e-after-sign.cjs")}`,
    `-c.directories.output=${output}`,
  ];
}
// The build must never share a cache, data dir or bundle ID with a real install.
function assertIsolated(bundle) {
  const feed = yaml.load(fs.readFileSync(path.join(bundle, "Contents/Resources/app-update.yml"), "utf8"));
  assert.equal(feed.updaterCacheDirName, `${PKG}-updater`);
  const plist = (key) => execFileSync("/usr/libexec/PlistBuddy", ["-c", `Print :${key}`, path.join(bundle, "Contents/Info.plist")], { encoding: "utf8" }).trim();
  assert.equal(plist("CFBundleIdentifier"), APP_ID);
  execFileSync(process.execPath, [path.join(repo, "desktop/node_modules/@electron/asar/bin/asar.js"), "extract-file", path.join(bundle, "Contents/Resources/app.asar"), "package.json"], { cwd: work });
  const packaged = JSON.parse(fs.readFileSync(path.join(work, "package.json"), "utf8"));
  fs.rmSync(path.join(work, "package.json"));
  assert.equal(packaged.productName, PRODUCT);
  return packaged;
}
const signEnv = (extra = {}) => cleanEnv({ E2E_SIGN_IDENTITY: signIdentity, E2E_SIGN_KEYCHAIN: keychain, ...extra });

async function buildCore(version) {
  const binary = path.join(work, `bin/pixivbiu-${version}`);
  if (fs.existsSync(binary)) return binary;
  log(`building core v${version} from its tag`);
  const src = path.join(work, `src-v${version}`);
  await extractTag(`v${version}`, src);
  await run(`v${version} frontend install`, "bun", ["install", "--frozen-lockfile"], { cwd: path.join(src, "frontend") });
  await run(`v${version} frontend build`, "bun", ["run", "build"], { cwd: path.join(src, "frontend") });
  await run(`v${version} core build`, "go", ["build", "-trimpath", "-o", binary, "-ldflags",
    `-s -w -X main.version=${version} -X main.updateTrustedKeysRaw=${minisign.publicKey} -X github.com/txperl/PixivBiu/internal/update.githubAPI=${baseUrl()}/api/v3`, "./cmd/server"],
  { cwd: src, env: cleanEnv({ CGO_ENABLED: "0", GOOS: "darwin", GOARCH: "arm64" }) });
  return binary;
}

async function buildOldClients() {
  const oldCore = await buildCore(BASE);
  log(`building desktop 1.0.6 from ${LEGACY_DESKTOP} (bundling its pinned core)`);
  const desktopSrc = path.join(work, `src-${LEGACY_DESKTOP}`);
  await extractTag(LEGACY_DESKTOP, desktopSrc);
  const pinnedCore = fs.readFileSync(path.join(desktopSrc, "desktop/.core-version"), "utf8").trim();
  const legacyCore = await buildCore(pinnedCore.slice(1));
  await run("1.0.6 npm ci", "npm", ["ci"], { cwd: path.join(desktopSrc, "desktop"), timeout: 900000 });
  fs.mkdirSync(path.join(desktopSrc, "desktop/resources/arm64"), { recursive: true });
  fs.copyFileSync(legacyCore, path.join(desktopSrc, "desktop/resources/arm64/pixivbiu"));
  await run("1.0.6 build", "npm", ["run", "build"], { cwd: path.join(desktopSrc, "desktop") });
  const output = path.join(work, "build-desktop-1.0.6");
  await run("1.0.6 package", process.execPath, [path.join(desktopSrc, "desktop/node_modules/electron-builder/cli.js"), "--mac", "zip", "--arm64", "--publish", "never", ...isolation({ output, version: "1.0.6" })],
    { cwd: path.join(desktopSrc, "desktop"), env: signEnv({ CORE_VERSION: pinnedCore }), timeout: 900000 });
  const bundle = path.join(output, "mac-arm64", `${PRODUCT}.app`);
  const feed = yaml.load(fs.readFileSync(path.join(bundle, "Contents/Resources/app-update.yml"), "utf8"));
  assert.deepEqual([feed.owner, feed.repo, feed.host, feed.protocol], ["txperl", "PixivBiu-Desktop", `127.0.0.1:${port}`, "http"]);
  assertIsolated(bundle);
  fs.mkdirSync(path.dirname(installed), { recursive: true });
  await run("Install 1.0.6", "/usr/bin/ditto", [bundle, installed]);
  passed(`Desktop 1.0.6 built from ${LEGACY_DESKTOP} with its pinned core ${pinnedCore}; its feed is the legacy repository`);
  return { oldCore };
}

// The feeds before the rehearsed release: the newest stable release on the main
// repository, desktop 1.0.6 on the legacy one (and later a semver-higher beta).
function seedFeeds() {
  createRelease(MAIN, { tag: `v${BASE}`, title: `v${BASE}`, body: "## Changelog\n* 2e71bd6 perf(core): stream image misses", draft: false, latest: true });
  for (const name of [`PixivBiu_${BASE}_darwin_arm64.tar.gz`, `PixivBiu_${BASE}_linux_amd64.tar.gz`, "checksums.txt", "checksums.txt.minisig"]) putAsset(MAIN, `v${BASE}`, name, "historical placeholder");
  createRelease(LEGACY, { tag: "v1.0.6", title: "PixivBiu Desktop v1.0.6", body: "<!-- pixivbiu:changelog:start -->\n\n### Improved\n\n- Start faster\n\n<!-- pixivbiu:changelog:end -->\n", draft: false, latest: true });
  putAsset(LEGACY, "v1.0.6", "latest-mac.yml", yaml.dump({ version: "1.0.6", files: [{ url: "PixivBiu-Desktop-1.0.6-darwin-arm64.zip", sha512: "placeholder", size: 1 }], path: "PixivBiu-Desktop-1.0.6-darwin-arm64.zip", sha512: "placeholder", releaseDate: new Date().toISOString(), releaseNotes: "- Start faster" }));
  putAsset(LEGACY, "v1.0.6", "PixivBiu-Desktop-1.0.6-darwin-arm64.zip", "historical placeholder");
}

function seedBeta() {
  createRelease(MAIN, { tag: `v${BETA}`, body: "<!-- pixivbiu:changelog:start -->\n\n- Beta only\n\n<!-- pixivbiu:changelog:end -->\n", draft: false, prerelease: true });
  for (const name of [`PixivBiu_${BETA}_darwin_arm64.tar.gz`, "checksums.txt"]) putAsset(MAIN, `v${BETA}`, name, "beta placeholder");
}

// A release between the two real ones, published without translations.
const hotfixNotes = "### Fixed\n\n- English-only hotfix";
function seedHotfix() {
  createRelease(MAIN, { tag: `v${HOTFIX}`, body: fenceChangelog(hotfixNotes), draft: false, latest: true });
  for (const name of [`PixivBiu_${HOTFIX}_darwin_arm64.tar.gz`, "checksums.txt", "checksums.txt.minisig"]) putAsset(MAIN, `v${HOTFIX}`, name, "hotfix placeholder");
}

// ---------------------------------------------------------------------------
// One release, cut by the workflow's own steps
// ---------------------------------------------------------------------------

const workflow = () => yaml.load(fs.readFileSync(path.join(clone, ".github/workflows/release.yml"), "utf8"));

function newJob() {
  return { env: {} };
}

async function runStep(job, jobName, stepName, { env = {}, cwd = clone, tag } = {}) {
  const step = workflow().jobs[jobName].steps.find((s) => s.name === stepName);
  assert.ok(step?.run, `workflow step ${jobName} / ${stepName} not found`);
  const script = path.join(runnerTemp, "step.sh");
  const githubEnv = path.join(runnerTemp, "github_env");
  const githubOutput = path.join(runnerTemp, "github_output");
  fs.writeFileSync(script, step.run);
  fs.writeFileSync(githubEnv, "");
  fs.writeFileSync(githubOutput, "");
  const shim = path.join(work, "shim");
  await run(`${tag} ${jobName}: ${stepName}`, "bash", ["--noprofile", "--norc", "-eo", "pipefail", script], {
    cwd,
    timeout: 900000,
    env: cleanEnv({
      PATH: `${shim}:${process.env.PATH}`,
      E2E_GITHUB_URL: baseUrl(),
      RUNNER_TEMP: runnerTemp,
      RUNNER_OS: "macOS",
      GITHUB_REF_NAME: tag,
      GITHUB_REPOSITORY: MAIN,
      GITHUB_SERVER_URL: "https://github.com",
      GITHUB_ENV: githubEnv,
      GITHUB_OUTPUT: githubOutput,
      GITHUB_STEP_SUMMARY: path.join(runnerTemp, "summary.md"),
      ...job.env,
      ...env,
    }),
  });
  const parse = (file) => Object.fromEntries(fs.readFileSync(file, "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  Object.assign(job.env, parse(githubEnv));
  return parse(githubOutput);
}

async function cutRelease(tag) {
  log(`cutting ${tag}`);
  const version = tag.slice(1);
  fs.rmSync(runnerTemp, { recursive: true, force: true });
  fs.mkdirSync(path.join(runnerTemp, "changelog"), { recursive: true });
  await run("checkout", "git", ["checkout", "-qf", "--detach", tag], { cwd: clone });
  for (const leftover of ["core-archives", "dist", "desktop/resources/arm64", "desktop/resources/x64"]) fs.rmSync(path.join(clone, leftover), { recursive: true, force: true });

  // core job
  const core = newJob();
  await runStep(core, "core", "Validate release tag and compute changelog base", { tag, env: { RELEASE_TAG: tag } });
  await runStep(core, "core", "Refuse an already-published release", { tag, env: { RELEASE_TAG: tag, GH_TOKEN: "e2e" } });
  await runStep(core, "core", "Generate changelog", { tag, env: { RELEASE_TAG: tag } });
  const changelog = path.join(runnerTemp, "changelog.md");
  fs.copyFileSync(changelog, path.join(runnerTemp, "changelog/changelog.md"));
  const anchor = await runStep(core, "core", "Validate & normalize update trust anchor", { tag, env: { PUBLIC_KEYS_IN: minisign.publicKey, MINISIGN_SECRET_KEY: minisign.secretKey } });
  assert.equal(anchor.public_keys, minisign.publicKey);
  await run(`${tag} GoReleaser`, "goreleaser", ["release", "--clean", "--skip=publish,announce", "--release-notes", changelog], {
    cwd: clone, timeout: 1200000,
    env: cleanEnv({ GORELEASER_CURRENT_TAG: tag, UPDATE_PUBLIC_KEYS: anchor.public_keys, MINISIGN_SECRET_KEY_FILE: core.env.MINISIGN_SECRET_KEY_FILE }),
  });
  // What GoReleaser's draft publication does on GitHub.
  createRelease(MAIN, { tag, title: tag, body: fs.readFileSync(changelog, "utf8"), draft: true });
  const coreAssets = fs.readdirSync(path.join(clone, "dist")).filter((n) => /^PixivBiu_.*\.(tar\.gz|zip)$/.test(n) || n === "checksums.txt" || n === "checksums.txt.minisig");
  for (const name of coreAssets) putAsset(MAIN, tag, name, fs.readFileSync(path.join(clone, "dist", name)));
  await runStep(core, "core", "Verify checksums signature", { tag, env: { UPDATE_PUBLIC_KEYS: anchor.public_keys } });
  await runStep(core, "core", "Report core package sizes", { tag });
  const summary = fs.readFileSync(path.join(runnerTemp, "summary.md"), "utf8");
  for (const file of coreAssets.filter((name) => name.startsWith("PixivBiu_"))) {
    const bytes = fs.statSync(path.join(clone, "dist", file)).size;
    assert.ok(summary.includes(`| ${file} | ${bytes} |`), `missing or incorrect size for ${file}`);
  }
  fs.writeFileSync(path.join(reports, `core-summary-${tag}.md`), summary);

  // desktop job (the macOS runner)
  fs.mkdirSync(path.join(clone, "core-archives"));
  for (const name of coreAssets.filter((n) => n.startsWith("PixivBiu_"))) fs.copyFileSync(path.join(clone, "dist", name), path.join(clone, "core-archives", name));
  const desktop = newJob();
  await runStep(desktop, "desktop", "Stage the core binary", { tag });
  await runStep(desktop, "desktop", "Set the desktop version from the tag", { tag });
  await runStep(desktop, "desktop", "Install desktop deps", { tag });
  await run(`${tag} desktop build`, "npm", ["run", "build"], { cwd: path.join(clone, "desktop") });
  const output = path.join(work, `build-desktop-${version}`);
  await run(`${tag} electron-builder`, process.execPath, [path.join(clone, "desktop/node_modules/electron-builder/cli.js"), "--publish", "never", `-c.releaseInfo.releaseNotesFile=${path.join(runnerTemp, "changelog/changelog.md")}`, ...isolation({ output })],
    { cwd: path.join(clone, "desktop"), env: signEnv(), timeout: 1800000 });
  const builtFeed = yaml.load(fs.readFileSync(path.join(output, "mac-arm64", `${PRODUCT}.app`, "Contents/Resources/app-update.yml"), "utf8"));
  assert.deepEqual([builtFeed.owner, builtFeed.repo, builtFeed.host], ["txperl", "PixivBiu", `127.0.0.1:${port}`], "production owner/repo, loopback host");
  assert.equal(assertIsolated(path.join(output, "mac-arm64", `${PRODUCT}.app`)).version, version);
  const uploads = fs.readdirSync(output).filter((n) => /^PixivBiu-Desktop-.*\.(dmg|zip|blockmap)$/.test(n) || n === "latest-mac.yml");
  for (const name of uploads) putAsset(MAIN, tag, name, fs.readFileSync(path.join(output, name)));
  // The Windows and Linux runners' uploads, as placeholders with real names.
  const { artifactNames } = await import(path.join(clone, "scripts/release.mjs"));
  const names = artifactNames(version);
  const notes = fs.readFileSync(path.join(runnerTemp, "changelog/changelog.md"), "utf8");
  for (const name of [names.windowsSetup, `${names.windowsSetup}.blockmap`, names.linuxAppImage, names.linuxDeb, names.linuxRpm]) putAsset(MAIN, tag, name, "placeholder for a Windows/Linux runner artifact");
  const metadata = (files) => yaml.dump({ version, files: files.map((url) => ({ url, sha512: "placeholder", size: 1 })), path: files[0], sha512: "placeholder", releaseDate: new Date().toISOString(), releaseNotes: notes });
  putAsset(MAIN, tag, "latest.yml", metadata([names.windowsSetup]));
  putAsset(MAIN, tag, "latest-linux.yml", metadata([names.linuxAppImage, names.linuxDeb, names.linuxRpm]));

  // publish job, then the bridge job
  await runStep(newJob(), "publish", "Verify completeness & publish", { tag, env: { GH_TOKEN: "e2e" } });
  await runStep(newJob(), "bridge", "Mirror desktop assets into the legacy feed", { tag, env: { LEGACY_REPO: LEGACY, LEGACY_TOKEN: "e2e", SOURCE_TOKEN: "e2e" } });

  const release = findRelease(MAIN, tag);
  assert.equal(release.draft, false);
  assert.equal(release.name, tag);
  assert.equal(repoState(MAIN).latest, tag);
  assert.match(release.body, /^(?:\*\*English\*\* · .+\n\n)?<!-- pixivbiu:changelog:start -->/);
  assert.match(release.body, /## Download\n\n\| Platform \| Core \| Desktop \|/);
  const bridged = findRelease(LEGACY, tag);
  assert.equal(bridged.draft, false);
  assert.equal(repoState(LEGACY).latest, tag);
  assert.equal(bridged.body.trim(), release.body.trim());
  assert.deepEqual([...bridged.assets.keys()].sort(), [...release.assets.keys()].filter((n) => n.startsWith("PixivBiu-Desktop-") || /^latest.*\.yml$/.test(n)).sort());
  for (const name of bridged.assets.keys()) assert.equal(sha256(bridged.assets.get(name)), sha256(release.assets.get(name)), `${name} mirrored byte for byte`);
  const macFeed = yaml.load(fs.readFileSync(release.assets.get("latest-mac.yml"), "utf8"));
  assert.equal(macFeed.releaseNotes.trim(), notes.trim());
  // One release's notes as the clients should report them, by locale.
  const written = readChangelog(tag, clone) ?? { en: notes };
  const localized = Object.fromEntries(Object.entries(written).map(([locale, text]) => [locale, text.trim()]));
  assert.equal(notes.trim(), localized.en, "latest*.yml and the first fence carry the English changelog");
  for (const [locale, text] of Object.entries(localized)) assert.ok(release.body.includes(locale === "en" ? fenceChangelog(text) : commentTranslation(text, locale)), `the release body has the ${locale} changelog`);
  fs.writeFileSync(path.join(reports, `release-body-${tag}.md`), release.body);
  fs.writeFileSync(path.join(reports, `changelog-${tag}.md`), notes);
  json(path.join(reports, `release-assets-${tag}.json`), [...release.assets.keys()].sort());
  passed(`${tag}: the workflow steps verified ${release.assets.size} assets, published one release (latest), and mirrored its desktop files to the legacy feed`);
  return { version: tag, notes: localized };
}

// Clients before v3.3.0 read one string, which must stay English only; later
// ones report every release's notes in every language it was published in.
function assertNotes(actual, expected) {
  if (typeof actual !== "string") return assert.deepEqual(actual, expected);
  for (const { notes } of expected) {
    for (const [locale, text] of Object.entries(notes)) assert.equal(actual.includes(text), locale === "en", `${locale} notes in an older client: ${actual}`);
  }
}

// ---------------------------------------------------------------------------
// CLI self-update
// ---------------------------------------------------------------------------

async function startCli(oldCore) {
  const dir = path.join(work, "cli");
  fs.mkdirSync(path.join(dir, "data/usr"), { recursive: true });
  fs.copyFileSync(oldCore, path.join(dir, "pixivbiu"));
  fs.chmodSync(path.join(dir, "pixivbiu"), 0o755);
  json(path.join(dir, "data/usr/settings.json"), { app: { open_browser: false }, download: { max_concurrent: 5 } });
  json(path.join(dir, "data/usr/state.json"), { refresh_token: "e2e-refresh", access_token: "e2e-access", access_token_expires_at: new Date(Date.now() + 86400000).toISOString(), user_id: 1 });
  const cliPort = await freePort();
  const out = fs.openSync(path.join(reports, "cli.log"), "a");
  const child = spawn(path.join(dir, "pixivbiu"), ["-data-dir", path.join(dir, "data")], {
    cwd: dir, stdio: ["ignore", out, out],
    env: cleanEnv({ PIXIVBIU_SERVER_PORT: String(cliPort), PIXIVBIU_SERVER_PORT_FALLBACK: "false", PIXIVBIU_APP_OPEN_BROWSER: "false" }),
  });
  fs.closeSync(out);
  cli = { dir, child, base: `http://127.0.0.1:${cliPort}`, binary: path.join(dir, "pixivbiu") };
  await until(async () => (await (await fetch(`${cli.base}/api/v1/system/version`)).json()).version === BASE, `CLI v${BASE} up`);
}

async function cliUpdate(version, notes) {
  const headers = { "X-PixivBiu-App": "1" };
  const status = await (await fetch(`${cli.base}/api/v1/system/update/check`, { method: "POST", headers })).json();
  assert.equal(status.update_available, true, JSON.stringify(status));
  assert.equal(status.latest_version.replace(/^v/, ""), version, "stable channel ignores the semver-higher beta");
  assertNotes(status.release_notes, notes);
  const before = sha256(cli.binary);
  const apply = await fetch(`${cli.base}/api/v1/system/update/apply`, { method: "POST", headers });
  assert.equal(apply.status, 202, await apply.text());
  await until(async () => (await (await fetch(`${cli.base}/api/v1/system/version`)).json()).version === version, `CLI re-exec as ${version}`, 120000);
  const archive = path.join(clone, "dist", `PixivBiu_${version}_darwin_arm64.tar.gz`);
  const extracted = path.join(work, `extract-${version}`);
  fs.mkdirSync(extracted);
  await run("Extract archive", "tar", ["-xzf", archive, "-C", extracted]);
  assert.notEqual(sha256(cli.binary), before);
  assert.equal(sha256(cli.binary), sha256(path.join(extracted, "pixivbiu")), "installed binary is the signed archive's binary");
  await run("Check upgraded Core", cli.binary, ["-healthcheck"], {
    cwd: extracted, env: cleanEnv({ PIXIVBIU_SERVER_PORT: new URL(cli.base).port }), timeout: 10000,
  });
  const spec = await fetch(`${cli.base}/openapi.json`);
  assert.equal(spec.status, 200);
  assert.ok((await spec.json()).paths["/health"], "upgraded Core serves the bundled API document");
  assert.equal((await (await fetch(`${cli.base}/api/v1/auth/status`)).json()).authenticated, true);
  passed(`CLI self-updated to ${version} from the unified release (minisign + SHA-256 verified, re-exec'd, session kept)`);
}

// ---------------------------------------------------------------------------
// Desktop app, driven through its preload bridge over CDP
// ---------------------------------------------------------------------------

function processes() {
  const listing = spawnSync("/bin/ps", ["-axo", "pid=,args="], { encoding: "utf8" });
  return listing.stdout.split("\n").map((line) => /^\s*(\d+)\s+(.*)$/.exec(line)).filter(Boolean).map((m) => ({ pid: Number(m[1]), args: m[2] }));
}
const appProcess = () => processes().find((p) => p.args.startsWith(executable));
const coreProcess = () => processes().find((p) => p.args.startsWith(path.join(installed, "Contents/Resources/pixivbiu")));
const bundleVersion = () => execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleShortVersionString", path.join(installed, "Contents/Info.plist")], { encoding: "utf8" }).trim();

function seedUserData() {
  fs.mkdirSync(path.join(userData, "usr"), { recursive: true });
  // A dead proxy keeps the SPA's Pixiv calls local and transient, so the
  // synthetic session is never rejected upstream.
  json(path.join(userData, "usr/settings.json"), { download: { max_concurrent: 7, output_dir: path.join(work, "downloads") }, pixiv: { proxy: `http://127.0.0.1:${deadProxy}` } });
  json(path.join(userData, "usr/state.json"), { refresh_token: "e2e-refresh", access_token: "e2e-access", access_token_expires_at: new Date(Date.now() + 86400000).toISOString(), user_id: 1 });
  fs.writeFileSync(path.join(userData, "e2e-sentinel.txt"), id);
}

async function connect(debugPort) {
  const target = await until(async () => {
    const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    return list.find((t) => t.type === "page" && t.url.startsWith("pixivbiu://"));
  }, "app window", 90000);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  // A call settles on its reply, the window closing, cancellation, or a deadline,
  // so a window that goes away mid-call fails the run instead of hanging it.
  let next = 0;
  const pending = new Map();
  const failAll = (error) => { for (const { reject } of pending.values()) reject(error); pending.clear(); };
  const cancel = () => failAll(abort.signal.reason);
  abort.signal.addEventListener("abort", cancel, { once: true });
  socket.onclose = () => { abort.signal.removeEventListener("abort", cancel); failAll(new Error("the app window closed")); };
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) { pending.get(message.id).resolve(message); pending.delete(message.id); }
  };
  const evaluate = async (expression, timeout = 180000) => {
    checkpoint();
    if (socket.readyState !== WebSocket.OPEN) throw new Error("the app window closed");
    const messageId = ++next;
    let timer;
    const reply = await new Promise((resolve, reject) => {
      timer = setTimeout(() => { pending.delete(messageId); reject(new Error(`app call timed out: ${expression.slice(0, 80)}`)); }, timeout);
      pending.set(messageId, { resolve, reject });
      socket.send(JSON.stringify({ id: messageId, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    }).finally(() => clearTimeout(timer));
    if (reply.error) throw new Error(reply.error.message);
    if (reply.result.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? reply.result.exceptionDetails.text);
    return reply.result.result.value;
  };
  return { evaluate, close: () => socket.close() };
}

async function launch(version) {
  const debugPort = await freePort();
  const out = fs.openSync(path.join(reports, "app.log"), "a");
  const child = spawn(executable, [`--remote-debugging-port=${debugPort}`], { stdio: ["ignore", out, out] });
  fs.closeSync(out);
  const page = await connect(debugPort);
  await until(() => page.evaluate("typeof window.pixivbiu?.updates?.read === 'function'"), "preload bridge");
  const core = await until(() => page.evaluate("fetch('/api/v1/system/version').then(r => r.ok && r.json())"), "core through the app", 90000);
  const snapshot = await page.evaluate("window.pixivbiu.updates.read()");
  assert.equal(bundleVersion(), version);
  assert.equal(snapshot.currentVersion, version);
  return { page, pid: child.pid, core };
}

// Quit like a user (Cmd+Q via Apple Events); fall back to SIGTERM only if the
// app never received the event, and record that.
async function quitApp() {
  spawnSync("/usr/bin/osascript", ["-e", `tell application id "${APP_ID}" to quit`], { timeout: 20000 });
  try {
    await until(() => !appProcess() && !coreProcess(), "ordinary quit stops the app and its core", 20000);
  } catch {
    result.deviations.push("An Apple Events quit timed out; SIGTERM was used");
    const main = appProcess();
    if (main) process.kill(main.pid, "SIGTERM");
    await until(() => !appProcess() && !coreProcess(), "app and core exit after SIGTERM", 20000);
  }
}
async function quit(app) {
  app.page.close();
  await quitApp();
}

// The shell first offers the feed's own English notes, then the full ones once
// the Releases API answers.
const offeredNotes = (app, notes) => until(async () => {
  assertNotes((await app.page.evaluate("window.pixivbiu.updates.read()")).notes, notes);
  return true;
}, "release notes reach the app", 15000);

async function updateTo(app, version, { feed, notes }) {
  const requestsBefore = fs.readFileSync(path.join(reports, "github-requests.jsonl"), "utf8").split("\n").length;
  await app.page.evaluate("window.pixivbiu.updates.check()");
  let snapshot = await app.page.evaluate("window.pixivbiu.updates.read()");
  assert.equal(snapshot.state, "available", JSON.stringify(snapshot));
  assert.equal(snapshot.version, version);
  await offeredNotes(app, notes);
  const requests = fs.readFileSync(path.join(reports, "github-requests.jsonl"), "utf8").split("\n").slice(requestsBefore - 1).filter(Boolean).map(JSON.parse).filter((r) => r.agent !== "PixivBiu-updater");
  assert.ok(requests.some((r) => r.path === `/${feed}/releases/download/v${version}/latest-mac.yml`), `latest-mac.yml read from ${feed}`);
  assert.ok(requests.every((r) => r.path.includes(`/${feed}/`)), `every feed request went to ${feed}`);
  await app.page.evaluate("window.pixivbiu.updates.download()");
  snapshot = await app.page.evaluate("window.pixivbiu.updates.read()");
  assert.equal(snapshot.state, "downloaded", JSON.stringify(snapshot));
  assert.equal(snapshot.readyToInstall, true);
  const zip = `PixivBiu-Desktop-${version}-darwin-arm64.zip`;
  const downloads = fs.readFileSync(path.join(reports, "github-requests.jsonl"), "utf8").split("\n").filter(Boolean).map(JSON.parse).filter((r) => r.path === `/${feed}/releases/download/v${version}/${zip}`);
  assert.ok(downloads.length > 0, `${zip} downloaded from ${feed}`);
  const old = { pid: app.pid, core: coreProcess()?.pid };
  await app.page.evaluate("void window.pixivbiu.updates.restartAndInstall(), true").catch(() => {});
  app.page.close();
  await until(() => !alive(old.pid) && !(old.core && alive(old.core)), "old app and core exit for the install", 60000);
  const relaunched = await until(() => {
    const main = appProcess();
    return main && main.pid !== old.pid && coreProcess() && bundleVersion() === version && main;
  }, `ShipIt installs ${version} and relaunches it`, 180000);
  return relaunched;
}

async function verifyInstalled(version, { feedRepo }) {
  const feed = yaml.load(fs.readFileSync(path.join(installed, "Contents/Resources/app-update.yml"), "utf8"));
  assert.deepEqual([feed.owner, feed.repo], ["txperl", feedRepo]);
  await run("Verify signature", "/usr/bin/codesign", ["--verify", "--deep", "--strict", installed]);
  // Relaunched by ShipIt without the debugging port: quit it like a user and reopen.
  await quitApp();
  const app = await launch(version);
  assert.equal(app.core.version, version, "the bundled core is the release's core");
  assert.equal((await app.page.evaluate("fetch('/api/v1/auth/status').then(r => r.json())")).authenticated, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(userData, "usr/settings.json"), "utf8")).download.max_concurrent, 7);
  assert.equal(fs.readFileSync(path.join(userData, "e2e-sentinel.txt"), "utf8"), id);
  const snapshot = await app.page.evaluate("window.pixivbiu.updates.read()");
  assert.notEqual(snapshot.previousInstallFailed, true);
  return app;
}

async function aboutText(app) {
  await app.page.evaluate("location.assign('pixivbiu://core/settings'), true").catch(() => {});
  return until(() => app.page.evaluate(`(() => { const s = document.querySelector('[data-section-id="about"]'); return s && /\\d+\\.\\d+\\.\\d+/.test(s.innerText) && s.innerText; })()`), "About section", 60000);
}

// Opens What's new in every UI language and compares it with the written notes:
// a release without a translation shows English under localized group labels.
async function verifyNotesDialog(app, notes) {
  await offeredNotes(app, notes);
  for (const locale of changelogLocales()) {
    const m = JSON.parse(fs.readFileSync(path.join(clone, "frontend/src/i18n/messages", `${locale}.json`), "utf8"));
    const status = await app.page.evaluate(`fetch("/api/v1/config", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: ${JSON.stringify(JSON.stringify({ app: { language: locale } }))} }).then(r => r.status)`);
    assert.equal(status, 200, `set the UI language to ${locale}`);
    await app.page.evaluate("location.reload(), true").catch(() => {});
    const button = `Array.from(document.querySelectorAll('[data-section-id="about"] button')).find(b => b.innerText.trim() === ${JSON.stringify(m.settings_about_whats_new)})`;
    await until(() => app.page.evaluate(`document.documentElement.lang === ${JSON.stringify(locale)} && !!(${button})`), `About in ${locale}`);
    await app.page.evaluate(`(${button}).click()`);
    const shown = await until(() => app.page.evaluate(`(() => { const s = Array.from(document.querySelectorAll('[data-slot="dialog-content"] section')); return s.length && s.map(e => [e.querySelector("[lang]").lang, e.innerText.split(/\\n+/)]); })()`), `What's new in ${locale}`);
    const english = groupLabels("en"), labels = groupLabels(locale);
    assert.deepEqual(shown, notes.map(({ version, notes: byLocale }) => {
      const lines = (byLocale[locale] ?? byLocale.en).split(/\n+/).map((line) => line.replace(/^(### |- )/, ""));
      return [byLocale[locale] ? locale : "en", [version, ...lines.map((line) => labels[english.indexOf(line)] ?? line)]];
    }));
  }
}

// ---------------------------------------------------------------------------

async function main() {
  process.umask(0o077);
  fs.mkdirSync(path.join(work, "shim"), { recursive: true });
  fs.mkdirSync(reports, { recursive: true });
  fs.writeFileSync(path.join(reports, "github-requests.jsonl"), "");
  fs.writeFileSync(path.join(work, "shim/gh"), `#!/bin/sh\nexec "${process.execPath}" "${path.join(repo, "scripts/release-e2e-gh.mjs")}" "$@"\n`, { mode: 0o755 });
  json(path.join(root, "owner.json"), { id });
  console.log(`release E2E reports: ${reports}`);

  await prepare();
  const { oldCore } = await buildOldClients();
  seedFeeds();
  seedUserData();

  log("desktop 1.0.6 before the release");
  let app = await launch("1.0.6");
  await app.page.evaluate("window.pixivbiu.updates.check()");
  assert.equal((await app.page.evaluate("window.pixivbiu.updates.read()")).state, "not-available");
  await quit(app);
  passed("Desktop 1.0.6 reads the legacy feed and is up to date before the release");

  await startCli(oldCore);
  seedBeta();
  const first = await cutRelease(`v${FIRST}`);

  log(`CLI v${BASE} -> v${FIRST}`);
  await cliUpdate(FIRST, [first]);

  log(`desktop 1.0.6 -> v${FIRST} through the bridged legacy feed`);
  app = await launch("1.0.6");
  await updateTo(app, FIRST, { feed: LEGACY, notes: [first] });
  app = await verifyInstalled(FIRST, { feedRepo: "PixivBiu" });
  passed(`Desktop 1.0.6 installed v${FIRST} from the bridged legacy feed; it relaunched with the release's core, session and settings, and now reads the main repository`);

  seedHotfix();
  const second = await cutRelease(`v${SECOND}`);
  const offered = [second, { version: `v${HOTFIX}`, notes: { en: hotfixNotes } }];

  log(`desktop v${FIRST} -> v${SECOND} from the main repository`);
  await app.page.evaluate("window.pixivbiu.updates.check()");
  const about = await aboutText(app);
  fs.writeFileSync(path.join(reports, `about-${FIRST}.txt`), about);
  const escape = (version) => version.replaceAll(".", "\\.");
  assert.match(about, new RegExp(`PixivBiu\\s*${escape(FIRST)}\\s*${escape(SECOND)}`), `About reads PixivBiu ${FIRST} → ${SECOND}`);
  assert.doesNotMatch(about, /Core (version|版本|バージョン)/, "About has no separate core version");
  passed(`About shows one product version and the offered update (PixivBiu ${FIRST} → ${SECOND})`);
  await verifyNotesDialog(app, offered);
  passed(`What's new shows v${SECOND} in every UI language and v${HOTFIX} in English`);
  await updateTo(app, SECOND, { feed: MAIN, notes: offered });
  app = await verifyInstalled(SECOND, { feedRepo: "PixivBiu" });
  passed(`Desktop v${FIRST} installed v${SECOND} from the main repository's mixed release, past older core-only and beta releases`);
  await quit(app);

  log(`CLI v${FIRST} -> v${SECOND}`);
  await cliUpdate(SECOND, offered);
  result.passed = true;
}

async function cleanup() {
  const errors = [];
  const attempt = async (label, operation) => { try { await operation(); } catch (error) { errors.push(`${label}: ${error.message}`); } };
  await attempt("CLI", async () => { if (cli?.child && alive(cli.child.pid)) { cli.child.kill("SIGTERM"); await until(() => !alive(cli.child.pid), "CLI exit", 15000); } });
  await attempt("app", async () => {
    if (appProcess()) spawnSync("/usr/bin/osascript", ["-e", `tell application id "${APP_ID}" to quit`], { timeout: 20000 });
    const owned = () => processes().filter((p) => p.args.startsWith(work + path.sep) || p.args.includes(APP_ID));
    const end = Date.now() + 10000;
    while (owned().length && Date.now() < end) await delay(250);
    for (const p of owned()) { try { process.kill(p.pid, "SIGKILL"); } catch {} }
  });
  if (server) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
  await attempt("logs", async () => {
    for (const dir of [library("Logs", PRODUCT), path.join(userData, "logs")]) {
      if (fs.existsSync(dir)) fs.cpSync(dir, path.join(reports, "app-logs", path.basename(path.dirname(dir)) + "-" + path.basename(dir)), { recursive: true });
    }
  });
  await attempt("keychain", async () => { if (fs.existsSync(keychain)) await run("Delete keychain", "security", ["delete-keychain", keychain]); });
  await attempt("safe storage", async () => {
    const service = `${PRODUCT} Safe Storage`;
    if (spawnSync("security", ["find-generic-password", "-s", service]).status === 0) {
      spawnSync("security", ["delete-generic-password", "-s", service]);
      result.safeStorageItemRemoved = true;
    }
  });
  await attempt("launch services", async () => {
    const lsregister = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
    const bundles = spawnSync("/usr/bin/find", [work, "-name", "*.app", "-maxdepth", "4", "-type", "d"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
    for (const bundle of bundles) spawnSync(lsregister, ["-u", bundle]);
  });
  await attempt("footprint", async () => { for (const target of footprint) fs.rmSync(target, { recursive: true, force: true }); });
  if (!errors.length) await attempt("work", async () => fs.rmSync(work, { recursive: true, force: true }));
  json(path.join(reports, "cleanup.json"), { passed: errors.length === 0, errors, workRemoved: !fs.existsSync(work), footprintRemoved: footprint.every((t) => !fs.existsSync(t)) });
  if (errors.length) throw new Error(`cleanup incomplete: ${errors.join("; ")}`);
}

try {
  await main();
} catch (error) {
  result.error = error.stack;
  console.error(error.stack);
} finally {
  clearTimeout(watchdog);
  try { await cleanup(); } catch (error) { result.passed = false; result.cleanupError = error.message; console.error(error.message); }
  json(path.join(reports, "result.json"), result);
  console.log(`${result.passed ? "PASS" : "FAIL"}: release E2E; reports: ${reports}`);
  process.exitCode = result.passed ? 0 : 1;
}
