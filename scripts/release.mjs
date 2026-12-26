#!/usr/bin/env node

// The release page of one PixivBiu version (.github/workflows/release.yml):
// one vX.Y.Z tag publishes the core archives, the desktop installers, and their
// update metadata together, titled by the tag alone. This script verifies the
// draft holds exactly the expected assets and renders its body: the English
// changelog, linking to its translations, followed by a download table built from
// the same asset names it verified. The translations also travel in the body,
// unseen, for the updaters (scripts/release-notes.mjs).

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { commentTranslation, fenceChangelog, readChangelog, releaseTagPattern } from "./release-notes.mjs";

const repositoryPattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const metadataNames = ["latest-mac.yml", "latest.yml", "latest-linux.yml"];

export function parseReleaseTag(tag) {
  const match = releaseTagPattern.exec(tag);
  if (!match) {
    throw new Error(
      `invalid release tag ${JSON.stringify(tag)}; expected vX.Y.Z, vX.Y.Z-alpha.N, or vX.Y.Z-beta.N`,
    );
  }
  const channel = match[4] ?? "stable";
  return { tag, version: tag.slice(1), channel, prerelease: channel !== "stable" };
}

// artifactNames mirrors the artifact templates in desktop/electron-builder.yml
// and the archive template in .goreleaser.yaml (whose PixivBiu_ prefix the core
// updater matches, so the two families never collide in one release).
export function artifactNames(version) {
  const desktop = `PixivBiu-Desktop-${version}`;
  const core = `PixivBiu_${version}`;
  return {
    macArmDmg: `${desktop}-darwin-arm64.dmg`,
    macX64Dmg: `${desktop}-darwin-x64.dmg`,
    macArmZip: `${desktop}-darwin-arm64.zip`,
    macX64Zip: `${desktop}-darwin-x64.zip`,
    windowsSetup: `${desktop}-windows-x64-setup.exe`,
    linuxAppImage: `${desktop}-linux-x86_64.AppImage`,
    linuxDeb: `${desktop}-linux-amd64.deb`,
    linuxRpm: `${desktop}-linux-x86_64.rpm`,
    coreMacArm: `${core}_darwin_arm64.tar.gz`,
    coreMacX64: `${core}_darwin_amd64.tar.gz`,
    coreWindowsX64: `${core}_windows_amd64.zip`,
    coreWindowsArm: `${core}_windows_arm64.zip`,
    coreLinuxX64: `${core}_linux_amd64.tar.gz`,
    coreLinuxArm: `${core}_linux_arm64.tar.gz`,
  };
}

// The download table: one row per platform, one column per product, one badge
// per file. A badge reads as format + architecture; the columns say which
// product a file belongs to, and a note under the table says what each is.
const downloadRows = [
  {
    platform: "macOS",
    color: "000000",
    logo: "apple",
    core: [
      ["tar.gz", "Apple Silicon", "coreMacArm"],
      ["tar.gz", "Intel", "coreMacX64"],
    ],
    desktop: [
      ["DMG", "Apple Silicon", "macArmDmg"],
      ["DMG", "Intel", "macX64Dmg"],
    ],
  },
  {
    platform: "Windows",
    color: "0078d4",
    core: [
      ["zip", "x64", "coreWindowsX64"],
      ["zip", "ARM64", "coreWindowsArm"],
    ],
    desktop: [["Setup", "x64", "windowsSetup"]],
  },
  {
    platform: "Linux",
    color: "e95420",
    logo: "linux",
    core: [
      ["tar.gz", "x64", "coreLinuxX64"],
      ["tar.gz", "ARM64", "coreLinuxArm"],
    ],
    desktop: [
      ["AppImage", "x64", "linuxAppImage"],
      ["Deb", "x64", "linuxDeb", "debian"],
      ["Rpm", "x64", "linuxRpm", "redhat"],
    ],
  },
];

const productNote = [
  "> **Core** has the full frontend and backend, for lightweight, self-managed or server use; **Desktop** wraps Core with exactly the same features, for desktop systems.",
  ">",
  "> **Core** 拥有完整前后端功能，适合轻量、可控、服务器的使用需求；**Desktop** 是对 Core 使用的封装，功能上与 Core 完全相同，适合桌面系统使用。",
].join("\n");

