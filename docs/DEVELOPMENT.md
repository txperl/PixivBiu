# Development

Set up and change the Go core, React frontend, or Electron shell from a checkout. For design context, read [Architecture](ARCHITECTURE.md); for implementation constraints, read [AGENTS.md](../AGENTS.md).

## Prerequisites

- Go: the version in [go.mod](../go.mod); CI, releases and Docker builds all follow it.
- Bun for the frontend, and GNU Make for the root targets.
- For desktop work, Node.js and npm: [desktop/package.json](../desktop/package.json) declares the minimum Node version; CI uses Node 24.
- Docker/Compose, GoReleaser, minisign, and GitHub CLI are only needed for their deployment or packaging workflows.

Root Makefile examples use a POSIX shell. On Windows, use Git Bash with Make for these examples; direct Go commands also work in PowerShell. Native desktop packaging must run on the intended platform.

## First checkout

Run from the repository root:

```sh
go mod download
cd frontend
bun install --frozen-lockfile
```

The frontend postinstall compiles Paraglide messages. Do not create generated message files by hand. Go generators are already pinned by the `tool` directive in `go.mod`; setup does not need `go get -tool ...@latest` or `go mod tidy`.

No settings template is required. Missing settings use defaults plus environment variables; the first successful settings write creates the file. Desktop can seed it before boot. Never copy another user's auth state into a checkout.

## Run locally

In terminal 1, at the repository root:

```sh
make dev
```

In terminal 2, at the repository root:

```sh
cd frontend
bun run dev
```

Open the Vite URL, normally `http://localhost:5173`. Its `/api` proxy targets `http://127.0.0.1:4001`. The backend target disables port fallback and browser auto-open: a busy 4001 fails instead of silently sending the frontend to another process. Stop an obsolete development server before starting a replacement.

Check readiness separately from Pixiv connectivity:

```sh
curl -fsS http://127.0.0.1:4001/api/v1/health
curl -fsS http://127.0.0.1:4001/openapi.json
```

Health returns `{"status":"ok"}`; login is not required. The login page handles Pixiv connectivity/proxy setup and OAuth or refresh-token sign-in. The API viewer is at `http://127.0.0.1:4001/docs`.

