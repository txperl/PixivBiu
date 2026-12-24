# Release

Use this checklist to configure publishing and cut releases. Commands run from the repository root in a POSIX shell unless stated otherwise. Replace example versions with unused tags on the tested commit; pushing a tag starts publication.

One `v*` tag releases PixivBiu at one version: the core archives (web UI embedded), the desktop app bundling those same archives, and the Docker image. They are published together as one [GitHub release](https://github.com/txperl/PixivBiu/releases) whose page opens with the changelog and a download table, plus the GHCR image.

**First release?** Complete [one-time setup](#one-time-setup). **Something failed?** Go to [recovery](#failed-release-recovery). Artifact names, channel behavior, signing details, key rotation, the legacy desktop feed bridge, and local rehearsals live in the [release reference](RELEASE_REFERENCE.md).

## One-time setup

You need permission to configure Actions secrets/variables and push release tags in the repository. Local signing-key creation needs `minisign`; CI installs its own build tools. For a fork, first align the [publishing targets](RELEASE_REFERENCE.md#forking-and-rebranding).

### GitHub settings

1. Under **Settings → Environments**, configure the `Public-Release` environment. Allow `v*` tags and satisfy any protection rules.
2. Put the secrets below in that environment or under **Settings → Secrets and variables → Actions** at repository scope.
3. Put `UPDATE_PUBLIC_KEYS` at **repository scope**: the Docker job does not use `Public-Release`. Avoid a different environment override; core and Docker must stamp the same trusted keys.

The release itself is published with the built-in `GITHUB_TOKEN`, as is the Docker image; no personal access token is needed.

### Core signing

Create one keypair in a private directory outside the checkout. This example creates a new directory and stops if it already exists; reuse and back up an existing release key instead of regenerating it for each release.

```bash
key_dir="$HOME/.pixivbiu-signing"
(umask 077 && mkdir "$key_dir" && minisign -G -W -p "$key_dir/minisign.pub" -s "$key_dir/minisign.key")
```

`-W` creates an unencrypted key for non-interactive CI signing. Keep the private file and its backup private; never commit them.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `MINISIGN_SECRET_KEY` | Entire contents of `minisign.key` |
| Repository variable | `UPDATE_PUBLIC_KEYS` | Base64 public-key line from `minisign.pub`, without its comment line |

The workflow validates key format and signs/verifies a probe before building. Multiple trusted public keys are only needed for [key rotation](RELEASE_REFERENCE.md#key-rotation).

### Desktop signing

Configure the macOS signing and notarization credentials below. Windows signing is optional; configure the entire Windows group before enabling it.

| Required for | Kind | Name | Value |
| --- | --- | --- | --- |
| macOS | Secret | `MAC_CSC_LINK` / `MAC_CSC_KEY_PASSWORD` | Developer ID Application certificate exported as `.p12` (base64) / its password |
| macOS | Secret | `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` | Apple account / app-specific password / developer team ID for notarization |
| Windows signing (optional) | Secret | `AZURE_TENANT_ID` / `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` | Azure Trusted Signing service-principal credentials |
| Windows signing (optional) | Variable | `WIN_AZURE_ENDPOINT` / `WIN_AZURE_PUBLISHER_NAME` / `WIN_AZURE_ACCOUNT` / `WIN_AZURE_CERT_PROFILE` | Service endpoint / certificate publisher name / signing account / certificate profile |

Windows stays unsigned when `WIN_AZURE_ENDPOINT` is unset; setting it enables signing and requires the remaining Windows values. Linux is unsigned. See the [desktop signing guide](../desktop/README.md#signing--notarization-macos) for local packaging checks.

## Cut a release

1. **Prepare:** commit the intended changes and confirm [development verification](DEVELOPMENT.md#verification) and CI pass for that commit. Check the working tree with `git status --short`. For packaging changes, also run a [local rehearsal](RELEASE_REFERENCE.md#local-rehearsal); for release-workflow or update changes, the [release and update E2E](RELEASE_REFERENCE.md#release-and-update-e2e) and the [two-stage renderer and real-install matrix](../desktop/README.md#desktop-updates).
2. **Choose a tag:** stable `v3.2.0`, beta `v3.3.0-beta.1`, or alpha `v3.3.0-alpha.1`. Use strict semver with dot-separated counters; `-rc.N`, `-beta1`, `-dev`, and legacy `v2.6.4a` suffixes are refused because the desktop updater cannot select them. See [channels](RELEASE_REFERENCE.md#channels).
3. **Write the changelog (optional):** commit `docs/changelog/<tag>/` with one file per UI language, following the [changelog guide](changelog/README.md). Its directory name must equal the tag. Without it, an English changelog is generated from Conventional Commit subjects since the previous release, led by an annotated tag's message if there is one (see [changelogs](RELEASE_REFERENCE.md#changelogs)). Before tagging, compare a written changelog with [every change since the previous release](changelog/README.md#before-tagging) and have the maintainer approve the copy.
4. **Publish from the tested commit:**

```bash
git tag v3.2.0
git push origin v3.2.0
```

5. **Watch Actions → Release:** **Core → Desktop (three platforms) → Publish → Docker** must all succeed. Everything uploads into one draft; Publish verifies that the draft holds exactly the expected core and desktop assets and that the update metadata matches them, renders the page, and only then makes it public. Any earlier failure keeps the release in draft, invisible to both updaters. Docker pushes the image only after Publish.
6. **Confirm the result:** the release page shows the changelog and the download table. Check that every badge downloads and only stable releases become latest. Confirm the Docker job's image tags include both `linux/amd64` and `linux/arm64`. Review the Core job summary for archive, SPA and font sizes. Compare desktop installers and expanded sizes with similar builds in the desktop job summaries and `desktop-size-<OS>` artifacts. When validating updates, check availability from an older desktop install and an older core on the intended channel.

Multiple tags may point at the same commit (for example alpha and stable): the workflow passes the triggering tag to GoReleaser explicitly, and changelog selection only considers lower versions the channel accepts. A successful core update check confirms required assets exist; installation performs signature/hash verification. For an independent download audit, use [verify a published archive](RELEASE_REFERENCE.md#verify-a-published-archive). Container users update by [replacing the image](DOCKER.md#updating).

## Failed release recovery

| Failure | What to do |
| --- | --- |
| Signing preflight | Correct missing/mismatched `MINISIGN_SECRET_KEY` and `UPDATE_PUBLIC_KEYS` in the scopes above; rerun once they match. |
| Core, desktop build, certificate, or Publish verification | The release stays in draft. Fix credentials/infrastructure and rerun the failed jobs for the same tag. Reruns reuse the draft and replace their own uploads; every job refuses an already-published version. Source changes require a new tag. |
| Wrong release tag / duplicate asset names | Compare the triggering tag with GoReleaser’s `current` tag; the workflow must set `GORELEASER_CURRENT_TAG`. Reruns use the original commit’s workflow, so a workflow fix on a newer commit needs a new tag. |
| Docker only | Rerun the Docker job, or run the Docker workflow by hand on the tag; verify image tags and both architectures afterwards. |
| A published version is bad | Withdraw it from the release feed or return it to draft, then publish a higher fixed version. For installed users needing immediate recovery, provide manual replacement instructions with a compatible state backup. |

Never reuse a published version for different bytes. Withdrawing a release prevents future selection; it does not revoke started downloads or automatically downgrade installed clients. The core uses the tag's semver suffix for maturity, so checking GitHub's “pre-release” box on a stable tag does not hide it from stable-channel core users.

The source of truth is the [Release workflow](../.github/workflows/release.yml), [Docker workflow](../.github/workflows/docker.yml), [GoReleaser config](../.goreleaser.yaml), [desktop packaging config](../desktop/electron-builder.yml), and [release.mjs](../scripts/release.mjs). Update this checklist and the [reference](RELEASE_REFERENCE.md) together when those contracts change.