// The language line of the READMEs, in the same languages, linking to the
// changelog files of this tag. Every translation reaches the app regardless.
const linkedLocales = { "zh-CN": "简体中文", ja: "日本語" };

function renderLanguages(info, repository) {
  const links = Object.entries(linkedLocales).map(
    ([locale, name]) => `[${name}](https://github.com/${repository}/blob/${info.tag}/docs/changelog/${info.tag}/${locale}.md)`,
  );
  return ["**English**", ...links].join(" · ");
}

function assertRepository(repository) {
  if (!repositoryPattern.test(repository)) {
    throw new Error(`invalid repository ${JSON.stringify(repository)}; expected owner/name`);
  }
}

// shields.io static badge: "-" and "_" are separators there, so they double.
function badge(label, message, color, logo, href) {
  const part = (text) => encodeURIComponent(text.replaceAll("-", "--").replaceAll("_", "__"));
  const query = `${logo ? `logo=${logo}&logoColor=white&` : ""}labelColor=555555`;
  const image = `https://img.shields.io/badge/${part(label)}-${part(message)}-${color}?${query}`;
  return `[![${label} ${message}](${image})](${href})`;
}

export function renderReleaseBody(info, repository, changelog, translations = {}) {
  assertRepository(repository);
  if (typeof changelog !== "string" || changelog.trim() === "") {
    throw new Error("release changelog must be non-empty Markdown");
  }
  const names = artifactNames(info.version);
  const download = (name) =>
    `https://github.com/${repository}/releases/download/${encodeURIComponent(info.tag)}/${encodeURIComponent(name)}`;
  const rows = downloadRows.map(({ platform, color, logo, core, desktop }) => {
    const cell = (files) =>
      files.map(([label, message, key, fileLogo]) => badge(label, message, color, fileLogo ?? logo, download(names[key]))).join("<br>");
    return `| ${platform} | ${cell(core)} | ${cell(desktop)} |`;
  });
  const image = `ghcr.io/${repository.split("/")[0].toLowerCase()}/pixivbiu:${info.version}`;

  const locales = Object.keys(translations);
  return [
    ...(locales.length > 0 ? [renderLanguages(info, repository), ""] : []),
    fenceChangelog(changelog),
    // GitHub gives release headings no ids; this anchor lets links such as
    // /releases/latest#user-content-download land on the table.
    '<a id="download"></a>',
    "",
    "## Download",
    "",
    "| Platform | Core | Desktop |",
    "| --- | --- | --- |",
    ...rows,
    `| Docker | \`docker pull ${image}\` | |`,
    "",
    productNote,
    "",
    ...locales.map((locale) => commentTranslation(translations[locale], locale)),
  ].join("\n");
}

function parseUpdateMetadata(contents, filename) {
  let version = "";
  const urls = [];
  for (const line of contents.split(/\r?\n/)) {
    const versionMatch = /^version:\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line);
    if (versionMatch) version = versionMatch[1];
    const urlMatch = /^\s*-\s+url:\s*(?:"([^"]+)"|'([^']+)'|(\S+))\s*$/.exec(line);
    if (urlMatch) urls.push(urlMatch[1] ?? urlMatch[2] ?? urlMatch[3]);
  }
  if (!version) throw new Error(`${filename} has no top-level version`);
  return { version, urls };
}

function assertExactMembers(actual, expected, label) {
  const actualSorted = [...actual].sort();
  const expectedSorted = [...expected].sort();
  if (
    actualSorted.length !== expectedSorted.length ||
    actualSorted.some((value, index) => value !== expectedSorted[index])
  ) {
    throw new Error(`${label} contains ${JSON.stringify(actualSorted)}; expected ${JSON.stringify(expectedSorted)}`);
  }
}

// expectedAssets is the complete asset list of a release: what users download,
// what the core updater verifies, and what electron-updater reads.
export function expectedAssets(version) {
  const names = artifactNames(version);
  return [
    ...Object.values(names),
    "checksums.txt",
    "checksums.txt.minisig",
    ...metadataNames,
    ...[names.macArmDmg, names.macX64Dmg, names.macArmZip, names.macX64Zip, names.windowsSetup].map(
      (name) => `${name}.blockmap`,
    ),
  ];
}

