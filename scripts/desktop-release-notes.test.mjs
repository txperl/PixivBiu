import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { commentTranslation, fenceChangelog } from "./release-notes.mjs";

const require = createRequire(import.meta.url);
const {
    CHANGELOG_END,
    CHANGELOG_START,
    collectReleaseNotes,
    extractNotes,
    parseFeedRepository,
    parseVersion,
} = require("../desktop/dist/release-notes.js");

const body = (notes) => `Intro\n\n## What's changed\n\n${CHANGELOG_START}\n\n${notes}\n\n${CHANGELOG_END}\n\n## Downloads\n\n| table |`;
const release = (tag, notes, extra = {}) => ({ tag_name: tag, draft: false, body: notes === null ? "legacy body" : body(notes), ...extra });

const lexCompare = (a, b) => a.map((x, i) => x - b[i]).find((d) => d !== 0) ?? 0;

test("desktop versions order alpha < beta < stable", () => {
    const order = ["1.0.0-alpha.1", "1.0.0-alpha.2", "1.0.0-beta.1", "1.0.0", "1.0.1", "1.1.0-alpha.1"];
    for (let i = 1; i < order.length; i++) {
        const cmp = lexCompare(parseVersion(order[i - 1]).precedence, parseVersion(order[i]).precedence);
        assert.ok(cmp < 0, `${order[i - 1]} < ${order[i]}`);
    }
    assert.equal(parseVersion("v1.2.3").prerelease, false);
    assert.equal(parseVersion("1.2.3-beta.2").prerelease, true);
    assert.equal(parseVersion("1.2.3-rc.1"), undefined);
});

test("changelogs are extracted only between markers, by locale", () => {
    assert.deepEqual(extractNotes(body("### Features\n\n- A")), { en: "### Features\n\n- A" });
    assert.equal(extractNotes("no markers here"), undefined);
    assert.equal(extractNotes(`${CHANGELOG_START}\n\n${CHANGELOG_END}`), undefined);
    assert.equal(extractNotes(`${CHANGELOG_START} unterminated`), undefined);
    assert.equal(extractNotes(null), undefined);

    const translated = `${fenceChangelog("- A")}\n## Download\n\n${commentTranslation("- 甲", "zh-CN")}\n${commentTranslation("- あ", "ja")}`;
    assert.deepEqual(extractNotes(translated), { en: "- A", "zh-CN": "- 甲", ja: "- あ" });
    assert.deepEqual(extractNotes(translated.replaceAll("\n", "\r\n")), { en: "- A", "zh-CN": "- 甲", ja: "- あ" });
    assert.deepEqual(extractNotes(`${fenceChangelog("- A")}<!-- pixivbiu:changelog:ja\n\nunterminated`), { en: "- A" });
    assert.equal(extractNotes(commentTranslation("- 甲", "zh-CN")), undefined, "a translation never stands in for English");
});

const collect = (...args) => collectReleaseNotes(...args)?.map(({ version, notes }) => [version, notes.en]);

test("skipped versions are collected newest first", () => {
    const releases = [
        release("v1.0.1", "- one"),
        release("v1.0.3", "- three"),
        release("v1.0.4", "- four (newer than offered)"),
        release("v1.0.2", "- two"),
        release("v1.0.0", "- zero (installed)"),
        release("v1.0.5", "- draft", { draft: true }),
    ];
    assert.deepEqual(collect(releases, "1.0.0", "1.0.3"), [["v1.0.3", "- three"], ["v1.0.2", "- two"], ["v1.0.1", "- one"]]);
});

test("stable users skip intermediate prereleases; prerelease users see them", () => {
    const releases = [
        release("v1.1.0", "- stable"),
        release("v1.1.0-beta.1", "- beta"),
        release("v1.0.1", "- patch"),
    ];
    assert.deepEqual(collect(releases, "1.0.0", "1.1.0"), [["v1.1.0", "- stable"], ["v1.0.1", "- patch"]]);
    assert.deepEqual(collect(releases, "1.1.0-alpha.1", "1.1.0"), [["v1.1.0", "- stable"], ["v1.1.0-beta.1", "- beta"]]);
});

test("a single hop still brings its translations; without the offered release's notes the embedded ones stay", () => {
    const translated = { tag_name: "v1.0.2", draft: false, body: `${fenceChangelog("- two")}${commentTranslation("- 二", "zh-CN")}` };
    assert.deepEqual(collectReleaseNotes([translated], "1.0.1", "1.0.2"), [{ version: "v1.0.2", notes: { en: "- two", "zh-CN": "- 二" } }]);
    assert.equal(collect([release("v1.0.2", null), release("v1.0.1", "- one")], "1.0.0", "1.0.2"), undefined, "offered body has no markers");
    assert.equal(collect([translated], "1.0.2", "1.0.2"), undefined, "not newer");
    assert.equal(collect([translated], "dev", "1.0.2"), undefined, "unparseable current");
});

test("feed repository comes from the packaged app-update.yml", () => {
    const yml = "owner: txperl\nrepo: PixivBiu\nprovider: github\nreleaseType: draft\nupdaterCacheDirName: pixivbiu-updater\n";
    assert.deepEqual(parseFeedRepository(yml), { owner: "txperl", repo: "PixivBiu" });
    assert.equal(parseFeedRepository(yml.replace("provider: github", "provider: generic")), undefined);
    assert.equal(parseFeedRepository("provider: github\nowner: x\n"), undefined);
});
