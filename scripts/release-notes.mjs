#!/usr/bin/env node

// One changelog generator for both release trains. The core (`v*`, via
// .github/workflows/release.yml → GoReleaser --release-notes) and the desktop
// shell (`desktop-v*`, via scripts/desktop-release.mjs) render the same
// user-facing Markdown, which the SPA's release-notes dialog displays:
//
//   Optional highlight paragraphs (an annotated tag's message, no heading)
//   ### New / ### Improved / ### Fixed   (h3, localized by the SPA)
//
// The commit scope decides which train announces a change: `desktop`-scoped
// commits ship in the desktop notes only, everything else in the core notes.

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
const coreTagPattern =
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

export function isDesktopScope(commit) {
  return commit.scope === "desktop";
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

// generateCoreChangelog builds a core release's changelog: non-desktop commits
// in (previous, tag], where previous comes from scripts/previous-core-tag.sh.
// Without a previous tag (a fork's first release) it is an initial release.
export function generateCoreChangelog({ tag, previous = "", cwd = process.cwd() }) {
  for (const [label, value] of [["tag", tag], ["previous tag", previous]]) {
    if ((label === "tag" || value) && !coreTagPattern.test(value)) {
      throw new Error(`invalid core ${label} ${JSON.stringify(value)}; expected a v-prefixed SemVer tag`);
    }
  }
  const highlights = tagHighlights(cwd, tag);
  if (!previous) return renderChangelog({ highlights, initial: true });
  const commits = commitsInRange(cwd, `refs/tags/${previous}..refs/tags/${tag}`).filter(
    (commit) => !isDesktopScope(commit),
  );
  return renderChangelog({ highlights, commits });
}

function main(argv) {
  const [command, ...args] = argv;
  if (command === "core" && args.length === 3) {
    const [tag, previous, outputPath] = args;
    fs.writeFileSync(outputPath, fenceChangelog(generateCoreChangelog({ tag, previous })), "utf8");
    return;
  }
  throw new Error("usage:\n  node scripts/release-notes.mjs core <core-tag> <previous-tag|\"\"> <notes-output>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`release notes failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