export function verifyRelease({ tag, repository, assets, metadata, changelog, translations }) {
  const info = parseReleaseTag(tag);
  if (!Array.isArray(assets) || assets.some((name) => typeof name !== "string" || name.length === 0)) {
    throw new Error("release asset manifest must be an array of non-empty filenames");
  }
  const duplicates = assets.filter((name, index) => assets.indexOf(name) !== index);
  if (duplicates.length > 0) {
    throw new Error(`release asset manifest contains duplicate names: ${[...new Set(duplicates)].join(", ")}`);
  }

  const required = expectedAssets(info.version);
  const assetSet = new Set(assets);
  const missing = required.filter((name) => !assetSet.has(name));
  if (missing.length > 0) throw new Error(`release is missing required assets: ${missing.join(", ")}`);
  const requiredSet = new Set(required);
  const unexpected = assets.filter((name) => !requiredSet.has(name));
  if (unexpected.length > 0) throw new Error(`release contains unexpected assets: ${unexpected.join(", ")}`);

  const names = artifactNames(info.version);
  const expectedMetadata = {
    "latest-mac.yml": [names.macX64Zip, names.macArmZip, names.macX64Dmg, names.macArmDmg],
    "latest.yml": [names.windowsSetup],
    "latest-linux.yml": [names.linuxAppImage, names.linuxDeb, names.linuxRpm],
  };
  for (const filename of metadataNames) {
    if (typeof metadata[filename] !== "string") throw new Error(`missing downloaded update metadata ${filename}`);
    const parsed = parseUpdateMetadata(metadata[filename], filename);
    // Without embedded notes electron-updater falls back to scraping the whole
    // release page (download table included) from the GitHub Atom feed.
    if (!/^releaseNotes:/m.test(metadata[filename])) {
      throw new Error(`${filename} has no releaseNotes; package with -c.releaseInfo.releaseNotesFile`);
    }
    if (parsed.version !== info.version) {
      throw new Error(`${filename} version is ${JSON.stringify(parsed.version)}; expected ${JSON.stringify(info.version)}`);
    }
    assertExactMembers(parsed.urls, expectedMetadata[filename], `${filename} files`);
  }

  return { info, body: renderReleaseBody(info, repository, changelog, translations) };
}

function usage() {
  return [
    "usage:",
    "  node scripts/release.mjs body <tag> <repo> <changelog> <body-output>",
    "  node scripts/release.mjs verify <tag> <repo> <assets-json> <metadata-dir> <changelog> <body-output>",
  ].join("\n");
}

// The translations written for this tag; none when its changelog was generated.
function readTranslations(tag) {
  const { en: _, ...translations } = readChangelog(tag) ?? {};
  return translations;
}

function main(argv) {
  const [command, ...args] = argv;
  if (command === "body" && args.length === 4) {
    const [tag, repository, changelogPath, bodyPath] = args;
    const changelog = fs.readFileSync(changelogPath, "utf8");
    fs.writeFileSync(bodyPath, renderReleaseBody(parseReleaseTag(tag), repository, changelog, readTranslations(tag)));
    return;
  }
  if (command === "verify" && args.length === 6) {
    const [tag, repository, assetsPath, metadataDir, changelogPath, bodyPath] = args;
    const assets = JSON.parse(fs.readFileSync(assetsPath, "utf8"));
    const metadata = Object.fromEntries(
      metadataNames.map((filename) => [filename, fs.readFileSync(path.join(metadataDir, filename), "utf8")]),
    );
    const changelog = fs.readFileSync(changelogPath, "utf8");
    const result = verifyRelease({ tag, repository, assets, metadata, changelog, translations: readTranslations(tag) });
    fs.writeFileSync(bodyPath, result.body, "utf8");
    process.stdout.write(`verified ${assets.length} assets for ${tag}\n`);
    return;
  }
  throw new Error(usage());
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`release validation failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
