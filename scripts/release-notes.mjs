#!/usr/bin/env node

// The changelog of one PixivBiu release (.github/workflows/release.yml). The
// same Markdown becomes the release page's changelog (scripts/release.mjs),
// the desktop updater's latest*.yml releaseNotes, and what the SPA's
// release-notes dialog displays:
//
//   Optional highlight paragraphs (no heading)
//   ### New / ### Improved / ### Fixed
//
// It is written by hand in every UI language (docs/changelog/<tag>/), or else
// generated in English from the release's commits.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Markers fence the changelog inside a GitHub release body so the updaters can
// extract it from the Releases API without the rest of the page. They hold
// English, the only language the page shows and older apps read; translations
// travel in comments (commentTranslation). Mirrored in
// desktop/src/release-notes.ts and internal/update/checker.go.
export const changelogStartMarker = "<!-- pixivbiu:changelog:start -->";
export const changelogEndMarker = "<!-- pixivbiu:changelog:end -->";

const conventionalSubjectPattern = /^(\w+)(?:\(([^)]*)\))?(!)?:\s*(.+)$/;
// Release tags are strict vX.Y.Z or vX.Y.Z-(alpha|beta).N: the channels both
// the core updater and electron-updater select. scripts/previous-tag.sh
// enforces the same shape.
export const releaseTagPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta)\.(0|[1-9]\d*))?$/;
const tagPattern =
  /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

// Only user-visible change types reach the changelog; the SPA maps these exact
// titles to localized labels (release-notes-markdown.tsx). Everything else
// (chore/ci/build/docs/test/style/refactor) is maintenance noise for users.
const changelogGroups = [
  { type: "feat", title: "New" },
  { type: "perf", title: "Improved" },
  { type: "fix", title: "Fixed" },
];
const dependencyLine = "- Security and dependency updates";

// parseCommitSubject reads a Conventional Commit subject. Non-conforming
// subjects return undefined and are left out of user-facing notes.
export function parseCommitSubject(subject) {
  const match = conventionalSubjectPattern.exec(subject.trim());
  if (!match) return undefined;
  return { type: match[1].toLowerCase(), scope: match[2] ?? "", breaking: Boolean(match[3]), description: match[4].trim() };
}

function commitLine(commit) {
  const text = commit.description[0].toUpperCase() + commit.description.slice(1);
  return commit.breaking ? `- **Breaking:** ${text}` : `- ${text}`;
}

// renderChangelog turns the selected commits into the user-facing changelog.
// Dependency bumps (`deps` scope) collapse into one Fixed line: users care
// that they happened, not which module moved.
export function renderChangelog({ highlights = "", commits = [], initial = false }) {
  const sections = [];
  const trimmedHighlights = highlights.trim();
  if (trimmedHighlights) sections.push(trimmedHighlights);

  const seen = new Set();
  let dependencies = false;
  for (const group of changelogGroups) {
    const lines = [];
    for (const commit of commits) {
      if (commit.type !== group.type) continue;
      if (commit.scope === "deps") {
        dependencies = true;
        continue;
      }
      const line = commitLine(commit);
      if (seen.has(line)) continue;
      seen.add(line);
      lines.push(line);
    }
    if (group.type === "fix" && dependencies) lines.push(dependencyLine);
    if (lines.length > 0) sections.push(`### ${group.title}\n\n${lines.join("\n")}`);
  }

  if (sections.length === 0) {
    sections.push(initial ? "Initial release." : "Maintenance release with internal improvements.");
  }
  return `${sections.join("\n\n")}\n`;
}

// fenceChangelog wraps the English changelog in the markers the updaters extract.
export function fenceChangelog(changelog) {
  return `${changelogStartMarker}\n\n${changelog.trim()}\n\n${changelogEndMarker}\n`;
}

// commentTranslation carries a translated changelog inside an HTML comment: the
// updaters read it from the release body, and the page doesn't show it.
export function commentTranslation(changelog, locale) {
  return `<!-- pixivbiu:changelog:${locale}\n\n${changelog.trim()}\n\n-->\n`;
}

// The app's own locales and group labels, so a written changelog can neither
// miss a UI language nor name a group differently from the app.
const i18nRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "../frontend/src/i18n");
const readJSON = (file) => JSON.parse(fs.readFileSync(path.join(i18nRoot, file), "utf8"));

export function changelogLocales() {
  return readJSON("project.inlang/settings.json").locales;
}

export function groupLabels(locale) {
  const messages = readJSON(`messages/${locale}.json`);
  return changelogGroups.map(({ title }) => messages[`settings_about_notes_${title.toLowerCase()}`]);
}

