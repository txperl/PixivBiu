# Architecture

PixivBiu v3 has a portable Go core, an embedded React SPA, and an optional Electron shell. The core uses chi with generated OpenAPI routing and pixivgo for upstream access. Configuration and application state are local JSON files; there is no database.

For commands, see [Development](DEVELOPMENT.md). Frontend implementation patterns live in the [frontend guide](../frontend/README.md); Electron details live in the [desktop guide](../desktop/README.md).

## Runtime shapes

| Mode | UI origin | Backend | Update owner |
| --- | --- | --- | --- |
| Development | Vite, normally `http://localhost:5173` | `127.0.0.1:4001` via Vite's `/api` proxy | Developer rebuild |
| Portable executable | Core HTTP origin | Same process, default `127.0.0.1:4001` | Core self-updater on release builds |
| Docker | Published host port | Core inside the container, listening on `0.0.0.0:4001` | Operator replaces image |
| Electron | `pixivbiu://core` | Main-process proxy to a private loopback port | electron-updater |

```mermaid
flowchart LR
    Browser["Browser SPA"] --> Core["Go core: generated REST API"]
    Renderer["Electron SPA: pixivbiu://core"] --> Protocol["Main-process protocol proxy"]
    Protocol --> Core
    Core --> Pixiv["Pixiv API / CDN"]
    Core --> State["Settings / token state / download index / scheduled tasks"]
    Core --> Files["Artwork files / image cache"]
    Core --> Hub["In-memory event hub"]
    Hub -. SSE .-> Browser
    Hub -. SSE through proxy .-> Renderer
```

The SPA calls `/api/v1` in every mode. Production assets come from [internal/web](../internal/web/web.go), which embeds Vite output. Hashed assets get immutable cache headers; unmatched browser routes use the SPA fallback. Unmatched `/api/v1` paths instead return a structured JSON 404. The core also registers `/docs` and `/openapi.json` in all builds.

## Modules and lifecycle

| Module | Responsibility |
| --- | --- |
| [cmd/server](../cmd/server) | Paths/flags in `main.go`; construction in `app.go`; reload hooks in `reload.go`; listener/drain in `serve.go` |
| [internal/server](../internal/server) / [internal/api](../internal/api) | HTTP middleware, generated routes, domain handlers, error projection |
| [internal/config](../internal/config) / [runtimepath](../internal/runtimepath) | Layered settings, reflected schema, atomic persistence, portable path resolution |
| [internal/pixiv](../internal/pixiv) / [auth](../internal/auth) / [state](../internal/state) | Upstream client, session lifecycle, PKCE verifiers, token store |
| [internal/download](../internal/download) | Jobs/tasks, workers, filenames, conversion and download index |
| [internal/schedule](../internal/schedule) | Scheduled tasks: finding new works and queueing them |
| [internal/inbox](../internal/inbox) | Ephemeral pub/sub, replay buffer and SSE |
| [internal/imgcache](../internal/imgcache) | Same-origin image proxy and on-disk cache |
| [internal/update](../internal/update) | Release discovery, checksum/signature validation and binary replacement |
| [internal/atomicfile](../internal/atomicfile) | Shared temp-file + rename writer |
| [internal/browser](../internal/browser) / [sysproxy](../internal/sysproxy) | Browser launching and OS proxy discovery |

