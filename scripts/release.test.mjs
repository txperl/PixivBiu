import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { changelogEndMarker, changelogLocales, changelogStartMarker } from "./release-notes.mjs";
import { artifactNames, expectedAssets, parseReleaseTag, renderReleaseBody, verifyRelease } from "./release.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const changelog = "### New\n\n- Add a thing\n";

function fixture(tag = "v3.2.0") {
  const { version } = parseReleaseTag(tag);
  const names = artifactNames(version);
  const notes = "releaseNotes: |-\n  ### New\n";
  const metadata = {
    "latest-mac.yml": `version: ${version}\nfiles:\n  - url: ${names.macX64Zip}\n  - url: ${names.macArmZip}\n  - url: ${names.macX64Dmg}\n  - url: ${names.macArmDmg}\n${notes}`,
    "latest.yml": `version: ${version}\nfiles:\n  - url: ${names.windowsSetup}\n${notes}`,
    "latest-linux.yml": `version: ${version}\nfiles:\n  - url: ${names.linuxAppImage}\n  - url: ${names.linuxDeb}\n  - url: ${names.linuxRpm}\n${notes}`,
  };
  return { tag, repository: "txperl/PixivBiu", assets: expectedAssets(version), metadata, changelog };
}

test("release tags map to a version and channel", () => {
  assert.deepEqual(parseReleaseTag("v3.2.0"), { tag: "v3.2.0", version: "3.2.0", channel: "stable", prerelease: false });
  assert.deepEqual(parseReleaseTag("v3.2.0-alpha.3"), { tag: "v3.2.0-alpha.3", version: "3.2.0-alpha.3", channel: "alpha", prerelease: true });
  assert.deepEqual(parseReleaseTag("v3.2.0-beta.2"), { tag: "v3.2.0-beta.2", version: "3.2.0-beta.2", channel: "beta", prerelease: true });
});

test("release tags reject retired and malformed shapes", () => {
  for (const tag of ["desktop-v1.2.0", "v3.2.0-rc.1", "v3.2.0-preview.1", "v3.2.0-alpha", "v3.2.0-beta.01", "v03.2.0", "3.2.0"]) {
    assert.throws(() => parseReleaseTag(tag), /invalid release tag/, tag);
  }
});

test("electron-builder artifact templates match the verified release contract", () => {
  const config = fs.readFileSync(path.join(repositoryRoot, "desktop/electron-builder.yml"), "utf8");
  assert.match(config, /artifactName: \$\{productName\}-Desktop-\$\{version\}-darwin-\$\{arch\}\.\$\{ext\}/);
  assert.match(config, /artifactName: \$\{productName\}-Desktop-\$\{version\}-windows-\$\{arch\}-setup\.\$\{ext\}/);
  assert.match(config, /artifactName: \$\{productName\}-Desktop-\$\{version\}-linux-\$\{arch\}\.\$\{ext\}/);
});

test("desktop toolchain and package hardening stay on the supported contract", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(repositoryRoot, "desktop/package.json"), "utf8"),
  );
  assert.equal(manifest.homepage, "https://biu.tls.moe");
  assert.equal(manifest.desktopName, "moe.tls.pixivbiu");
  assert.equal(manifest.engines.node, ">=22.12.0");
  assert.equal(manifest.devDependencies.electron, "^44.11.6");
  assert.equal(manifest.devDependencies["@types/node"], "^24.13.3");

  const config = fs.readFileSync(path.join(repositoryRoot, "desktop/electron-builder.yml"), "utf8");
  assert.match(config, /electronFuses:\r?\n(?: {2}.+\r?\n)+/);
  for (const fuse of [
    "runAsNode: false",
    "enableCookieEncryption: true",
    "enableNodeOptionsEnvironmentVariable: false",
    "enableNodeCliInspectArguments: false",
    "enableEmbeddedAsarIntegrityValidation: true",
    "onlyLoadAppFromAsar: true",
    "grantFileProtocolExtraPrivileges: false",
  ]) {
    assert.ok(config.includes(`  ${fuse}`), fuse);
  }
  assert.match(config, /minimumSystemVersion: "13\.0"/);
  assert.match(config, /syncDesktopName: true/);
  assert.match(config, /desktop:\r?\n {4}entry:\r?\n {6}Keywords:/);
});

