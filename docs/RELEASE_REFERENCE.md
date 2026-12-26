# Release reference

Use the [release checklist](RELEASE.md) for first-time configuration, publishing, and failure recovery. This page holds the less frequent details: [artifacts](#artifacts), [channels](#channels), [update verification](#update-verification), [key rotation](#key-rotation), [forks](#forking-and-rebranding), [changelogs](#changelogs), the [legacy desktop feed](#legacy-desktop-feed), and [local rehearsals](#local-rehearsal).

## Artifacts

Every release holds the core archives and the desktop files of one version side by side. The release page's download table, rendered by [release.mjs](../scripts/release.mjs) from the verified asset names with one column per product and a note saying what each is, is what people read; GitHub folds the full asset list, which mostly serves the updaters. The two name families never collide: the core updater only matches `PixivBiu_` archives, electron-updater only reads `latest*.yml`.

### Core artifacts

[GoReleaser](../.goreleaser.yaml) cross-compiles with `CGO_ENABLED=0` for Linux/macOS/Windows × amd64/arm64. The SPA is embedded; the executable is `pixivbiu` (`pixivbiu.exe` on Windows). `main.version` is stamped with the version without its leading `v`.

```text
PixivBiu_<ver>_<os>_<arch>.tar.gz   # linux/darwin × amd64/arm64
PixivBiu_<ver>_windows_<arch>.zip   # amd64/arm64
checksums.txt                     # SHA-256 of archives
checksums.txt.minisig             # detached minisign signature of checksums.txt
```

The core updater reads assets from the GitHub Releases API; there is no separate update feed. Archive extraction first matches the running executable's basename against executable archive members, then falls back to a lone executable. Multiple unmatched candidates are refused. Preserve that selection contract when changing archive contents. The desktop app bundles these same archives (staged by [stage-core.sh](../scripts/stage-core.sh) from the core job's output) and owns the polished Windows icon/version-resource packaging.

