// Pure helpers for collecting desktop release notes across skipped versions.
// electron-updater only embeds the newest release's English notes
// (latest*.yml), so a user jumping 3.2.0 → 3.2.3 would miss 3.2.1/3.2.2 and
// every translation. The main process fetches the release list and collects
// each version's changelog, mirroring the core's collectNotes
// (internal/update/checker.go). No Electron imports here, so the logic stays
// unit-testable under plain node.

import type { ReleaseNote } from "./update-types";

// Must match scripts/release-notes.mjs, whose markers scripts/release.mjs
// fences the changelog with in each GitHub release body: English in the plain
// pair, each translation in a pair naming its locale.
export const CHANGELOG_START = "<!-- pixivbiu:changelog:start -->";
export const CHANGELOG_END = "<!-- pixivbiu:changelog:end -->";

const TRANSLATION_START = /<!-- pixivbiu:changelog:([A-Za-z0-9-]+):start -->/g;

export interface GitHubRelease {
    tag_name: string;
    draft: boolean;
    body: string | null;
}

interface ParsedVersion {
    precedence: number[];
    prerelease: boolean;
}

const versionPattern = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta)\.(0|[1-9]\d*))?$/;
const channelRank: Record<string, number> = { alpha: 0, beta: 1 };

// Release versions are strictly X.Y.Z or X.Y.Z-(alpha|beta).N (enforced by
// the release workflow), so a tiny comparator covers them without semver.
export function parseVersion(version: string): ParsedVersion | undefined {
    const m = versionPattern.exec(version.trim());
    if (!m) return undefined;
    const channel = m[4];
    return {
        precedence: [Number(m[1]), Number(m[2]), Number(m[3]), channel ? (channelRank[channel] ?? 0) : 2, Number(m[5] ?? 0)],
        prerelease: channel !== undefined,
    };
}

function compare(a: ParsedVersion, b: ParsedVersion): number {
    for (let i = 0; i < a.precedence.length; i++) {
        const diff = (a.precedence[i] ?? 0) - (b.precedence[i] ?? 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

function section(body: string, from: number, end: string): string | undefined {
    const to = body.indexOf(end, from);
    return to < 0 ? undefined : body.slice(from, to).trim() || undefined;
}

// extractNotes returns the changelog of a release body by locale, or undefined
// for releases published before the markers existed. English is always present.
export function extractNotes(body: string | null | undefined): Record<string, string> | undefined {
    const start = body?.indexOf(CHANGELOG_START) ?? -1;
    if (!body || start < 0) return undefined;
    const en = section(body, start + CHANGELOG_START.length, CHANGELOG_END);
    if (!en) return undefined;
    const notes: Record<string, string> = {};
    for (const match of body.matchAll(TRANSLATION_START)) {
        const locale = match[1] as string;
        const text = section(body, match.index + match[0].length, `<!-- pixivbiu:changelog:${locale}:end -->`);
        if (text) notes[locale] = text;
    }
    return { ...notes, en };
}

// collectReleaseNotes returns the changelog of every release in
// (current, latest], newest first. Prereleases in between only count for a user
// already on a prerelease — electron-updater's allowPrerelease default — while
// the offered release itself is always included. Returns undefined when the
// offered release has no notes here, so the caller keeps its embedded ones.
export function collectReleaseNotes(releases: GitHubRelease[], current: string, latest: string): ReleaseNote[] | undefined {
    const cur = parseVersion(current);
    const target = parseVersion(latest);
    if (!cur || !target || compare(target, cur) <= 0) return undefined;

    const collected: Array<{ parsed: ParsedVersion; note: ReleaseNote }> = [];
    for (const release of releases) {
        if (release.draft) continue;
        const parsed = parseVersion(release.tag_name);
        if (!parsed || compare(parsed, cur) <= 0 || compare(parsed, target) > 0) continue;
        if (parsed.prerelease && !cur.prerelease && compare(parsed, target) !== 0) continue;
        const notes = extractNotes(release.body);
        if (!notes) continue;
        collected.push({ parsed, note: { version: `v${release.tag_name.replace(/^v/, "")}`, notes } });
    }
    collected.sort((a, b) => compare(b.parsed, a.parsed));
    const newest = collected[0];
    if (!newest || compare(newest.parsed, target) !== 0) return undefined;
    return collected.map(({ note }) => note);
}

// parseFeedRepository reads owner/repo from the packaged app-update.yml, which
// electron-builder generates from the publish block in electron-builder.yml —
// keeping that block the single source of truth for forks.
export function parseFeedRepository(appUpdateYml: string): { owner: string; repo: string } | undefined {
    const field = (key: string) => new RegExp(`^${key}:\\s*['"]?([A-Za-z0-9_.-]+)['"]?\\s*$`, "m").exec(appUpdateYml)?.[1];
    if (field("provider") !== "github") return undefined;
    const owner = field("owner");
    const repo = field("repo");
    return owner && repo ? { owner, repo } : undefined;
}