The [Docker health check](DOCKER.md#health) invokes the same executable with `-healthcheck`. This mode probes the running core and exits before the desktop handshake, path resolution or application construction.

Construction does not start background work. The entrypoint owns service starts, context cancellation, and cleanup. Shutdown closes hub subscriptions first, then drains HTTP with the configured timeout, so SSE cannot hold the drain open. Normal shutdown reports a drain error. Restart logs a timeout, force-closes HTTP, explicitly shuts down schedule/download/Pixiv services, and still re-execs. In standalone mode, Unix replaces the process image and Windows launches a successor through the platform helper. With `-desktop-managed=1`, restart returns exit code 75 only after worker cleanup and the Electron supervisor creates the successor. The private stdin pipe carries stop requests and cancels the normal lifecycle when the parent disappears; managed startup advertises `pixivbiu-desktop/1` on stdout. See the [desktop lifecycle protocol](../desktop/README.md#managed-lifecycle-protocol) for handshake, retry and shutdown deadlines.

Port fallback tries up to ten consecutive ports, bounded by 65535. Only platform-classified unavailable-port errors trigger it; Windows includes reserved ports reported as access denied. The actual bound URL is printed and used for browser auto-open. Standalone Windows startup errors pause when launched as the sole console owner so double-click failures remain visible. Managed startup never pauses and returns exit code 76 for a platform-classified port conflict, allowing the shell to retry without treating arbitrary startup failures as port races.

## HTTP contracts and trust boundary

The [OpenAPI spec](../api/openapi.yaml) owns routes, types, parameters, and response shapes. Generated methods attach to `APIHandler`; registration uses `api.HandlerWithOptions` with `/api/v1`. See the [generation workflow](DEVELOPMENT.md#openapi-workflow).

`/openapi.json` serves the bundled document directly. The [generator template](../api/cfg.yaml) emits compressed JSON, and [GetSpecJSON](../internal/api/spec.go) decodes and caches the bytes on first use. A contract test checks that every reference resolves within the document. Schema loading stays in the build tools. Authentication remains in the application handlers.

Authentication represents the core's shared Pixiv session. It is not a separate login or authorization boundary for each browser that can reach the server. The portable core binds loopback by default. A deployment exposed to other machines needs access control at its network/reverse-proxy boundary.

Open operations include health, the auth/onboarding surface, the image proxy, system version, and cached update status. Browsing, settings, downloads, events, and update check/apply require the Pixiv session. Comment writes and the update apply operation also require `X-PixivBiu-App`, sent by the shared frontend API client; preserve this browser CSRF guard and the absence of cross-origin permission to send it. It is not a secret or a replacement for network access control.

Pixiv-backed pagination returns `next_offset` or `next_max_bookmark_id`; send non-null continuation values back unchanged. Null means the end. Downloads use `page`/`per_page`, newest-first ordering, a filtered total, and global active/done counts.

Illust search fetches several upstream pages in parallel for each result page. Settings under `search.sample.*` control the window size and concurrency. The merge continues through short or empty pages while `next_url` points to a higher offset. Errors past the end are ignored. Earlier errors fail the window because the client's fixed stride would otherwise skip results. Native sorts keep Pixiv's order. Bookmark and view counts rank only the current window of newest-first results. `popular_desc` is Pixiv's own popularity order and needs Premium.

`popular_mix` finds popular works of any age for every account, Premium or not. Its sources form one row of upstream pages: Pixiv's popular preview, then the query with `10000users入り`, `5000users入り` and `1000users入り` added in turn, one page deeper each round. Each window takes the next `search.sample.pages` of them, at least four so that every tag is always covered. Tagged works under 1,000 bookmarks are dropped because milestone tags are user-made and often wrong; the rest are deduplicated and ranked by bookmarks within the window. Paging ends once every tag has run out, so a niche tag may show only the preview's couple of dozen works.

### Artwork comments

[Comment routes](../api/paths/comments.yaml) use the shared Pixiv session. Top-level comments and each expanded thread have independent increasing offsets. The core omits missing totals, strips history and pagination on closed pages, and reports a personal posting restriction separately. An upstream 403 alone says nothing about the creator’s settings.

[Comment writes](../internal/pixiv/comments.go) verify the expected account, refresh expiring credentials before dispatch, and pin the identity. Each submission carries either text (up to 140 Unicode code points, including inline emoji codes) or one stamp, with an optional parent ID. A 201 response requires a positive Pixiv receipt ID. The SDK avoids redirects on writes. Neither the service nor the SPA automatically retries a public write, including after a 401. On deletion the caller supplies the source artwork, optional thread root and page offset. The service rereads that page with the pinned client, checks both comment and author IDs, and refuses to proceed if the account changed or the row moved. Creator moderation is outside this API.

The [handler](../internal/api/handler_comments.go) remembers public stamp URLs from the Pixiv catalog and comment pages by numeric ID. Only matching generated raster images on `https://s.pximg.net/common/images/stamp/generated-stamps/` qualify. Inline emoji have a distinct ID space. The core constructs their URLs from an allowlist of built-in PNG numbers under `https://s.pximg.net/common/images/emoji/`. Both authenticated image routes take only IDs, share the coalesced disk cache, reject redirects and limit each image to 2 MiB. The open image proxy retains its own host restriction.

### Bookmark tags

`GET /illusts/{id}/bookmark` aliases pixivgo's bookmark detail, including `name` and `is_registered`. Only registered tags belong to the saved bookmark; other tags are upstream suggestions. `PUT` keeps the `addBookmark` operation and 204 response: omitted fields preserve the existing value, `tags: []` explicitly clears tags, and a new bookmark defaults to public. Public/private belongs to the bookmark record. `GET /users/{id}/bookmark-tags` returns upstream `bookmark_tags` and `next_offset` for one visibility partition; private directories require the current account.

The Pixiv service pins credentials and identity for both initial requests and the existing single auth-refresh retry. A reference-counted, cancellable lock per account/artwork serializes detail reads, read/modify/write, and cancellation; entries are removed after their last waiter. Failed preservation reads never fall back to defaults. Ordinary write failures are not replayed. This protects this core's requests; concurrent Pixiv website changes still use last-save-wins behavior.

Tags are trimmed, empty entries removed, and deduplicated by their original spelling, with a maximum of ten. The App-API joins names with spaces, so internal whitespace cannot be represented without loss and is rejected with a field validation error. Unicode and punctuation otherwise use ordinary form encoding. The SDK must distinguish nil tags (omit the parameter) from a non-nil empty slice (send an explicit empty `tags[]`); see its bookmark encoding tests. Do not clear by deleting and re-adding the bookmark.

Upstream tag counts can lag and overlap. Never sum them into a bookmark total. Keep unavailable counts nullable in Query data; bookmark-tag controls render them as `0` while showing loading and errors separately. Before release, verify clear/replace and Unicode round-trips with an isolated Pixiv account. Local fixtures verify UI and wire behavior but cannot establish Pixiv's production interpretation of an empty parameter.

### Errors and logs

Handlers call `WriteError`; `classify` is the central wire-error projection. Generated parameter-validation failures use the same path. Add a known sentinel for a localized error code or implement `UserError` for safe dynamic authored text. Do not construct response errors independently or copy raw upstream bodies.

| Field | Meaning |
| --- | --- |
| `code` | Stable machine token for HTTP/application failure |
| `kind` | `validation`, `app`, `upstream`, or `internal`; determines UI rendering |
| `message` | Usually empty; non-empty `app` messages are explicitly authored for display |
| `fields` | Validation map; dotted config key or parameter name, with `_` for a general error |
| `upstream` | Upstream status and stable reason (`invalid_grant`, `rate_limit`, `generic`), not the raw body |
| `request_id` | Request-log correlation; absent on frontend-synthetic errors |

The codes are `unauthenticated` (401), `bad_request` (400), `forbidden` (403), `not_found` (404), `conflict` (409), `rate_limited` (429), `upstream_error` (502), and `internal_error` (500). An expired access token alone does not require logging in again: refresh and retry can preserve the session.

Middleware order is RequestID → RealIP → httplog. httplog owns panic recovery; adding another Recoverer loses the intended structured error path. Request errors and attributes attach to the single request log via `httplog.SetError/SetAttrs`. The request logger skips successful artwork, stamp and emoji image responses (`skipRequestLog`) and records failures. Background events use slog. Both use ECS normalization, such as `@timestamp`, `log.level`, and `error.message`. Backend logs stay in English.

Logs normally use stdout. `log.file` redirects slog to a rotating file rather than teeing it to inherited stdout; startup validates the destination. The process also suppresses SIGPIPE termination from closed inherited output pipes. The boot banner remains on stderr in standalone mode; managed desktop mode suppresses it and captures early diagnostics through pipes. Raw diagnostics can contain private upstream/proxy details: redact them before sharing.

## Authentication and onboarding

The [state store](../internal/state/state.go) atomically persists refresh token, access token/expiry, and user identity. It requests file mode 0600 and parent mode 0700 on systems honoring Unix modes. Tokens never belong in settings or env.

The refresh token defines the session. A valid saved access token is reused at boot; missing/near-expiry credentials refresh. The background loop refreshes ahead of expiry. Authenticated `pixiv.Call/Exec` operations refresh first when the saved access token is already past its expiry (after sleep or a long idle), and otherwise refresh once and retry after a 401, coordinated under the refresh lock with a same-identity client. Transient refresh errors keep the session. Permanent `invalid_grant` clears it and exposes `session_expired`; an invalid manually submitted login must not clear an existing good session.

Onboarding tests connectivity before login. Proxy detection reads OS/env candidates without network requests or persistence and strips credentials from returned addresses. A connectivity test can persist a working proxy only before authentication. `reachable:false` is a normal 200 result, not a server error.

PKCE start issues a verifier in an in-memory, single-use store (ten-minute TTL, 64-entry cap); exchange consumes it. The browser flow asks the user to capture the callback URL from DevTools Network and accepts either that URL or its code. Desktop intercepts the validated callback in its OAuth window. Both use the same code exchange and subsequent token lifecycle. Restarting the core loses pending PKCE verifiers; start a new flow if one expires or is consumed.

## Settings and paths

The Config structs define keys/types and metadata; `baseDefaults` supplies static defaults. `app.update.channel` derives its default from build maturity before Manager construction. Explicit channel overrides are retained even if they currently equal the default.

Manager validates/persists API changes and updates the effective snapshot. Services consume hot values through their live state or registered reload hooks; restart fields remain pinned. Settings are saved as overrides using atomic writes. Manual edits are not a live-reload interface. See [Configuration](CONFIGURATION.md) for masking, reset semantics, path precedence, and the complete reference.

## Downloads and recovery

The Manager exposes job operations to HTTP and publishes through an inbox interface; it does not depend on SSE. Each job contains tasks for its files. Workers use the configured concurrency and bounded exponential retry. Cancellation, local filesystem errors, and most explicit 4xx responses are non-retryable; 408/429 may retry.

The download index persists durable state at submission, completion, cancellation, and recovery boundaries. Progress ticks are ephemeral; a running transition need not be written because recovery requeues queued/running work. Files download to the short same-directory `.pixivbiu-<taskID>.part` before rename, so the temporary name does not extend an already-long media name. Failed/cancelled transfers and failed renames remove partials. Recovery does not resume HTTP byte ranges. Persisted written media can be reused while pending conversion or metadata is completed; already-converted ugoira outputs are not converted again.

A job is the cleanup boundary. Failure or user cancellation collects only paths marked written by that job (`Task.WroteFile` and `Task.WroteMetadata`); filesystem cleanup happens outside the main Manager lock. Those flags are ownership bookkeeping, not protection against another process replacing the same path. History removal (`Remove` / `RemoveTerminal`, including the DELETE API) never deletes artwork or metadata files.

Collision resolution checks existing files and in-flight reservations, adding browser-style numbered suffixes and eventually a checked random suffix within the filename byte budget. Media, optional JSON sidecars, and ugoira intermediate zip paths are reserved together using one suffix. Recovery resolves collisions again for unwritten tasks and retains paths for already-written ones.

Optional metadata exports pin `download.save_metadata` and an immutable upstream JSON snapshot per job at submission. A nil snapshot keeps old jobs compatible and metadata disabled. Tasks run media download, optional conversion, sidecar writing, then completion using the existing status/event model. Written media ownership is persisted before metadata so recovery can reuse it. Sidecars use the shared temporary-file/rename writer outside the Manager lock. An existing JSON is accepted only when it exactly matches the expected export, including job/task identity; this recovers the window after a JSON rename but before the ownership flag was persisted. Other existing JSON is neither overwritten nor claimed for cleanup. Cancellation after a successful write still removes the late sidecar; shutdown retains it for queued recovery. Multiple files are not one atomic transaction: a crash before ownership persistence or between persistence and cleanup can leave orphan files, consistent with the existing download recovery boundary. No directory scan or background index is introduced. See [Artwork metadata](CONFIGURATION.md#artwork-metadata) for the export format and user-facing behavior.

Templates are parsed at startup and on settings validation. Titles/usernames are pre-sanitized; final path segments are sanitized and byte-clamped. Explicit template separators can create directories. Output directories may be absolute, while filename templates remain relative. The data root anchors relative output. See [Path templates](CONFIGURATION.md#path-templates) for variables and examples.

Ugoira format is pinned per job: animated WebP uses pure-Go nativewebp, GIF uses the standard library with a Plan9 palette, and `none` keeps the zip. Conversion runs in the worker; errors fail the job. Format changes cannot change an already submitted job's reserved extension.

Downloads and zoom prefer per-page originals for multi-page works, or `meta_single_page.original_image_url` for single pages, with a large-image fallback.

## Scheduled tasks

A task is a source (new works from following, bookmarks, one artist, or a ranking) plus a trigger (an interval from 15 minutes to 7 days, or daily at a local time). Its only action is handing works to the download Manager, which owns everything after that, retries included.

Each run lists the source newest first down to the task's marks, skips works in the archive, submits the rest oldest first, and moves the marks only once all of them are queued. The archive is the set of works any task has queued, kept apart from download history so that clearing history downloads nothing again. A run that fails or is interrupted leaves the marks alone, and the next one lists the same range and skips what the archive holds. Works already queued, running or completed in the Manager are archived without being submitted, which also covers a crash between submitting and saving the archive.

| Source | Mark |
| --- | --- |
| Following, artist (illustrations and manga separately) | The highest work ID seen, so newly followed artists don't bring in old works |
| Bookmarks | The first page's work IDs and its `max_bookmark_id` cursor. When a page crosses the previous cursor, fetching from that cursor again identifies older bookmarks shifted up by removals. |
| Ranking | None: each run takes the current top N |

A new task runs at once, except one for new bookmarks only, described below. When existing works are excluded, the first successful following or artist scan uses Pixiv's `create_date` to include works published strictly after task creation, even after a delayed start, retry or restart. Missing or invalid publication dates are skipped during that scan. Pixiv omits bookmark timestamps, so creation of a task for new bookmarks reads and saves the starting page before returning success, possibly alongside another task's run. That counts as its first run, and the next one follows the trigger. If the lookup fails, no task is created. Rankings always take the current top works.

Works Pixiv marks as invisible or answers with 404 are skipped. Other errors end the run. The scheduler rechecks download history after waiting for capacity. The download Manager checks again under the job insertion lock to catch intervening manual submissions. Explicit manual downloads can still request another copy.

One goroutine compares the wall clock every minute and runs due tasks one after another, spacing its Pixiv requests and waiting while 50 downloads are active. The next run is derived from the last one rather than stored, so runs missed during sleep or downtime collapse into one and time-zone changes need no migration. Intervals count from the start of a run, to the minute; runs never overlap, and one that outlasts its interval is followed by a single run. Failures retry after 15 minutes, doubling, but never later than the regular time. Tasks belong to the Pixiv account that created them and neither run nor appear for another. Disabling or deleting a task cancels its run. The scheduler starts after the download Manager and stops before it, because a run submits jobs.

A first run that includes existing works reads the whole source before queueing, so its progress has a total: the count found while listing, then how many are dealt with. Progress lives in memory only and is published at most once a second. Pausing keeps it on show; resuming lists again, and archived works bring the count back to where it was.

Tasks and the archive share `usr/schedules.json`. The `schedule.changed` event carries no data; clients refetch `GET /schedules`.

## Events and resynchronization

`GET /api/v1/events` is one authenticated SSE stream. `?topics=download,system` filters it; omitting topics subscribes to all.

1. A reconnect sends Last-Event-ID.
2. If retained in the ring buffer, events after that ID replay before live events.
3. If the ID is unavailable, the subscriber receives `system.resync` with `{"reason":"buffer_evicted"}` and switches to live events.
4. Clients refetch authoritative REST state on reconnect/resync, including after a core restart that discarded the entire in-memory ring.

```text
id: <event-id>
event: download.task.progress
data: {"id":"<event-id>","ts":"<timestamp>","topic":"download","type":"task.progress","data":{}}
```

The frame illustrates the envelope; event-specific payloads are in OpenAPI. Treat IDs as opaque. The stream flushes frames, opts out of the normal write timeout, and sends `:keepalive` comments. Reverse proxies must preserve streaming. Task progress is throttled; terminal transitions flush final progress. Slow/disconnected clients must recover from REST rather than treating the stream as durable storage. There is no persistent unread inbox.

## Image proxy and cache

The open `GET /api/v1/proxy/img?url=...` endpoint only accepts the allowed Pixiv CDN host. Input validation and redirect validation are distinct boundaries: invalid client URLs fail with 400; cross-host upstream redirects fail with 502. Input checks use the allowlist in [internal/imgcache](../internal/imgcache); redirect checks use `pximg.CheckRedirect` in [internal/pximg](../internal/pximg), which allows hops on the host being fetched or to the official CDN.

The optional `image.upstream` mirror is applied only to the outgoing request: clients, cache keys, download filenames, and the desktop CSP keep seeing canonical `i.pximg.net` URLs, so changing the mirror keeps the cache. The image proxy and downloads share the setting. A fast mirror failure (connect/TLS error, refused redirect, non-2xx other than 429, or a non-image body) falls back to the official CDN once; timeouts and cancellation do not, so a dead origin can't double the wait. The proxy logs the first fallback per configured mirror. Because cache misses stream, the proxy falls back only while no byte has reached the client; a mirror that fails mid-body aborts that response instead.

A miss streams bytes to the client as they arrive from upstream; concurrent misses for one image join a single in-flight fetch, which is cancelled when its last client disconnects and stored only once complete. A failure before the first byte returns the error envelope; a failure mid-stream aborts the connection so the browser never caches a truncated image. HEAD and Range requests during a fetch wait for the whole image. Upstream images use the configured proxy, Referer, and timeout; bodies over 64 MiB are rejected instead of cached truncated. Responses have immutable cache headers. Frontend `PximgImage` rewrites URLs and reveals decoded images over its fallback.

Cache files live at `<cacheRoot>/img`. A background sweep uses actual filesystem state, deleting oldest-by-mtime files above the configured cap. Cache hits periodically touch mtime for approximate LRU. The periodic timer always reconciles; debounced write signals reconcile only when an approximate byte total (last sweep plus bytes written since) exceeds the cap, so browsing doesn't re-walk the directory every few seconds. The size cap hot-reloads. The cache is regenerable and does not need to be backed up with auth/settings/download history.

## Updates and distribution

One `v*` tag releases the core with its embedded SPA, the desktop app bundling that same core, and the Docker image, at one version in one GitHub Release. The core updater checks version/channel and the presence of its own archive and checksums, ignoring the desktop files beside them, then verifies the archive on apply. Trusted minisign keys are compiled into official builds. Apply is single-flight, replaces the executable, and requests restart only after the response; development versions are refused.

The desktop UI routes updates through the preload bridge and electron-updater. The shell disables the core's automatic update loop. Docker operators replace the image; the core has no dedicated container-detection no-op for apply. See the [release reference](RELEASE_REFERENCE.md#update-verification) for the trust model and the [release checklist](RELEASE.md) for publishing procedures.