The Release workflow calls the [Docker workflow](../.github/workflows/docker.yml) after the release is public. It publishes `linux/amd64` and `linux/arm64` to GHCR; inspect the metadata step for the tags emitted for a particular release. Operators [replace the image](DOCKER.md#updating); the core has no container-specific apply no-op.

### Desktop artifacts

| OS | Arch | User installer | Auto-update assets | Signing |
| --- | --- | --- | --- | --- |
| macOS | arm64 and x64, separate | `.dmg` per arch | `.zip` + `.blockmap` per arch; `latest-mac.yml` | Developer ID + notarization |
| Windows | x64 | NSIS `.exe` | `.exe` + `.blockmap`; `latest.yml` | Azure Trusted Signing if configured |
| Linux | x64 | AppImage, `.deb`, `.rpm` | AppImage; `latest-linux.yml` | Unsigned |

AppImage has an embedded differential block map, not a separate `.AppImage.blockmap`. The project's `.deb`/`.rpm` policy is notification, release notes and corresponding package download followed by a system package-manager upgrade; in-app installation is refused even though the underlying updater library supports these formats. No apt/yum software repository is configured or published. NSIS/macOS/AppImage use explicit background download followed by restart-and-install; ordinary quit never installs. See [Desktop updates](../desktop/README.md#desktop-updates) for cache verification, failure recovery and the real-install matrix. macOS builds both architectures in one run, with a shared `latest-mac.yml`; electron-updater selects the architecture. Separate packages avoid doubling each download with a second core/runtime slice.

```text
PixivBiu-Desktop-<ver>-darwin-{arm64,x64}.{dmg,zip}
PixivBiu-Desktop-<ver>-windows-x64-setup.exe
PixivBiu-Desktop-<ver>-linux-{x86_64.AppImage,amd64.deb,x86_64.rpm}
latest-mac.yml | latest.yml | latest-linux.yml
```

Standalone `.blockmap` sidecars accompany the macOS and Windows update artifacts. There are no versionless installer aliases. Each release is titled by its tag; GitHub marks prereleases.

The [size report](../scripts/report-core-size.mjs) records the embedded SPA and its font bytes in frontend CI and adds compressed archive sizes in the Core release job. To reproduce the release summary after a snapshot, run `node scripts/report-core-size.mjs dist/PixivBiu_*.tar.gz dist/PixivBiu_*.zip` from the repository root.

Desktop size reports stay in Actions artifacts and job summaries. Each platform must pass the [package content checks](../desktop/README.md#package-footprint-and-verification) before the draft can become public. The package audit also requires the core's `pixivbiu-desktop/1` lifecycle marker as a compatibility check. Reports distinguish compressed artifact bytes from expanded app bytes and identify the Electron version and staged core hash. Compare like-for-like targets and signing settings. Keep the macOS update ZIPs when optimizing first-download DMGs.

The feed is this repository's releases. Every release from v3.2.0 on carries `latest*.yml`, so electron-updater's GitHub provider never lands on a release without desktop metadata; earlier core-only releases are older than any installed desktop version. The `publish` block in [electron-builder.yml](../desktop/electron-builder.yml) sets both the upload destination and the packaged `app-update.yml` feed.

## Channels

Release tags use strict semver with dot-separated prerelease counters, and the same three channels apply to the core and the desktop app:

| Maturity | Tag | Audience |
| --- | --- | --- |
| Stable | `v3.2.0` | Stable, beta, alpha |
| Beta | `v3.3.0-beta.1` | Beta and alpha |
| Alpha | `v3.3.0-alpha.1` | Alpha |

[previous-tag.sh](../scripts/previous-tag.sh) and [release.mjs](../scripts/release.mjs) refuse anything else before a draft exists. RC tags are refused because electron-updater's GitHub provider treats other prerelease identifiers as custom channels with different selection behavior.

### Core selection

`app.update.channel` defaults from the running build: stable/dev → stable, beta/RC → beta, alpha → alpha. Users can override it in [configuration](CONFIGURATION.md). Selection takes the semver-newest eligible release strictly newer than the installed version; drafts are excluded and maturity comes from the tag, not GitHub's prerelease checkbox.

For example, `3.0.0-beta.1` can receive `3.0.0-beta.2` on beta and then `3.0.0` on either beta or stable. An installed `3.0.0` on beta can receive `3.1.0-beta.1`, but cannot receive the lower `3.0.0-beta.2`. A stable release outranks prereleases of the same version.

The checker recognizes `alpha`, `beta`, and `rc` suffixes (`rc` as beta, for compatibility; no new RC tags are published). Other suffixes, including `dev`, `snapshot`, and git-describe suffixes, are treated as development versions: they are never offered and apply refuses them. Legacy tags such as `v2.6.4a` are not strict semver. See [checker.go](../internal/update/checker.go) for `DefaultChannel`, `releaseRank`, and channel filtering.

### Desktop selection

The channel follows the installed desktop version through electron-updater: stable installs follow stable; beta follows beta + stable; alpha follows all three. It does not use the core's `app.update.channel` setting. Newer stable versions remain eligible for prerelease users.

Metadata remains `latest*.yml` even for prereleases. The GitHub provider uses tags and prerelease flags for selection (and can fall back from a channel-specific metadata name to `latest.yml`). Stable publications are marked latest; prereleases leave GitHub's latest-release page on stable.

## Update verification

### Core trust model

Official core builds carry trusted minisign public keys in `main.updateTrustedKeysRaw`, stamped from `UPDATE_PUBLIC_KEYS` at build time. This trust anchor cannot be changed through runtime settings. The Release workflow validates key shape and secret/public pairing before building, then verifies the real checksum signature while the release is still a draft.

| Stage | What is checked |
| --- | --- |
| Update check | Required archive, checksum, and (when enforced) signature asset names exist |
| Apply | Verify `checksums.txt.minisig` with a compiled trusted key, then verify the downloaded archive's SHA-256 against that authenticated checksum file |

A missing required asset suppresses an update offer. An invalid signature may still be offered, but apply refuses it (`bad_request`/400). One signature authenticates all listed archive hashes. This protects against replaced assets only while the trusted signing key and signing pipeline remain uncompromised.

An empty key stamp permits HTTPS + SHA-256 verification without signature enforcement; a non-empty malformed stamp fails closed. Apply also requires a release-versioned build regardless of keys. Local Make builds default to `dev-<commit>` independently of Git tags; only an explicit `VERSION` override makes them release-versioned. Direct local GoReleaser releases still require an explicit `GORELEASER_CURRENT_TAG` when multiple tags share a commit.

### Desktop trust model

Desktop updates use electron-updater's metadata SHA-512 and platform code-signing checks, including the macOS signature; they do not use minisign. Windows signing depends on the optional Azure configuration. The shell disables the core's automatic check loop, and the desktop UI uses the shell updater.

The desktop jobs stage the core from the archives the core job built and signed in the same workflow run; the [staging script](../scripts/stage-core.sh) itself only extracts them. The publish job verifies asset completeness and metadata references.

### Verify a published archive

Use authenticated `gh`, `minisign`, and `shasum` (or Linux `sha256sum`). In a fresh directory, choose an existing release and its exact archive name. This macOS arm64 example downloads only the archive and checksum/signature pair:

```bash
tag=v3.1.0
archive=PixivBiu_3.1.0_darwin_arm64.tar.gz
gh release download "$tag" --repo txperl/PixivBiu --pattern "$archive" --pattern 'checksums.txt*'
minisign -Vm checksums.txt -P 'REPLACE_WITH_ONE_TRUSTED_PUBLIC_KEY'
shasum -a 256 -c checksums.txt --ignore-missing
```

Obtain the public key through a trusted channel, not from the same untrusted download. Pass one key to minisign, not a comma-separated rotation list. Stop on signature failure. The hash output must name your downloaded archive and report OK; missing files are skipped. On Linux, use `sha256sum -c checksums.txt --ignore-missing`. Do not extract/run the binary until verification succeeds.

## Key rotation

A client only trusts keys already compiled into it. Rotate without a source edit:

1. Add the new public key alongside the old one in `UPDATE_PUBLIC_KEYS`, comma-separated. Keep core and Docker scopes aligned.
2. Publish a bridge release **signed with the old key** and containing both public keys; allow time for users to install it.
3. Switch `MINISIGN_SECRET_KEY` to the new secret and publish subsequent releases with it.
4. Once new-key releases are established, remove the old public key from future builds if it should no longer be trusted.

Clients that skip the bridge cannot install new-key-only releases through the updater; maintain a manual upgrade path. Removing a key from future builds does not revoke it in existing installations. Back up signing keys privately: losing the old secret can prevent publishing a bridge those installations accept.

## Forking and rebranding

| Concern | Align these values |
| --- | --- |
| Core publishing vs update source | GoReleaser infers publishing from the git remote; edit `repoOwner` / `repoName` in [main.go](../cmd/server/main.go) so the binary also checks the fork |
| Core archive branding | Change both `project_name` in [.goreleaser.yaml](../.goreleaser.yaml) and the asset prefix in [update.go](../internal/update/update.go) |
| Desktop update source | Point `publish` in [electron-builder.yml](../desktop/electron-builder.yml) at the fork; uploads already go to the repository running the workflow |

For signed core releases, create your own keypair and follow [setup](RELEASE.md#core-signing). Multiple keys in `UPDATE_PUBLIC_KEYS` are comma-separated; release preflight normalizes incidental whitespace before stamping.

For deliberately checksum-only releases, leaving keys unset is insufficient: the unchanged workflow refuses publication. Adapt both its signing preflight/post-publish verification and GoReleaser's signing configuration, leave the compiled trust anchor empty, and point the update source at the fork. Docker reads the public-key build argument too; keep that build consistent with the chosen policy.

## Changelogs

Each release has one changelog. If `docs/changelog/<tag>/` exists, that is the changelog, written by hand in every UI language ([guide](changelog/README.md)). Otherwise [release-notes.mjs](../scripts/release-notes.mjs) generates one in English, so a hotfix or prerelease needs no extra step. The run prints which source it used.

- **Written:** all languages must be present, with the same highlights, groups, and item counts, and with each language's own group labels from the app's messages. `npm run check` in `desktop` validates every directory in CI; the core job validates the tag's again before building.
- **Generated:** an annotated tag's message as leading highlight paragraphs (`git tag -a v3.2.0 -m "…"`; lightweight tags add none), then `feat` → New, `perf` → Improved, and `fix` → Fixed, each item the commit description with its first letter capitalized. `deps`-scoped commits collapse into a single "Security and dependency updates" line; every other type (`refactor`, `docs`, `test`, `chore`, `ci`, `style`, `build`) and non-conventional subjects are left out. With nothing user-facing, the notes say it is a maintenance release. Write subjects as user-facing descriptions, because they are the item text.

The core job shares the English changelog: GoReleaser receives it with `--release-notes`, and each desktop job embeds it as `releaseNotes` in `latest*.yml` (`-c.releaseInfo.releaseNotesFile`, so electron-updater does not scrape the release page; publish verification rejects metadata without it). The publish job renders the release body, which shows the English changelog under a line of links to the Simplified Chinese and Japanese files in `docs/changelog/<tag>/` (the README languages), then the download table. The body also carries every language to both updaters: English fenced in `<!-- pixivbiu:changelog:start/end -->`, and each translation inside an HTML comment opening with `<!-- pixivbiu:changelog:<locale>`, so the page does not show it. Apps before v3.3.0 read only the English fence.

Both updaters read the changelogs from the Releases API and hand the SPA one entry per release the update spans, with every language it has: the core in `/system/update` ([checker.go](../internal/update/checker.go)), the shell over IPC ([release-notes.ts](../desktop/src/release-notes.ts)). The SPA shows the UI language and falls back to English per release. The shell starts from the English notes in `latest*.yml` and keeps them if the API is unreachable; it skips releases without markers. For core releases published before the markers, the app strips GoReleaser's SHA, author, and `type(scope):` prefix instead.

Preview the English changelog with `node scripts/release-notes.mjs v3.2.0 v3.1.7 /dev/stdout` (a generated one needs the tag to exist), and the page with `node scripts/release.mjs body v3.2.0 txperl/PixivBiu <changelog> /dev/stdout`.

The [Release workflow](../.github/workflows/release.yml) binds `GORELEASER_CURRENT_TAG` to the triggering `github.ref_name`, so several release tags can share a commit without changing the release destination or stamped version. Before building, [previous-tag.sh](../scripts/previous-tag.sh) validates the tag and checks that it points at HEAD. It selects the highest strictly lower qualifying ancestor tag as the changelog base, so stable notes include the entire prerelease cycle:

| Releasing | Changelog base |
| --- | --- |
| Stable | Previous stable |
| Beta | Previous beta or stable |
| Alpha | Previous release of any channel |

Newer tags on the same commit are excluded, including when an older prerelease is rerun. Only strict stable or `alpha.N`/`beta.N` tags participate; retired `desktop-v*`, RC, and legacy tags are excluded. If no qualifying base exists, the notes describe an initial release. The temporary-repository tests in `node --test scripts/build-version.test.mjs` cover promotion, reruns, numeric prerelease ordering, unrelated branches, annotated tags, checkout validation, and local version overrides.

Keep this selection aligned with the core updater's maturity rules.

## Legacy desktop feed

Desktop releases before v3.2.0 (`desktop-v1.0.x`, shown in the app as 1.0.x) were published to the separate [PixivBiu-Desktop](https://github.com/txperl/PixivBiu-Desktop) repository, and those installs keep reading their update feed there. While the repository variable `LEGACY_DESKTOP_REPO` is set (to `txperl/PixivBiu-Desktop`, with the `DESKTOP_RELEASES_TOKEN` fine-grained PAT holding **Contents: Read & Write** on it), the Release workflow's bridge job mirrors each published release's desktop files, `latest*.yml`, and body into that repository under the same tag. The jump from 1.0.x to 3.x is a normal semver upgrade. The app it installs reads this repository's feed, so each install crosses over after one update.

Keep the bridge on until the old versions have aged out, then unset the variable, delete the bridge job and the PAT, and archive PixivBiu-Desktop with a README pointing here. A bridge failure never affects the main release; rerun the job, which skips a tag already live in the legacy repository.

## Local rehearsal

Start with [development setup](DEVELOPMENT.md#first-checkout). For core packaging, also install GoReleaser v2; signing rehearsals additionally require minisign. Run from the repository root:

```bash
goreleaser check
goreleaser release --snapshot --clean --skip=sign
```

The snapshot builds into `dist/` without publishing. `--skip=sign` avoids needing the CI-only `MINISIGN_SECRET_KEY_FILE`. To exercise signing, use a temporary test key:

```bash
test_key_dir=$(mktemp -d)
minisign -G -W -p "$test_key_dir/test.pub" -s "$test_key_dir/test.key"
MINISIGN_SECRET_KEY_FILE="$test_key_dir/test.key" goreleaser release --snapshot --clean
minisign -Vm dist/checksums.txt -p "$test_key_dir/test.pub"
```

A snapshot is a build rehearsal, not a feed/apply test. The release E2E below tests publication and every update path locally.

### Release and update E2E

On an Apple silicon Mac with Node, Bun, Go, GoReleaser v2, minisign, OpenSSL and the Xcode Command Line Tools, install the desktop dependencies (`npm ci` in `desktop`), fetch tags, then run from the repository root:

```bash
npm run test:release:mac --prefix desktop
```

The rehearsal compares the workflow's core size summary with the archive bytes and saves it as `core-summary-<tag>.md` for each release. After each CLI upgrade it runs the installed binary's `-healthcheck` on the test port and checks the bundled document at `/openapi.json`.

It snapshots the working tree into a throwaway clone and cuts the next minor release after the newest stable tag, then a later patch release with a changelog in every UI language, with the Release workflow's own step scripts, real GoReleaser and real electron-builder, publishing into a loopback GitHub that serves the main and legacy desktop feeds. Against those releases it installs and restarts for real: a CLI built from the newest stable tag self-updates twice and ignores a newer beta on the stable channel; a Desktop built from `desktop-v1.0.6` updates through the bridged legacy feed, then from this repository; About shows one version, and What's new shows each release in every UI language, or in English for one published without translations. Older clients must still read English only. Each step checks the published asset set and body, the bridge's byte-for-byte mirror, which feed every request went to, the installed binaries and bundles, and that settings and the session survive.

The run takes a few minutes with warm caches and uses an isolated app name, bundle ID, data directory, temporary minisign key and self-signed signing identity, all removed afterwards. Reports, including the rendered release bodies and the request log, stay in `desktop/out/release-e2e/<run>/reports/`. It does not cover the github.com upload itself, Developer ID signing, notarization, or Windows and Linux installs, whose assets it fakes. For those, rehearse in an isolated fork with its own keys and matching compiled update source; do not publish throwaway test tags into the official consumer feed.

For desktop, see [local packaging](../desktop/README.md#package). `make desktop-dev` / `make desktop-dist` build the core from the working tree; staging a snapshot's archives with `stage-core.sh` reproduces CI.
