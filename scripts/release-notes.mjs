#!/usr/bin/env node

// The changelog of one PixivBiu release (.github/workflows/release.yml). The
// same Markdown becomes the release page's changelog (scripts/release.mjs),
// the desktop updater's latest*.yml releaseNotes, and what the SPA's
// release-notes dialog displays:
//
//   Optional highlight paragraphs (an annotated tag's message, no heading)
//   ### New / ### Improved / ### Fixed   (h3, localized by the SPA)

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Markers fence the changelog inside a GitHub release body so the updaters can
// extract it from the Releases API without the rest of the page. Mirrored in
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

// fenceChangelog wraps a changelog in the markers the updaters extract.
export function fenceChangelog(changelog) {
  return `${changelogStartMarker}\n\n${changelog.trim()}\n\n${changelogEndMarker}\n`;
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

// generateChangelog builds a release's changelog from every commit in
// (previous, tag], where previous comes from scripts/previous-tag.sh. Without
// a previous tag (a fork's first release) it is an initial release.
export function generateChangelog({ tag, previous = "", cwd = process.cwd() }) {
  if (!releaseTagPattern.test(tag)) {
    throw new Error(`invalid release tag ${JSON.stringify(tag)}; expected vX.Y.Z or vX.Y.Z-(alpha|beta).N`);
  }
  // A base may predate the strict scheme (an old -rc tag), so it only needs to be SemVer.
  if (previous && !tagPattern.test(previous)) {
    throw new Error(`invalid previous tag ${JSON.stringify(previous)}; expected a v-prefixed SemVer tag`);
  }
  const highlights = tagHighlights(cwd, tag);
  if (!previous) return renderChangelog({ highlights, initial: true });
  return renderChangelog({ highlights, commits: commitsInRange(cwd, `refs/tags/${previous}..refs/tags/${tag}`) });
}

function main(argv) {
  if (argv.length === 3) {
    const [tag, previous, outputPath] = argv;
    fs.writeFileSync(outputPath, generateChangelog({ tag, previous }), "utf8");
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