Under `make dev`, default state and downloads anchor to the repository root. A built executable anchors them to its own directory unless overridden; see [runtime paths](CONFIGURATION.md#runtime-paths).

## Build

From the repository root:

```sh
make dist
./bin/pixivbiu
```

On Windows, the output is `bin/pixivbiu.exe`. `make dist` builds the SPA into `internal/web/dist` before compiling the core, including under `make -j dist`. The frontend build removes previous output before Vite while preserving the tracked `.gitkeep`, preventing old hashed assets from accumulating in the embedded binary. `make build` alone embeds whatever is already there; it does not refresh the frontend. A clean backend-only build serves a missing-frontend notice. The shared `scripts/clean-build.mjs` only accepts the fixed web/desktop build destinations, rejects symlinked output directories or ancestors, and unlinks child symlinks without traversing them.

`make build`, `make dist`, and the local `make desktop-*` build targets stamp the core as `dev-<commit>` (with `-dirty` for tracked changes), independently of tags on that commit. Without Git metadata the value is `dev-unknown`. To rehearse release-version behavior, pass an explicit version, for example `make dist VERSION=v3.1.0`; this overrides the development/dirty label and does not publish anything. The desktop shell keeps the placeholder version in `desktop/package.json`; only release CI sets it to the tag's version.

`make help` lists the targets. `make clean` removes build outputs, including the embedded SPA. For local Electron development use `make desktop-dev`; for lockfile-based manual setup and packaging, see the [desktop guide](../desktop/README.md#develop).

## OpenAPI workflow

The [root spec](../api/openapi.yaml) owns shared schemas, parameters, responses, and references to domain PathItems in `api/paths`. Do not edit generated files.

1. Change the root schema and/or the domain path file. Keep `operationId` unique and camelCase; paths omit the `/api/v1` mount prefix.
2. Run `make gen-backend`. The pinned oapi-codegen tool updates `internal/api/server.gen.go`: Go types, `ServerInterface`, and chi glue.
3. Implement the generated methods on `APIHandler` in the appropriate domain file. The compiler enforces interface completeness; don't bypass it with a route.
4. Stop and restart `make dev` with the newly generated code. Verify its health and `/openapi.json` before generating the frontend.
5. From another terminal at the root, run `make gen-frontend`. This fetches the running server's spec and updates `frontend/src/lib/api/schema.gen.ts`.
6. Adapt feature API wrappers and UI consumers. Review both generated diffs, run the affected tests/checks, and commit spec, implementation, and generated files together.

An old process on 4001 serves its old embedded spec even after the YAML changes. Frontend generation intentionally reads the running server, not the on-disk YAML.

### Mirrored Pixiv models

Schemas with `x-go-type` alias upstream pixivgo models. Go generation uses the alias; TypeScript and API documentation use the adjacent `properties` and `required` declarations. On dependency upgrades, compare those declarations with upstream `models.go`, including every JSON field, pointer/nullability, FlexInt, and `omitempty` behavior. Don't redesign the wire shape in a handler.

Use the existing `*pixivgoImport` YAML anchor. For a nullable referenced type, use `allOf: [{ $ref: ... }]` alongside `nullable: true`. A bare nullable flag beside a reference is ineffective in OpenAPI 3.0.

The [generator config](../api/cfg.yaml) self-maps `../openapi.yaml` to the current package and enables `skip-prune` for schemas reached through cross-file refs. Keep these settings when adding path files. Its `inline.tmpl` override emits only the bundled spec chunks. When upgrading oapi-codegen, check the chunk encoding against [spec.go](../internal/api/spec.go), run `go test ./internal/server -run TestOpenAPIDocumentIsSelfContained`, and verify that `go list -deps ./cmd/server` still excludes kin-openapi.

## Adding or changing a setting

1. Edit [config.go](../internal/config/config.go): add the typed field and lowercase `koanf` name, `cfg` metadata, and static `baseDefaults` entry. Existing multiword segments use snake_case. Build-derived update-channel defaults are overlaid separately before Manager initialization.
2. Choose hot reload or restart. For hot values, update the owning service's live reads/Reload and [reload hooks](../cmd/server/reload.go). `Manager.Config()` stays the immutable startup snapshot.
3. Put service-level validation in [app.go](../cmd/server/app.go) using `config.WithValidator`, so startup and settings writes share it. Return `*config.PatchError` for field-specific errors; `_` is the general key.
4. Add labels/help to all four message files and the explicit resolver in `frontend/src/features/settings/i18n.ts`. Reuse a category when possible. A new category also needs `SECTION_ICONS` in `presentation.ts` and `settings_section_<id>` / `_desc` messages. Order comes from struct declaration order through `x-cfg-order`, not a second ordering list.
5. Update [Configuration](CONFIGURATION.md), including env name, default, bounds, flags, and runtime behavior. Change OpenAPI only if its wire contract changes; the reflected config schema does not need a hand-maintained key enum.
6. Test default loading, env precedence, valid/invalid writes, reset/masking, and the chosen live/restart behavior. Bump `SchemaVersion` only when old settings cannot be applied cleanly to an incompatible shape.

Reload hooks run synchronously under the Manager lock and must not block or re-enter Patch/Reset. Services retain restart-only values even when a hook receives the whole candidate config.

## Verification

Run the checks relevant to the changed behavior. These are the current CI commands, not a requirement to rebuild every subsystem for each small edit:

| Area | Working directory | Checks |
| --- | --- | --- |
| Go | Root | `gofmt -l .`, `go vet ./...`, `go test -race ./...`, `go build ./...` |
| Frontend | `frontend` | `bunx @biomejs/biome ci .`, `bun run build` |
| Desktop | `desktop` | `npm ci`, then `npm run check` |
| Go vulnerabilities | Root | `make vuln` (fetches the vulnerability database) |
| Frontend vulnerabilities | `frontend` | [Bun audit and reviewed exception](../frontend/README.md#dependency-audit) (network required) |
| Build version selection | Root | `node --test scripts/build-version.test.mjs` (Git, Bash, Make, Node required) |
| Docs only | Root | Local links/anchors, source comparisons, `git diff --check` |

CI runs Go tests on Linux and Windows and cross-compiles Windows/amd64 and Darwin/arm64. Platform helpers live in `cmd/server/platform_{unix,windows}.go`; changes to port fallback, startup errors, signals, or restart need platform coverage. Electron checks build TypeScript and run release/security contracts plus real child-process lifecycle tests on Linux, Windows and macOS. They require loopback socket access and do not replace native window, OAuth, or [Electron/core smoke tests](../desktop/README.md#develop).

### Download metadata end-to-end checks

`go test -race ./cmd/server -run TestDownloadMetadata -count=1` exercises the production HTTP router, SSE notifications, settings reload hooks, workers and disk stores against a local synthetic Pixiv API/media server. It covers default-off and hot settings, queued-job snapshots, cancellation, single/multi-page output, all three ugoira formats, foreign JSON collisions and whole-job cleanup, long UTF-8 path segments and collision suffixes, persisted restart checkpoints, and history removal that retains files. Recovery tests seed the durable checkpoints before and after sidecar rename; they do not simulate an OS power failure.

For browser checks, first build the embedded SPA with `cd frontend` and `bun run build`, then from the repository root run `go test ./cmd/server -run '^TestDownloadBrowserFixture$' -count=1 -v -timeout=50m -args '-download-browser-address=127.0.0.1:0'`. Open the printed URL. The fixture has a synthetic signed-in account, four works and a separate temporary data directory; it does not load your local session or settings. Download once with metadata off, enable **Save artwork metadata** in Settings, refresh, then download the multi-page and animated works. The fourth work deliberately creates foreign JSON during download to verify the failure message and cleanup. Inspect the printed data directory's `files` folder for media/JSON pairs and full captions/tags, and verify that clearing download history retains them. Scheduled tasks can be created for every source, and while an empty `fail` file exists in the temporary directory their lists answer with a rate limit. Create an empty `stop` file in the printed temporary directory to end the fixture; its files are removed at shutdown. The normal Go suite skips the interactive fixture. These checks use a mock upstream and do not validate live Pixiv authentication or CDN availability.

### Desktop rendering probe

For rendering or memory changes, measure the desktop app before and after with `scripts/desktop-perf-probe.mjs`. Build with `make dist`, start the shell with a DevTools port (`cd desktop && npm run build && npx electron . --remote-debugging-port=9333`), sign in and leave it on Home, then run `node scripts/desktop-perf-probe.mjs` from the repository root (`--load-more N`, `--port`, `--json`). It grows the Home feed, records scroll frame pacing and compositor layerization, visits each sidebar section, and samples DOM/image counts and per-process memory (macOS `footprint`, otherwise RSS). Restart the shell between runs and compare on the same machine and account; results depend on feed content and display refresh rate. It is a development tool, not a CI check.

Formatting is explicit: `make fmt` rewrites Go, and frontend `bun run check` rewrites lint/format fixes. `bun run check:unsafe` also permits unsafe fixes. Review their diffs instead of treating them as read-only checks.

### Line endings

The root [`.gitattributes`](../.gitattributes) normalizes text to LF in Git and on checkout across platforms, with CRLF checkout exceptions for `.bat` and `.cmd` files and explicit binary asset exclusions. [`.editorconfig`](../.editorconfig) applies the same line endings when saving in supporting editors; existing language formatters still own indentation and other formatting. No global `core.autocrlf` change is needed.

When changing these rules, preserve outstanding work first, then run `git add --renormalize .` and review `git diff --cached` before making a separate normalization commit. Renormalization updates the index and stages tracked edits; it does not rewrite existing working-tree files. Fresh checkouts use the new rules. Use `git ls-files --eol` to compare index (`i/`) and working-tree (`w/`) line endings. Text readers should still accept LF and CRLF when line endings are not part of their format contract.

## Common development problems

| Symptom | Check |
| --- | --- |
| Vite cannot reach the API | Start the backend on 4001; inspect its startup error and stop a stale listener |
| Backend shows "frontend not built" | Use Vite for development, or run `make dist` for the embedded app |
| Frontend API types did not change | Regenerate Go, restart the backend, verify `/openapi.json`, then regenerate TypeScript |
| Generated i18n imports are missing | Run the locked frontend install or `bun run paraglide:compile` |
| Saved setting seems ignored | Compare `file`, `effective`, `sources`, and `pending_restart`; environment values win |
| Downloads appeared beside `bin/` | Built binaries use their executable directory as the default data root |
| Desktop cannot start its core | Build/stage the expected binary and inspect the core log; see the desktop guide |

## Documentation maintenance

Keep documentation in the same change as the behavior it describes:

| Change | Update |
| --- | --- |
| API/model/generator behavior | Spec + generated files; this workflow and Architecture when semantics change |
| Config defaults, flags, paths | Configuration; Docker/Desktop overrides where affected |
| Backend state or lifecycle | Architecture; AGENTS only for durable implementation constraints |
| UI data flow or shared patterns | Frontend README; message README for translation conventions |
| Desktop protocol, IPC, paths | Desktop README and corresponding frontend bridge guidance |
| Build/release artifacts or channels | Release checklist and reference; Docker/Desktop instructions and root download links |
| Document structure | Docs index and incoming links, including root README translations |

Use English for technical guides and retain the root README languages. Keep procedures, facts, and design explanations in their owning document. Use relative repository links; preserve established paths and important heading anchors. Prefer links to manifests/source over repeated dependency-version inventories. Do not add historical narratives to AGENTS or claim a recommended procedure is an enforced runtime guarantee.

For a documentation-only change, verify links/anchors, commands, configuration facts, and the affected reader journeys. Builds are not a substitute for that review. Publication, signing, deletion, and update examples are instructions for the operator, not commands to execute while validating prose.