test("desktop packaging has a real cross-platform application icon", () => {
  const config = fs.readFileSync(path.join(repositoryRoot, "desktop/electron-builder.yml"), "utf8");
  assert.equal(config.match(/^\s+icon: icon\.icns$/gm)?.length, 1);
  assert.equal(config.match(/^\s+icon: icon\.ico$/gm)?.length, 1);
  assert.equal(config.match(/^\s+icon: icon\.png$/gm)?.length, 1);
  assert.match(config, /from: build\/icon\.png\r?\n\s+to: icon\.png/);
  assert.match(config, /from: build\/icon\.ico\r?\n\s+to: icon\.ico/);

  const icon = fs.readFileSync(path.join(repositoryRoot, "desktop/build/icon.png"));
  assert.deepEqual(icon.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const width = icon.readUInt32BE(16);
  const height = icon.readUInt32BE(20);
  assert.equal(width, height);
  assert.ok(width >= 512, `icon must be at least 512x512, got ${width}x${height}`);

  const macIcon = fs.readFileSync(path.join(repositoryRoot, "desktop/build/icon.icns"));
  assert.equal(macIcon.subarray(0, 4).toString("ascii"), "icns");
  assert.equal(macIcon.readUInt32BE(4), macIcon.length);

  const windowsIcon = fs.readFileSync(path.join(repositoryRoot, "desktop/build/icon.ico"));
  assert.deepEqual(windowsIcon.subarray(0, 4), Buffer.from([0x00, 0x00, 0x01, 0x00]));
  assert.ok(windowsIcon.readUInt16LE(4) >= 1, "Windows ICO must contain at least one image");
});

test("shipped icons are the packaged Figma exports", () => {
  const read = (file) => fs.readFileSync(path.join(repositoryRoot, file));
  const source = "desktop/build/icon-src";
  // Stale outputs mean scripts/build-icons.mjs was not re-run after an export.
  assert.deepEqual(read("desktop/build/icon.png"), read(`${source}/icon-512.png`));
  assert.deepEqual(read("frontend/public/favicon.png"), read(`${source}/web-favicon-64.png`));
  assert.deepEqual(read("frontend/src/assets/logo.png"), read(`${source}/web-logo-120.png`));
  assert.deepEqual(read("desktop/build/trayTemplate.png"), read(`${source}/tray-template-18.png`));
  assert.deepEqual(read("desktop/build/trayTemplate@2x.png"), read(`${source}/tray-template-36.png`));

  const ico = read("desktop/build/icon.ico");
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => ico[6 + index * 16] || 256);
  assert.deepEqual(sizes, [256, 96, 72, 64, 48, 40, 36, 32, 30, 24, 20, 16]);
  const largest = ico.subarray(ico.readUInt32LE(18), ico.readUInt32LE(18) + ico.readUInt32LE(14));
  assert.deepEqual(largest, read(`${source}/ico-256.png`));
});

test("the release body leads with the changelog, then a platform by product download table", () => {
  const body = renderReleaseBody(parseReleaseTag("v3.2.0-beta.1"), "txperl/PixivBiu", changelog);
  assert.ok(body.startsWith(`${changelogStartMarker}\n\n### New\n\n- Add a thing\n\n${changelogEndMarker}\n`));
  assert.ok(body.indexOf(changelogEndMarker) < body.indexOf("## Download"));

  assert.ok(body.includes("| Platform | Core | Desktop |\n| --- | --- | --- |\n"));
  const rows = body.split("\n").filter((line) => line.startsWith("| ") && !line.startsWith("| Platform") && !line.startsWith("| ---"));
  const cells = rows.map((row) => row.split("|").slice(1, -1).map((cell) => cell.trim()));
  assert.deepEqual(cells.map(([platform]) => platform), ["macOS", "Windows", "Linux", "Docker"]);
  const count = (cell) => (cell === "" ? 0 : cell.split("<br>").length);
  assert.deepEqual(cells.map(([, core, desktop]) => [count(core), count(desktop)]), [[2, 2], [2, 1], [2, 3], [1, 0]]);
  for (const [, core, desktop] of cells.slice(0, 3)) {
    assert.ok(desktop.includes("PixivBiu-Desktop-") && !desktop.includes("PixivBiu_"), "desktop column holds desktop files only");
    assert.ok(core.includes("PixivBiu_") && !core.includes("PixivBiu-Desktop-"), "core column holds core archives only");
  }
  assert.equal(cells[3][1], "`docker pull ghcr.io/txperl/pixivbiu:3.2.0-beta.1`");
  assert.ok(body.trimEnd().endsWith("适合桌面系统使用。"), "a note under the table says what each product is, in English then Chinese");

  // Every badge links to an exact asset of this tag, in the source repository.
  const links = [...body.matchAll(/\]\((https:\/\/github\.com\/[^)]+)\)/g)].map((match) => match[1]);
  const names = artifactNames("3.2.0-beta.1");
  assert.deepEqual(
    links.map((link) => decodeURIComponent(link.split("/").pop())).sort(),
    Object.values(names).filter((name) => !name.endsWith(".zip") || name.includes("_windows_")).sort(),
  );
  for (const link of links) assert.ok(link.startsWith("https://github.com/txperl/PixivBiu/releases/download/v3.2.0-beta.1/"));

  // shields.io treats - and _ as separators; arch labels carry no captions.
  assert.ok(body.includes("https://img.shields.io/badge/DMG-Apple%20Silicon-000000?logo=apple&logoColor=white&labelColor=555555"));
  assert.ok(body.includes("https://img.shields.io/badge/Deb-x64-e95420?logo=debian&"));
  assert.ok(body.includes("https://img.shields.io/badge/Setup-x64-0078d4?labelColor=555555"));
  assert.doesNotMatch(body, /\[!WARNING\]/);
});