// outline reduces a changelog to what every language must share: whether it has
// highlights, and each group with its number of items.
function outline(markdown, locale) {
  const labels = groupLabels(locale);
  const groups = [];
  let highlights = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("#")) {
      const index = labels.findIndex((label) => line.trimEnd() === `### ${label}`);
      if (index < 0) {
        throw new Error(`unexpected heading ${JSON.stringify(line)}; expected ${labels.map((label) => `"### ${label}"`).join(", ")}`);
      }
      groups.push({ title: changelogGroups[index].title, items: 0 });
    } else if (groups.length === 0) {
      highlights ||= line.trim() !== "";
    } else if (line.startsWith("- ")) {
      groups.at(-1).items++;
    }
  }
  return [highlights ? "highlights" : "", ...groups.map(({ title, items }) => `${title} (${items})`)].filter(Boolean).join(", ");
}

// readChangelog returns a release's written changelog as { locale: markdown },
// or undefined when it has none. A written one must be complete: every UI
// language, all with the same highlights, groups, and item counts.
export function readChangelog(tag, cwd = process.cwd()) {
  const dir = path.join(cwd, "docs/changelog", tag);
  if (!fs.existsSync(dir)) return undefined;
  const locales = changelogLocales();
  const expected = locales.map((locale) => `${locale}.md`);
  const files = fs.readdirSync(dir).filter((name) => !name.startsWith("."));
  const missing = expected.filter((name) => !files.includes(name));
  const unexpected = files.filter((name) => !expected.includes(name));
  if (missing.length > 0) throw new Error(`docs/changelog/${tag} is missing ${missing.join(", ")}`);
  if (unexpected.length > 0) throw new Error(`docs/changelog/${tag} has unexpected ${unexpected.join(", ")}`);

  const changelog = {};
  const outlines = {};
  for (const locale of locales) {
    const file = `docs/changelog/${tag}/${locale}.md`;
    const markdown = fs.readFileSync(path.join(cwd, file), "utf8").replaceAll("\r\n", "\n").trim();
    if (!markdown) throw new Error(`${file} is empty`);
    // A comment could end the fence or the comment around the changelog early.
    if (/<!--|-->/.test(markdown)) throw new Error(`${file} must not contain HTML comments`);
    try {
      outlines[locale] = outline(markdown, locale);
    } catch (error) {
      throw new Error(`${file}: ${error.message}`);
    }
    changelog[locale] = `${markdown}\n`;
  }
  for (const locale of locales) {
    if (outlines[locale] !== outlines.en) {
      throw new Error(`docs/changelog/${tag}/${locale}.md has ${outlines[locale]}; en.md has ${outlines.en}`);
    }
  }
  return changelog;
}

export function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function commitsInRange(cwd, range) {
  const output = git(cwd, ["log", "--reverse", "--no-merges", "--format=%s%x1e", range]);
  return output
    .split("\x1e")
    .map((subject) => parseCommitSubject(subject))
    .filter(Boolean);
}

// Annotated tag messages become hand-written highlights; lightweight tags
// (and the tag's signature block) contribute nothing.
export function tagHighlights(cwd, tag) {
  const ref = `refs/tags/${tag}`;
  if (git(cwd, ["for-each-ref", "--format=%(objecttype)", ref]).trim() !== "tag") return "";
  const contents = git(cwd, ["for-each-ref", "--format=%(contents)", ref]);
  return contents.split(/^-----BEGIN [A-Z ]*SIGNATURE-----$/m)[0].trim();
}

// generateChangelog returns a release's English changelog: the written one, or
// one built from every commit in (previous, tag], where previous comes from
// scripts/previous-tag.sh. Without a previous tag (a fork's first release) it
// is an initial release.
export function generateChangelog({ tag, previous = "", cwd = process.cwd() }) {
  if (!releaseTagPattern.test(tag)) {
    throw new Error(`invalid release tag ${JSON.stringify(tag)}; expected vX.Y.Z or vX.Y.Z-(alpha|beta).N`);
  }
  // A base may predate the strict scheme (an old -rc tag), so it only needs to be SemVer.
  if (previous && !tagPattern.test(previous)) {
    throw new Error(`invalid previous tag ${JSON.stringify(previous)}; expected a v-prefixed SemVer tag`);
  }
  const written = readChangelog(tag, cwd);
  if (written) return written.en;
  const highlights = tagHighlights(cwd, tag);
  if (!previous) return renderChangelog({ highlights, initial: true });
  return renderChangelog({ highlights, commits: commitsInRange(cwd, `refs/tags/${previous}..refs/tags/${tag}`) });
}

function main(argv) {
  if (argv.length === 3) {
    const [tag, previous, outputPath] = argv;
    fs.writeFileSync(outputPath, generateChangelog({ tag, previous }), "utf8");
    // stderr: the output may be /dev/stdout.
    const source = readChangelog(tag) ? `docs/changelog/${tag}` : `commits, in English only (no docs/changelog/${tag})`;
    process.stderr.write(`changelog source: ${source}\n`);
    return;
  }
  throw new Error('usage:\n  node scripts/release-notes.mjs <tag> <previous-tag|""> <changelog-output>');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`release notes failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
