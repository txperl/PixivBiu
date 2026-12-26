import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  changelogEndMarker,
  changelogStartMarker,
  commentTranslation,
  fenceChangelog,
  changelogLocales,
  generateChangelog,
  groupLabels,
  parseCommitSubject,
  readChangelog,
  releaseTagPattern,
  renderChangelog,
} from "./release-notes.mjs";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "release-notes.mjs");

test("conventional subjects parse type, scope, and breaking marker", () => {
  assert.deepEqual(parseCommitSubject("feat(desktop)!: drop legacy flag"), {
    type: "feat",
    scope: "desktop",
    breaking: true,
    description: "drop legacy flag",
  });
  assert.equal(parseCommitSubject("fix: plain").scope, "");
  assert.equal(parseCommitSubject("Update README"), undefined);
});

test("changelog leads with highlights, groups user-facing changes, and never renders empty", () => {
  const commit = (subject) => parseCommitSubject(subject);
  const notes = renderChangelog({
    highlights: "A big one.",
    commits: [
      commit("fix: repair b"),
      commit("feat(desktop): add a"),
      commit("chore(desktop): pin core"),
      commit("refactor: tidy"),
      commit("perf: faster c"),
      commit("feat!: remove d"),
      commit("feat(desktop): add a"),
    ],
  });
  assert.equal(
    notes,
    ["A big one.", "### New\n\n- Add a\n- **Breaking:** Remove d", "### Improved\n\n- Faster c", "### Fixed\n\n- Repair b\n"].join(
      "\n\n",
    ),
  );
  assert.equal(renderChangelog({}), "Maintenance release with internal improvements.\n");
  assert.equal(renderChangelog({ initial: true }), "Initial release.\n");
});

test("dependency bumps collapse into one Fixed line", () => {
  const commits = ["fix(deps): bump chi", "fix(deps): patch Go toolchain", "feat(deps): upgrade electron"].map(
    parseCommitSubject,
  );
  assert.equal(renderChangelog({ commits }), "### Fixed\n\n- Security and dependency updates\n");
  assert.equal(
    renderChangelog({ commits: [parseCommitSubject("fix: repair b"), ...commits] }),
    "### Fixed\n\n- Repair b\n- Security and dependency updates\n",
  );
});

test("the changelog and its translations use the updaters' markers", () => {
  assert.equal(fenceChangelog("- A\n"), `${changelogStartMarker}\n\n- A\n\n${changelogEndMarker}\n`);
  assert.equal(
    commentTranslation("- 甲\n", "zh-CN"),
    "<!-- pixivbiu:changelog:zh-CN\n\n- 甲\n\n-->\n",
  );
});

test("every changelog in docs/changelog is complete", () => {
  const root = path.resolve(path.dirname(script), "..");
  const entries = fs.readdirSync(path.join(root, "docs/changelog")).filter((name) => name !== "README.md" && !name.startsWith("."));
  for (const tag of entries) {
    assert.match(tag, releaseTagPattern, `docs/changelog/${tag} is not named after a release tag`);
    assert.deepEqual(Object.keys(readChangelog(tag, root)), changelogLocales());
  }
});

test("a written changelog must match across languages", (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "pixivbiu-changelog-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const dir = path.join(cwd, "docs/changelog/v3.2.0");
  const valid = Object.fromEntries(
    changelogLocales().map((locale) => {
      const [added, , fixed] = groupLabels(locale);
      return [locale, `Lead (${locale}).\n\n### ${added}\n\n- A\n- B\n\n### ${fixed}\n\n- C\n`];
    }),
  );
  const write = (files) => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const [locale, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, `${locale}.md`), text);
  };
  const read = () => readChangelog("v3.2.0", cwd);

  assert.equal(read(), undefined, "not written");
  write(Object.fromEntries(Object.entries(valid).map(([locale, text]) => [locale, text.replaceAll("\n", "\r\n")])));
  assert.deepEqual(read(), valid);
  assert.equal(generateChangelog({ tag: "v3.2.0", previous: "v3.1.0", cwd }), valid.en, "written notes replace the commits");

  const { ja: _, ...withoutJapanese } = valid;
  write(withoutJapanese);
  assert.throws(read, /missing ja\.md/);
  for (const [override, message] of [
    [{ fr: "- A\n" }, /unexpected fr\.md/],
    [{ ja: "\n" }, /ja\.md is empty/],
    [{ ja: valid.en }, /ja\.md: unexpected heading "### New"/],
    [{ ja: `## v3.2.0\n\n${valid.ja}` }, /unexpected heading "## v3\.2\.0"/],
    [{ ja: valid.ja.replace("- B\n", "") }, /ja\.md has highlights, New \(1\), Fixed \(1\); en\.md has highlights, New \(2\), Fixed \(1\)/],
    [{ ja: valid.ja.replace("Lead (ja).\n\n", "") }, /ja\.md has New \(2\)/],
    [{ ja: `${valid.ja}\n${changelogEndMarker}\n` }, /must not contain HTML comments/],
    [{ ja: `${valid.ja}\n-->\n` }, /must not contain HTML comments/],
  ]) {
    write({ ...valid, ...override });
    assert.throws(read, message);
  }
});

test("the changelog reads every user-facing commit between release tags", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixivbiu-notes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  git("config", "tag.gpgsign", "false");
  const commit = (subject) => git("commit", "--allow-empty", "-q", "-m", subject);

  commit("feat: first");
  git("tag", "v3.1.0");
  commit("feat(viewer): add fullscreen artwork preview");
  commit("feat(desktop): start faster");
  commit("fix(search): page every sort");
  commit("docs: readme");
  git("tag", "-a", "v3.2.0", "-m", "Fullscreen preview is here.");

  assert.equal(
    generateChangelog({ tag: "v3.2.0", previous: "v3.1.0", cwd: dir }),
    "Fullscreen preview is here.\n\n### New\n\n- Add fullscreen artwork preview\n- Start faster\n\n### Fixed\n\n- Page every sort\n",
  );
  assert.equal(generateChangelog({ tag: "v3.1.0", cwd: dir }), "Initial release.\n");
  assert.throws(() => generateChangelog({ tag: "desktop-v1.0.0", cwd: dir }), /invalid release tag/);
  assert.throws(() => generateChangelog({ tag: "v3.2.0-rc.1", cwd: dir }), /invalid release tag/);
  assert.throws(() => generateChangelog({ tag: "v3.2.0", previous: "nope", cwd: dir }), /invalid previous tag/);

  const out = path.join(dir, "notes.md");
  execFileSync(process.execPath, [script, "v3.2.0", "v3.1.0", out], { cwd: dir });
  assert.equal(fs.readFileSync(out, "utf8"), generateChangelog({ tag: "v3.2.0", previous: "v3.1.0", cwd: dir }));
});