test("translations fold between the English changelog and the downloads", () => {
  const info = parseReleaseTag("v3.2.0");
  const body = renderReleaseBody(info, "txperl/PixivBiu", changelog, { "zh-CN": "- 甲\n", ja: "- あ\n" });
  const plain = renderReleaseBody(info, "txperl/PixivBiu", changelog);
  const english = plain.slice(0, plain.indexOf('<a id="download">'));
  const folded = [
    "<details>\n<summary>简体中文</summary>\n\n<!-- pixivbiu:changelog:zh-CN:start -->\n\n- 甲\n\n<!-- pixivbiu:changelog:zh-CN:end -->\n\n</details>\n\n",
    "<details>\n<summary>日本語</summary>\n\n<!-- pixivbiu:changelog:ja:start -->\n\n- あ\n\n<!-- pixivbiu:changelog:ja:end -->\n\n</details>\n\n",
  ].join("");
  assert.equal(body, english + folded + plain.slice(english.length));
  // Apps before v3.3.0 read from the first start marker to the first end marker.
  const legacy = body.slice(body.indexOf(changelogStartMarker) + changelogStartMarker.length, body.indexOf(changelogEndMarker));
  assert.equal(legacy.trim(), changelog.trim());
  assert.throws(() => renderReleaseBody(info, "txperl/PixivBiu", changelog, { fr: "- A" }), /no display name/);
  for (const locale of changelogLocales().filter((name) => name !== "en")) {
    assert.doesNotThrow(() => renderReleaseBody(info, "txperl/PixivBiu", changelog, { [locale]: "- A" }), locale);
  }
});

test("a complete release verifies and renders its body", () => {
  const result = verifyRelease(fixture("v3.2.0-beta.1"));
  assert.equal(result.info.channel, "beta");
  assert.match(result.body, /PixivBiu-Desktop-3\.2\.0-beta\.1-windows-x64-setup\.exe/);
  assert.match(result.body, /PixivBiu_3\.2\.0-beta\.1_linux_arm64\.tar\.gz/);
});

test("verification refuses missing, duplicate, and unexpected assets", () => {
  const missing = fixture();
  missing.assets = missing.assets.filter((name) => !name.endsWith("-darwin-arm64.dmg"));
  assert.throws(() => verifyRelease(missing), /missing required assets/);

  const unsigned = fixture();
  unsigned.assets = unsigned.assets.filter((name) => name !== "checksums.txt.minisig");
  assert.throws(() => verifyRelease(unsigned), /missing required assets: checksums\.txt\.minisig/);

  const duplicate = fixture();
  duplicate.assets.push(duplicate.assets[0]);
  assert.throws(() => verifyRelease(duplicate), /duplicate names/);

  const stale = fixture();
  stale.assets.push("PixivBiu-latest-windows.exe");
  assert.throws(() => verifyRelease(stale), /unexpected assets/);
});

test("verification refuses update metadata drift", () => {
  const wrongVersion = fixture();
  wrongVersion.metadata["latest.yml"] = wrongVersion.metadata["latest.yml"].replace("version: 3.2.0", "version: 3.2.1");
  assert.throws(() => verifyRelease(wrongVersion), /version is "3.2.1"/);

  const wrongUrl = fixture();
  wrongUrl.metadata["latest-linux.yml"] = wrongUrl.metadata["latest-linux.yml"].replace(".AppImage", "-wrong.AppImage");
  assert.throws(() => verifyRelease(wrongUrl), /latest-linux\.yml files contains/);

  const noNotes = fixture();
  noNotes.metadata["latest-mac.yml"] = noNotes.metadata["latest-mac.yml"].replace(/releaseNotes:[\s\S]*$/, "");
  assert.throws(() => verifyRelease(noNotes), /latest-mac\.yml has no releaseNotes/);

  const emptyChangelog = fixture();
  emptyChangelog.changelog = "  \n";
  assert.throws(() => verifyRelease(emptyChangelog), /changelog must be non-empty/);
});

test("asset names match the GoReleaser archive template and the core updater's prefix", () => {
  const goreleaser = fs.readFileSync(path.join(repositoryRoot, ".goreleaser.yaml"), "utf8");
  assert.match(goreleaser, /project_name: PixivBiu\b/);
  assert.match(goreleaser, /\{\{ \.ProjectName \}\}_\{\{ \.Version \}\}_\{\{ \.Os \}\}_\{\{ \.Arch \}\}/);
  const updater = fs.readFileSync(path.join(repositoryRoot, "internal/update/update.go"), "utf8");
  assert.ok(updater.includes('"PixivBiu_%s_%s_%s.%s"'));
});

test("release-notes markers match the desktop updater's stitching contract", () => {
  const notes = require("../desktop/dist/release-notes.js");
  assert.equal(notes.CHANGELOG_START, changelogStartMarker);
  assert.equal(notes.CHANGELOG_END, changelogEndMarker);
});
