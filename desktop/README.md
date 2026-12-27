# PixivBiu Desktop (Electron)

A thin Electron shell around the single-binary PixivBiu core. The shell launches the same portable Go binary as a managed child ("sidecar"), waits for the private protocol handshake and `/api/v1/health`, then proxies its embedded SPA through the stable `pixivbiu://core` origin. The random loopback port remains private to the main process.

What the shell adds:

- **Automated Pixiv login.** Instead of copying the OAuth callback URL out of DevTools, a Chromium window opens Pixiv's hosted login and intercepts the `…/auth/pixiv/callback?code=…` redirect automatically (captcha / 2FA render natively). The captured code goes straight into the existing `POST /auth/oauth/exchange`. See `src/oauth-window.ts`.
- **Whole-app updates** via `electron-updater` from the project's [Releases](https://github.com/txperl/PixivBiu/releases/latest) (`github` provider), where each version's desktop files sit beside its core archives. The shell disables the core's automatic update checks, and the desktop UI uses the shell's updater. See `src/updater.ts` and the [release guide](../docs/RELEASE.md).

See [Development](../docs/DEVELOPMENT.md) for repository setup and [Release](../docs/RELEASE.md) for publishing. Dependency versions are pinned by `package.json` and `package-lock.json`.

## Protocol, security, and lifecycle

The main window loads `pixivbiu://core/`. The main window uses the in-memory `pixivbiu-main` session. Its stable origin keeps renderer storage and security checks consistent when the core restarts. `core-protocol.ts` forwards trusted core-origin requests to the current sidecar port, preserving method, body, and application headers. It removes transport/origin headers that would break the upstream request and adds the application's CSP and related response headers. Artwork, stamp and inline emoji images (`/api/v1/proxy/img`, `/api/v1/comment-stamps/{stampId}/image` and `/api/v1/comment-emojis/{emojiId}/image`) go through a separate Node HTTP connection pool in the main process instead of `ses.fetch`. Chromium allows about 6 connections per host, SSE keeps one of them, and a grid of uncached thumbnails used to queue every API call behind it.

The scheme enables fetch and streaming. The response body is wrapped so consumer cancellation aborts upstream work; returning an uncancellable SSE stream would leak subscriptions and exhaust the connection pool. Preserve streaming rather than buffering a whole response. The scheme is registered before app readiness, and the protocol handler is installed afterwards.

The core starts on a selected loopback port with fallback disabled. Startup retries only a confirmed port conflict (three attempts maximum), requires the managed protocol handshake and bound-port acknowledgement, and polls health for up to 20 seconds per attempt. A single-instance lock prevents another shell from spawning a second core against the same data directory. The shell spawns the core as soon as it holds the single-instance lock, before Electron is ready, so the two start in parallel; the bound-port acknowledgement on stdout wakes the readiness poll immediately instead of waiting for its next 100 ms tick. `electron-updater` is loaded after the window is created rather than at module load. The window appears with a startup page while readiness is pending. Startup failures and unexpected runtime exits show an authored failure page with retry and log-folder actions; raw child diagnostics never become page content. There is no general automatic crash-restart watchdog.

The startup page shows the app icon, 64px and centered: it settles in once (fading and scaling up from 96% over 500ms), then a white highlight sweeps across its star every 2s (0.9s across, then a rest) while everything else holds still. The icon is inline SVG in `src/startup-logo.ts`, exported from Figma (see Icons). The status uses the transitions-dev Texts reveal: after three seconds, `Opening PixivBiu…` rises 12px into place while fading in and clearing a 3px blur over 500ms, without moving the icon. The startup document leaves both the root and body transparent on macOS and Mica-capable Windows, exposing the same native backdrop configured for the sidebar; its status follows the system light/dark appearance before the SPA loads. Linux and older Windows retain the solid surface fallback, and forced-colors mode uses the system Canvas background. Failure pages retain their solid background. Browser previews cannot reproduce the native material. The status is available to assistive technology from the start. Reduced-motion and forced-colors modes keep the icon still and reveal the text after the same delay without a transition. The page requires no core, external assets or new IPC; its small, fixed reveal script is authorized by a SHA-256 hash in the startup document's CSP, while arbitrary inline scripts remain blocked. Core readiness navigates directly to the SPA with no minimum splash duration or animation-completion gate. Failure/retry behavior and the native title-bar/fullscreen reservation remain owned by the existing lifecycle and chrome helpers.

Security decisions live in [security.ts](src/security.ts) and their callers:

- Main and OAuth renderers are sandboxed, with context isolation and Node integration disabled. The main renderer receives only the typed preload bridge.
- OAuth/update IPC checks the sender is the main window's main frame at the trusted core origin. Validating just the sender URL is insufficient.
- Main-window navigation stays at the core origin; external links are restricted to validated HTTP(S) URLs without credentials and opened via the OS browser.
- OAuth accepts the exact approved login and callback URLs, with clean authority. Its separate session does not expose the main preload bridge.
- Permission handlers deny unsupported capabilities; the main app allows only its explicitly scoped clipboard behavior. Do not loosen CSP, permissions, sandboxing, or navigation guards to work around a frontend bug.
- Packaging sets Electron fuses in `electron-builder.yml` and removes unused macOS hardware-permission declarations via `build/after-pack.cjs`.

Keep `preload.ts` aligned with [frontend/src/lib/desktop.ts](../frontend/src/lib/desktop.ts), and keep the OAuth callback constant aligned with `internal/pixiv/oauth_code.go`. The bridge offers OAuth capture, update operations/status subscription, a bounded UI-preference read/write API, platform/chrome flags, and read-only fullscreen state; it never exposes a generic IPC or filesystem API.

## Sessions and UI preferences

Normal startup never opens a persistent Chromium session or initializes `safeStorage`. The main window, protocol handler, permission policy and core proxy all use `pixivbiu-main` (no `persist:` prefix). Use that session’s `protocol` and `fetch`; global `protocol.handle` and `net.fetch` would reintroduce the persistent default session. Electron-updater uses its own in-memory session, and release notes are fetched through the in-memory `pixivbiu-release-notes` session. Cookie encryption stays enabled as defense in depth for any future persistent session, but normal application and OAuth traffic have no on-disk cookie store to encrypt.

Each OAuth attempt creates a unique in-memory session with caching disabled. Completion, cancellation and timeout close the window and clear storage, cache, HTTP authentication and connections. Popups are denied so they cannot create default-session windows. Pixiv’s remembered-account/device cookies do not survive authorization attempts; occasional reauthorization may require credentials, captcha or 2FA again. The core’s persisted refresh token still maintains PixivBiu login across restarts and is separate from Electron cookies. The core token state remains a permission-restricted JSON file, not encrypted by Electron’s Cookie fuse.

Only `PARAGLIDE_LOCALE`, `pixivbiu.general-filters`, `pixivbiu.search.history.v1`, `pixivbiu.activity-bar`, `pixivbiu.theme`, `pixivbiu.seed-color` and `pixivbiu.keep-running` are persisted by the shell in versioned `userData/ui-preferences.json`. Main-process IPC checks the trusted main frame, allowed keys and size limits, and atomically replaces the file before acknowledging a write. The SPA hydrates its in-memory localStorage before importing App (including module-level preference readers and Paraglide); explicit preference writes update both the working copy and the shell store. Browser builds keep normal localStorage persistence. Storage failures fall back to usable in-memory preferences and emit diagnostics without preference contents. New persisted UI fields must be added to both explicit allowlists and use the preference adapter; tokens and generic filesystem paths are forbidden.

This internal-test transition does not import or delete old Chromium profiles or keychain entries. Previous browser-only preferences start at defaults; core settings, login and downloads retain their own storage. Development uses a separate `PixivBiu Development` identity and userData directory. Validate startup and OAuth with a signed macOS package, including a locked/denied keychain and repeated launches; TypeScript and unit tests cannot prove the absence of native prompts.

## Layout

| File | Responsibility |
|------|----------------|
| `src/main.ts` | App lifecycle; orchestrates core + window + updater; IPC handlers |
| `src/core-process.ts` | OS paths, first-run defaults and managed-core environment |
| `src/core-supervisor.ts` | Single-flight startup, protocol handshake, readiness, settings restart and bounded shutdown |
| `src/core-diagnostics.ts` | Bounded startup/stderr snapshots, independent of the core business log |
| `src/core-protocol.ts` | Stable renderer origin, HTTP forwarding, separate image connection pool, streamed response cancellation |
| `src/security.ts` | Shared URL, CSP, OAuth, and IPC sender policies |
| `src/window-chrome.ts` | Platform title bars/backdrops, fullscreen notifications and startup-page chrome |
| `src/startup-screen.ts` | Self-contained, accessible pre-core loading presentation |
| `src/preferences.ts` | Versioned, bounded and atomic persistence of non-credential UI preferences |
| `src/theme.ts` | Maps the SPA's appearance preference to `nativeTheme.themeSource` |
| `src/window-state.ts` | Persist/restore window bounds (`userData/window-state.json`) |
| `src/menu.ts` | Application menu (standard macOS roles; none in packaged win/linux) |
| `src/oauth-window.ts` | OAuth window that intercepts the Pixiv callback → returns the code |
| `src/preload.ts` | `contextBridge` → `window.pixivbiu` (the SPA mirrors this in `frontend/src/lib/desktop.ts`) |
| `src/updater.ts` | `electron-updater` wiring + IPC to the renderer |
| `src/update-controller.ts` | Sequenced snapshots, download/install single flights and shutdown coordination |
| `src/update-store.ts` | Atomic cache index, SHA-512 verification and next-launch installation receipts |
| `src/update-types.ts` | Main/preload update contract and safe error categories |
| `src/release-notes.ts` | Pure helpers collecting changelogs, in every language, across skipped versions |
| `electron-builder.yml` | Packaging / signing / publish config |
| `build/icon.icns` / `icon.png` | macOS bundle icon and Linux/runtime icon, generated from the Unix artwork |
| `build/icon.ico` | Multi-size Windows executable, installer, and runtime icon |
| `build/trayTemplate.png` / `@2x` | Monochrome macOS menu bar template icon |
| `src/tray.ts` | Windows tray / macOS menu bar icon and its localized menu |
| `build/after-pack.cjs` | Checks package contents before signing and removes unused macOS hardware-permission declarations |
| `build/package-audit.cjs` / `package-report.cjs` | Validates payload, languages and core architecture; reports final app and artifact sizes |
| `build/entitlements.mac.plist` | Hardened-runtime entitlements |
| `resources/<arch>/` | The Go core binary per arch (`x64` / `arm64`), staged at build time (gitignored) |

## Window & chrome

The shell retains native window controls; the SPA accounts for their space according to the actual platform chrome (`src/window-chrome.ts`):

- **macOS**: `titleBarStyle: hiddenInset`; traffic lights float over the sidebar (`trafficLightPosition`). The window uses `vibrancy: "sidebar"` with a fully transparent `backgroundColor`, so the splash is full-window frost (solid when the user chose a solid window) and, once loaded, the sidebar/activity rail stay frosted while the content area paints opaque.
- **Windows 11 (22H2+)**: `titleBarStyle: hidden` + `titleBarOverlay` (transparent caption-button strip, 36px) + `backgroundMaterial: "mica"`. A compact SPA title bar blends with the sidebar material and reserves a full-width row above all application content. In the main layout, the sidebar has no top separator; a 1px border follows the main surface's rounded upper-left corner and continues across the activity panel/rail, tracking sidebar resizing. Other routes retain the title bar's full-width bottom separator. Borders use the SPA's border color and stay inside their allocated heights. Older Windows falls back to a solid surface-colored window with a solid overlay.
- **Linux**: native frame, solid background (frameless/transparent windows are unreliable across compositors).

Appearance follows the SPA's `pixivbiu.theme` preference (`src/theme.ts`). The main process sets `nativeTheme.themeSource` from the stored value before creating the first window and again whenever the SPA writes that key, so vibrancy/mica, `prefers-color-scheme` in the startup/failure pages, and the renderer agree. Solid backgrounds and Windows caption-button colors come from light/dark surface pairs matching the SPA's pre-JS fallbacks; `applyWindowTheme` re-colors an open window on `nativeTheme` `updated`.

On Windows, `WindowLayout` reserves `--window-content-top`, using Chromium's `env(titlebar-area-y)` plus `env(titlebar-area-height)` with a 36 CSS-pixel minimum matching `WCO_HEIGHT`. This minimum also protects first paint and unavailable/zero geometry; zoomed-in content may retain a taller row than the native buttons. The title text uses `env(titlebar-area-x)` / `env(titlebar-area-width)` and stays hidden if horizontal geometry is unavailable, so no caption-button width is guessed. Both the title bar and the main sidebar's empty space are draggable; `data-window-sidebar` explicitly opts the sidebar into `app-drag` on Windows, with local exceptions for its navigation/account controls. The activity rail remains ordinary Windows content. Native controls own minimize, maximize, close and window-system interactions.

On macOS, the SPA retains a 32px invisible top drag band (just below the traffic lights) at negative z-index and 44px sidebar-only traffic-light padding; no extra toolbar row or page padding is added. Sidebar/activity-rail empty space remains draggable. Interactive elements opt out only within chrome/control scopes (`app-drag`, semantic headers/forms/navigation/toolbars/tab lists, and `data-app-controls`); on Windows the automatic control scope is restricted to `data-window-sidebar`. Custom widgets can use `data-app-no-drag` or `app-no-drag` on either platform. Shared popup surfaces, modal backdrops, scrollbars and resize handles also opt out on both platforms so they remain interactive over draggable sidebars. Shared dialogs re-add the same macOS drag band inside their portal, after the backdrop and before the popup: the window stays movable while a dialog is open, the backdrop below the band still closes it on click (macOS drag regions never deliver clicks to the page), and a popup overlapping the band still receives clicks. Ordinary artwork cards and links do not declare a window region: Electron can subtract a scrolled `no-drag` rectangle even when overflow has clipped its paint, causing invisible content to disable title-bar dragging. Do not restore a global interactive-element rule or reset all content to explicit `app-region: none`. Browser and Linux builds have no SPA title-bar row or drag regions. Fullscreen disables the SPA drag surfaces and exceptions and removes title-bar/traffic-light spacing.

`windowChrome.read()` and `windowChrome.onState()` expose only `{ fullscreen }`. The main process combines native and HTML fullscreen, publishes after page load and state changes, and checks the trusted main frame for reads. The SPA subscribes before its initial read and ignores a stale snapshot after an event. HTML fullscreen also has a renderer-side fallback; missing bridge/geometry information conservatively keeps normal spacing. Authored startup/failure data documents share the shell's title-bar height and consume notifications through preload, but cannot invoke the core-origin read IPC.

The content viewport fills the space below the title bar; route roots use parent height. Windows dialog portals are centered and bounded within that viewport. Floating menus, popovers, selects and tooltips receive its measured rectangle as their collision boundary, updated on resize/fullscreen/zoom; item-aligned selects use anchored positioning while a top inset is present. Keep the actual page scroller at `[data-app-scroller]`. The [frontend guide](../frontend/README.md#desktop-integration) owns these component conventions.

The SPA learns what the shell actually did via `platform.frameless` / `platform.frost` on the preload bridge (wired through `webPreferences.additionalArguments` as `--pixivbiu-frameless` / `--pixivbiu-frost`), and only then draws the matching chrome and translucent surfaces. Missing flags mean framed/opaque. `platform.frost` is a capability: the SPA shows the material only while its **Window material** preference (`pixivbiu.window-material`, Settings → General) is translucent and the OS does not ask for reduced transparency; otherwise it paints opaque surfaces over the material, which the window keeps. The startup page reads the same stored preference (`translucentFromPreference` in `src/theme.ts`). The shell and the SPA it embeds always come from the same release, so a layout change ships to both at once.

Window size/position persist in `userData/window-state.json` (`src/window-state.ts`; default 1440×900, validated against the current displays on restore). **Keep running after the window closes** (Settings, Windows and macOS, on by default) decides what closing the window means. When on, closing the window releases its renderer while the core and downloads continue, and a tray icon (Windows) or menu bar icon (macOS) shows the app is still running; on macOS the Dock icon also stays. Clicking the tray icon, the Dock icon, or launching the app again reopens the window against the same core. The icon's menu, in the app language, has Open PixivBiu, then Settings and Exit (macOS: Settings… and Quit) below a separator; Windows opens the window on single- or double-click and shows the menu on right-click, while macOS shows the menu on click. When off, there is no icon and closing the window quits. Linux always quits on close. The macOS app menu also has Settings… (Cmd+,). Quitting from the background mode hides the icon and window immediately while the core shuts down; a shutdown failure brings both back so the user can retry. If the Windows tray cannot be created, closing the window quits.

## Develop

```bash
# From the repo root: build the core (embeds the SPA) so the shell has it.
make dist                              # -> bin/pixivbiu (.exe on Windows)

cd desktop
npm ci
npm start                                # tsc -> electron .
```

`npm run check` builds the shell and runs release/security contracts plus real subprocess lifecycle tests (including parent death, port conflicts and forced termination); `npm run typecheck` checks types without emitting. `npm run test:native` runs an isolated Electron smoke fixture (requires frontend dependencies) covering memory sessions, the protocol proxy, sandboxed preload, preference persistence and window recreation. `PIXIVBIU_SMOKE_CORE_BIN=/absolute/path/to/bin/pixivbiu npm run test:native-core` runs Electron against a freshly built host core in a temporary profile with synthetic auth and external traffic directed to a closed local proxy; it checks two real settings restarts, the stable protocol, SSE drain, failure-page navigation and core shutdown. Use the `.exe` path on Windows. On Windows or macOS, `npm run test:native-tray` uses a built host core and an isolated profile to verify tray setup, locale changes, a download finishing without a window, reopening against the same core, and explicit quit. Real Pixiv OAuth, signed-package keychain behavior, window chrome and Windows console visibility still require manual native validation. The root `make desktop-dev` convenience target currently uses `npm install`; the manual sequence above uses the lockfile strictly.

After `cd frontend && bun run build`, run `npm run test:native-chrome` in `desktop`. This uses the built SPA, synthetic local API/artwork, temporary profile and production preload/tracker to check Filter/search pointer clicks, remaining content height, viewer/dialog bounds, login layout, zoom and fullscreen state. On Windows, the read-only `windows-window-hit-test.ps1` helper checks native `WM_NCHITTEST` results over real scrolled artwork and its fallback, search controls and dialogs, accounting for window DPI and renderer zoom. It also tests the macOS CSS layout in a frameless Windows fixture; this is not native macOS validation. The suite exercises real host fullscreen transitions and simulated Windows/macOS/Linux/browser/old-shell layout branches. Before release, manually check Windows 10/11 normal/maximized/restored windows, 100/125/150/200% display scaling, mixed-DPI monitor moves, title-bar double-click/right-click, native caption buttons and Windows 11 Snap. Also check menus near the top edge, panel resizing, tall dialogs, keyboard focus, high contrast, and Linux GNOME/KDE under Wayland/X11. On macOS, scroll artwork under the top band and verify window movement, search/filter/settings input, traffic-light clearance and sidebar interactions; simulated input does not prove native window movement.

For a focused drag regression, use `npm run test:native-chrome -- --drag-only`. It covers sidebar empty-space dragging, navigation/account input, menus and modal backdrops over the sidebar, artwork/fallback native hit tests at 100% and 150% renderer zoom on Windows, search focus, platform layout gates and the fullscreen CSS contract without running the separate viewport/real-fullscreen scenarios. The default command still runs those scenarios; passing the focused option is not evidence that native fullscreen or the full suite passed.

For artwork keyboard navigation, use `npm run test:native-chrome -- --viewer-only` after building the SPA. This opens focused, isolated test windows to send native key events through the real viewer, first over loopback HTTP without a desktop bridge and then through the host's native shell/preload and core protocol. Synthetic artwork covers multiple images, slow/failed image loads, bookmark popup controls, zoom, boundary focus, close/reopen and a delayed detail response shrinking the page list. Browser mode uses Electron's Chromium renderer; it does not establish Firefox/Safari or native macOS coverage when run on Windows. The fixture never reads real account data.

In dev the shell looks for the core at `../bin/pixivbiu` (override with `PIXIVBIU_CORE_BIN`). The shell owns OS placement and passes it to the (portable) core via env, so data lands in OS-appropriate dirs, not the repo:

| Data | Location | Env |
|------|----------|-----|
| settings / auth state / download index / scheduled tasks | `userData/usr/` | `PIXIVBIU_DATA_DIR` |
| image cache (purgeable) | OS cache dir (`~/Library/Caches/PixivBiu`, …) | `PIXIVBIU_CACHE_DIR` |
| logs (rotating) | OS logs dir (`app.getPath('logs')/pixivbiu.log`) | `PIXIVBIU_LOG_FILE` |
| downloads | `~/Downloads/PixivBiu` (first-run seed) | `download.output_dir` |

The download default is seeded only when the settings file is absent and stays editable in Settings (`core-process.ts::seedFirstRunDefaults`). If the Downloads directory cannot be resolved or seeding fails, the core uses its normal default. Business logs go to the configured rotating file. Managed mode suppresses the portable startup banner (which includes account/proxy details); the handshake goes to stdout, while early failures and panic output are captured from stderr into a bounded local diagnostic snapshot.

### Managed lifecycle protocol

The shell passes `-desktop-managed=1`; a compatible core emits `pixivbiu-desktop/1` as its first stdout line, followed by `pixivbiu-desktop/1 ready` only after binding its listener. Health polling starts after both messages, so a competing listener cannot satisfy startup readiness. This is an internal capability marker, not a secret or authentication mechanism. Both the runtime handshake and packaging's embedded-marker check must pass. Old cores are refused rather than silently reverting to unsupervised Windows re-exec. No additional HTTP endpoints or renderer bridge methods are introduced. Portable CLI/Docker executions omit this argument and keep their existing lifecycle.

All core launches use `windowsHide: true`, direct executable invocation (`shell: false`, `detached: false`) and pipes for all standard streams. The main process continually drains stdout/stderr; `core-startup.log` keeps at most the last 64 KiB for the current shell run, coalesced into atomic snapshots at most once per 250 ms during normal output. A failed log write retains the memory tail and does not block pipe consumption. The core's existing rotating `pixivbiu.log` remains the business-log destination. Diagnostics are local, may contain private error details, and must be redacted before sharing.

Stdin is a private parent-lifetime pipe. `stop\n`, EOF or a read error requests normal shutdown: SSE closes, HTTP drains and workers persist/clean up state. The shell waits up to 10 seconds, then uses hidden `System32/taskkill.exe /PID <pid> /T /F` on Windows (with error/exit handling and a direct-kill fallback), or SIGKILL elsewhere, with bounded termination waits. When closing the window quits (keep-running off, or Linux), the main window stays until cleanup completes. A failed termination keeps the app open and allows another close attempt. Quit cancels pending readiness, forbids new launches and waits for the current child; a failed attempt is cleaned up before retry. Parent death closes the pipe so the core also shuts down when no Electron quit handler can run. Forced OS termination cannot guarantee graceful state persistence; durable download recovery remains the fallback, not partial-byte resume.

For settings restart, the managed core drains and completes worker cleanup, then exits with code 75 instead of creating its own successor. The shell clears the old port and starts a new managed child, keeping the SPA mounted so REST/SSE reconnect through the same `pixivbiu://core` origin. Only a healthy managed child exiting with this code requests restart; ordinary crashes require an explicit retry. Code 76 identifies a startup port conflict. Stopping the application takes precedence over a simultaneous restart.

The same shutdown barrier runs before explicit updater installation: electron-updater can launch the Windows installer before Electron's `before-quit`. If installer startup fails while the shell is still alive, the shell resumes the core. Normal quit and system shutdown never install an update; a pending explicit update is cancelled when ordinary quit takes ownership of the barrier. Failure-page actions are intercepted in the main process only from the exact current failure document and only for fixed retry/log destinations; they do not grant data documents access to privileged IPC.

## Desktop updates

Updates have two explicit actions: **Download update**, then **Restart & update**. Both `autoDownload` and `autoInstallOnAppQuit` are false. Downloading and the downloaded state leave the core running, and progress does not block browsing: it fills the update button itself (a `progressbar`), in About and in the release-notes footer alike. Only preparing/installing shows the global waiting layer. About and release notes share the same operation state. The version shown is `app.getVersion()`, which equals the embedded core's: both come from the same release tag. Browser builds retain the core update API.

On packaged Windows, the shell sets NsisUpdater's public `installDirectory` to the directory containing the currently running executable. Real consecutive NSIS upgrades exposed a second-upgrade fallback to the default Programs directory while the custom directory retained the previous version. Passing the actual executable directory keeps successive upgrades in the user's existing location, including paths with spaces; first-install scope, directory selection and Windows elevation behavior remain owned by NSIS.

| Installed format | Apply behavior |
| --- | --- |
| Windows NSIS | `quitAndInstall(true, true)`: silent install and reopen; necessary UAC still belongs to Windows. First installation retains the directory chooser and existing install scope. |
| macOS | Native update installation and reopen, using the updater's cached ZIP. |
| Linux AppImage | Replace and reopen through electron-updater, after checking that the current AppImage and its directory are writable. |
| Linux deb/rpm | Notify and show release notes, a corresponding package download and upgrade instructions. Apply with the system package installer/manager, then reopen. Main refuses in-app download/install; the project does not supply an apt/yum repository. |

The main process owns snapshots with an increasing sequence, current Desktop version, format/capability, target version, progress, last successful check, safe error category and readiness. `updates.read()`, `check()`, `download()` and `restartAndInstall()` retain trusted-window/main-frame checks. The frontend subscribes before reading and rejects stale sequences, including delayed reads after a reload. Legacy `downloadAndInstall()` combines both operations for older embedded UIs; a newer UI feature-detects the three new methods to support older shells. Checks, downloads and installations each coalesce duplicate requests; late events/notes cannot regress another operation's state.

Before restarting, the frontend re-reads the queued/running artwork count from REST. A non-empty queue or unavailable/invalid response requires application-dialog confirmation: interrupted tasks are requeued, and the current file may download again because byte-range resume is not supported. Cache verification and library cache preparation happen before stopping the core. The shared shutdown barrier waits for process cleanup before starting the installer. Download, verification or barrier errors release the UI; an installer error emitted while the process remains alive restores the core. An OS installer may outlive the shell, so later failures are diagnosed on the next launch and offer the official package for repair; no automatic rollback is promised.

`userData/update-state.json` is a versioned, atomically replaced main-private cache index and installation receipt. Download completion records the event's actual cached path, version, format and SHA-512, including macOS where `downloadUpdate()` can return an empty array. Startup must obtain a fresh eligible offer from the configured feed and hash the entire file before restoring downloaded readiness. Missing/tampered cache, a changed or withdrawn offer and offline startup never enable installation or automatically redownload. A later explicit download may fetch again. Persisted paths are never executed; installation always uses electron-updater's public API after rehydrating its cache. A receipt is successful only if the next launch runs the exact target Desktop version.

Detailed errors stay in `app.getPath("logs")/desktop-update.log`, a 64 KiB bounded local snapshot with credentials and URL queries removed; renderer errors are localized categories. Raw diagnostics never cross the bridge. Existing core/preference/login paths are preserved across updates.

After an installer handoff fails while the shell is alive, `installRecoveryRequired` prevents another installation attempt in that process: the public library APIs cannot reliably reset Windows' quit flag or native macOS callbacks. Core resumes, the waiting layer closes, and the official installer remains available. Reopen PixivBiu for a fresh updater session before retrying. Download and verification failures can retry without reopening. If Core cannot be stopped, main keeps ownership of the existing child and shows its retry/log failure page; it never spawns a second Core beside an unconfirmed live process.

Run `npm run check` for state, cache, failure, quit-race, unauthorized IPC and compatibility tests. After `bun run build` in `frontend`, run `npm run test:native-updates` for the production SPA/preload in isolated Electron windows with synthetic APIs and no installer/account data. It covers background browsing, navigation/reload recovery, task/unknown-status confirmation, retry, package-manager capability, four locales and keyboard consent. It does not prove native installation: rehearse two successive releases on Windows 10/11 (user/machine scope, custom directory, UAC acceptance/cancellation), both macOS architectures and writable/read-only AppImage locations. Verify reopen, requeued tasks and preserved configuration/login. From a client predating this fix, the first upgrade may show the installer wizard once; the new flow starts when the fixed shell runs.

### Isolated Windows installer E2E

From the repository root, with the locked Desktop dependencies and a built frontend available, run:

```powershell
npm.cmd run build --prefix desktop
New-Item -ItemType Directory -Force desktop/out/update-e2e | Out-Null
go build -o desktop/out/update-e2e/pixivbiu.exe ./cmd/server
node scripts/desktop-install-e2e.cjs
```

This native Windows test packages three unsigned NSIS fixtures (`0.0.1` → `0.0.2` → `0.0.3`) using the current production `UpdateController`, `UpdateStore`, `CoreSupervisor` and Windows installation-directory helper, a real locally built Go Core, and the locked Electron/electron-updater dependencies. Each run owns its app ID/GUID, product/executable/package names, installation directory, userData, LOCALAPPDATA/cache, NSIS installer store, loopback update feed and synthetic session; it creates no shortcuts, installs explicitly for the current user, and invokes its own uninstaller on completion. Cleanup verifies fixture ownership before stopping processes/uninstalling and validates the cached NSIS installer's bytes before removal. Installer and command waits have deadlines. First-time packaging may download electron-builder's NSIS tools. It does not change the production update feed, Core pin or package versions.

Assertions cover actual feed download and SHA512 cache verification, a healthy unchanged Core PID during downloads, ordinary exit without installation, reopening and revalidating a cached offer, both real silent installer handoffs and automatic relaunches in the same custom directory containing spaces, actual Windows executable FileVersion/ProductVersion and executable/ASAR SHA256 changes, successful installation receipts, persisted settings read back through REST, synthetic authenticated session recovery, and shutdown without old shell/Core processes. Evidence is saved under `desktop/out/update-e2e/<run>/` in `result.json`, `events.jsonl`, `feed-requests.jsonl`, `compiled-identities.jsonl`, `registry.jsonl`, `second-upgrade-paths.json` and `cleanup.json`, alongside the installers. The three-version test passed on Windows 11 Pro 10.0.26300 x64 after the installation-directory fix; it previously reproduced the custom-directory fallback.

The installer fixture has its own main entry and command transport; it does not exercise the production main window, SPA, preload or trusted IPC. Combine it with `test:native-updates` and `test:native-core` for those complementary checks. It disables NSIS elevation, so it does not cover machine installations, UAC consent/cancellation, signing/SmartScreen, actual Pixiv OAuth, download-job recovery, macOS or Linux installation. Native results from one Windows host do not establish Windows 10 behavior.

### Isolated macOS installer E2E

With Node, Bun, Go, OpenSSL and Xcode Command Line Tools available, install the locked dependencies (`npm ci` in `desktop`, `bun install --frozen-lockfile` in `frontend`), then run from the repository root:

```sh
npm run test:install:mac --prefix desktop
```

The command builds the SPA, shell and host Core, packages three versions with an isolated identity and disposable self-signed certificate, then tests native signature-rejection recovery and `0.0.1` → `0.0.2` → `0.0.3` updates through a loopback feed. It checks background Core health, ordinary quit without installation, cached readiness after reopening, Core shutdown before installation, relaunch in the original directory containing spaces, changed application bytes, successful receipts and preserved settings/synthetic login. It uses the host Node architecture (`arm64` or `x64`); run each architecture on its matching host. No release credentials, publishing or system trust changes are needed.

Success, failure and SIGINT/SIGTERM trigger bounded cleanup of owned processes, bundles, updater caches and the temporary signing identity. Reports remain in `desktop/out/update-e2e-mac/<run>/reports/`; `cleanup.json` reports incomplete cleanup. Forced termination or power loss can prevent cleanup. The manual **Desktop macOS E2E** Actions workflow runs the complementary native UI/Core suites and installer test, retaining only reports for 14 days. This fixture uses its own main entry; it does not establish a single production-window-to-installer E2E or Developer ID/Gatekeeper/notarization acceptance.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Core fails to start | Expected binary path, executable permission, core log and settings validity |
| UI preferences disappear after launch | Check UI-preference hydration/IPC and `ui-preferences.json`; keep the stable core scheme |
| Requests hang after navigation | Verify protocol body cancellation, especially SSE cleanup |
| OAuth or updates reject IPC | Sender must be the trusted main frame; don't bypass the policy |
| No desktop update in development | Automatic update checks run only in packaged builds |
| Downloads use an unexpected folder | Saved settings and inherited environment overrides; first-run seed does not overwrite existing settings |

Before sharing logs, remove account/proxy details. Do not attach auth state files.

## Package

Desktop builds require **macOS 13 or later**, Windows 10 or later, or a current x64 Linux distribution. Electron’s cookie-encryption fuse remains enabled in packaged apps; application and OAuth sessions are in memory and do not use disk Cookie encryption. See Sessions and UI preferences above.

Desktop ships in every release (`v*` tag) at that release's version. The Release workflow's desktop jobs do not rebuild the core: they bundle the exact archives its core job built, so the bundled binary is byte-for-byte what CLI users download. The package audit refuses a core without lifecycle protocol v1 (`pixivbiu-desktop/1`). Full flow and secrets are in the [release guide](../docs/RELEASE.md).

Published installers are explicitly platform-tagged and versioned:

```text
PixivBiu-Desktop-<version>-darwin-arm64.dmg
PixivBiu-Desktop-<version>-darwin-x64.dmg
PixivBiu-Desktop-<version>-windows-x64-setup.exe
PixivBiu-Desktop-<version>-linux-x86_64.AppImage
PixivBiu-Desktop-<version>-linux-amd64.deb
PixivBiu-Desktop-<version>-linux-x86_64.rpm
```

`darwin` deliberately matches the core archives' machine-facing OS identifier; the release page's download table presents it to users as **macOS**, beside the core archives and the Docker image. Auto-update `.zip` / `.blockmap` / `latest*.yml` files appear only in the GitHub asset list. There are no mutable, version-less installer aliases; users go to the standard [`/releases/latest`](https://github.com/txperl/PixivBiu/releases/latest) page.

Packaging is **per-arch** (`resources/<arch>/pixivbiu`): macOS ships separate arm64 + x64 builds (not a universal binary — see Signing below); Windows/Linux are x64. For fast local iteration, `make desktop-dist` builds the working-tree core and packages **the host arch only** (it stages that one core and passes `--<host-arch>` to electron-builder, which otherwise builds both macOS arches):

```bash
make desktop-dist                       # stage host-arch core -> electron-builder --<host-arch>
```

The locally built core uses `dev-<commit>` regardless of tags; pass `VERSION=v3.1.0` to `make desktop-dist` only when intentionally rehearsing that core version. This does not change the shell's placeholder version from `package.json`.

Alternatively, reproduce CI's staging path from GoReleaser archives (requires GoReleaser v2). On macOS `stage-core.sh` stages **both** arch slices, so a plain `npm run dist` packages both x64 and arm64:

```bash
goreleaser release --snapshot --clean --skip=sign
bash scripts/stage-core.sh dist desktop/resources   # -> resources/x64/ (+ resources/arm64/ on macOS)
cd desktop && npm ci && npm run dist
```

### Dependency overrides

`package.json` `overrides` force patched versions of build-only transitive dependencies that electron-builder still pins to vulnerable ranges: `tar` 8 (app-builder-lib and node-gyp declare `^7`) and `minimatch` 11 for the 9.x/10.x copies. app-builder-lib's `tar` calls (`create` with a file, `extract` from a file) work under the v8 API; node-gyp's streaming `extract` does not, which is acceptable only while the shell has no native modules to rebuild. Older `minimatch` 3/5 copies used by `glob` 7 are outside the advisories and stay untouched. `glob` 7 under `@electron/asar` and `rimraf` is not overridden: newer `glob` is promise-only and would break asar's callback use. Drop each override once electron-builder ships patched ranges, and re-run a macOS package plus a Linux `tar.gz` package after changing them.

### Package footprint and verification

The app ships Electron resources for English, Simplified Chinese, Traditional Chinese and Japanese via `electronLanguages`, including matching regional/gender variants. Other system languages use available fallback text for Electron/Chromium UI, usually English; OS-native dialogs may still use the system language. This does not remove website translations, fonts, input methods, ICU data or the ability to display other languages. The SPA keeps its four existing translations. Validate unsupported-system-language startup and Pixiv OAuth/captcha language negotiation with native packages.

Shell builds clear previous `dist` output first. ASAR contains compiled shell JavaScript, package metadata and automatically collected production dependencies, with source maps/TypeScript excluded and dependency license notices retained. The matching core is bundled once through `extraResources`. Keep Chromium binaries, GPU fallbacks, ICU and runtime licenses.

Compression is scoped to the installer in [electron-builder.yml](electron-builder.yml). macOS uses UDBZ for DMGs and keeps the normal ZIP for updates. Linux AppImage uses XZ. Changing AppImage compression can require downloading most of the new file on the first update, so check cold launch and an upgrade from the previous format on Linux. Windows keeps the default differential NSIS packaging.

Packaging hooks check locales, application/preload entries, declared production dependency entries, runtime licenses and the core's platform/architecture and managed-protocol marker before signing. They also compare the bundled core with the staged bytes at that point; signing can legitimately change the executable afterwards. After artifacts finish, the hooks recheck the final app and write `<output>/size-reports/<platform>-<arch>.json` plus `summary.md`, including Desktop/Electron versions, the staged core hash and artifact sizes. `--dir` builds report an empty artifact list. Reports stay in Actions artifacts and the job summary, not the release/update feed; an audit failure blocks publication of the draft.

The ASAR audit uses POSIX paths internally for payload rules and dependency resolution, converting to host-native separators when reading archived manifests. Release configuration checks accept both LF and CRLF checkouts so the same contracts run on Linux and Windows.

Size reports use bytes and MiB (1 MiB = 1,048,576 bytes). Expanded size sums regular file lengths without following framework symlinks; it is not filesystem allocation or a sum of every installer format. Compare builds with identical Electron/core/lockfiles, architecture, target formats and signing settings. Structural checks prevent leaked payload and missing files; there is no arbitrary total-size cap. `npm run check` also runs build-cleanup and package-audit regression tests. On packaging changes, verify native startup in all four languages and an unsupported system language, OAuth/captcha, image loading, downloads/SSE, quit, and an older installation's update path. Validate macOS signatures/notarization separately; cross-packaging cannot prove native behavior.

### Signing / notarization (macOS)

`mac.notarize: true` + `hardenedRuntime: true` require these env vars at pack time:

- `CSC_LINK` / `CSC_KEY_PASSWORD` — Developer ID Application cert (.p12)
- `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` — notarization

macOS ships a **per-arch split** (arm64 + x64), avoiding a universal download containing both core and Electron CPU slices. Actual sizes depend on the runtime and core release; use the package size reports rather than fixed estimates. Both arches build in one `electron-builder` run and share one `latest-mac.yml`; the updater picks the slice matching `process.arch`. The embedded Go executable is included in app signing. Verify the packaged app with its actual path:

```sh
codesign --verify --deep --strict --verbose=2 "/path/to/PixivBiu.app"
spctl --assess --type execute --verbose=2 "/path/to/PixivBiu.app"
```

### Signing (Windows)

Windows uses the configured **Azure Trusted Signing** integration for cloud code signing, without a local hardware token. A signature identifies the publisher; it is not a guarantee that SmartScreen will never show a warning. See [Microsoft's reputation guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation). It's kept out of `electron-builder.yml` so an unprovisioned build still succeeds unsigned; CI injects `-c.win.azureSignOptions.*` from the `WIN_AZURE_*` repo vars (auth via `AZURE_TENANT_ID`/`_CLIENT_ID`/`_CLIENT_SECRET` secrets) only when `WIN_AZURE_ENDPOINT` is set. See [../docs/RELEASE.md](../docs/RELEASE.md#desktop-signing). Linux ships unsigned.

### Icons

The icon is designed in Figma, which is the source of truth; the current design is on the file's `Icon` page. One mark is used everywhere: a bold serif "P" with a yellow star, separated from the bowl by a knockout gap. The app icon sets it in white on a diagonal gradient of the brand's Pink 500 → 600 → 700 (`#FF7BAB` → `#F2558F` → `#D63A78`); the menu bar sets it in black. Colors are bound to the file's `Brand` variables. Each part is defined once and placed by instance:

- `PixivBiu Icon / Glyph` is the mark's shape. `PixivBiu Icon / Mark` gives it the app icon's colors and shading, and `PixivBiu Icon / Tile` is the gradient rounded square behind it.
- `PixivBiu Icon` places the Mark on the Tile at 73% of its width, centered. `PixivBiu Icon / Small`, for small sizes, enlarges the Mark to 84%; scaling the instance scales its shading with it.
- `PixivBiu Icon / macOS` and `PixivBiu Icon / macOS Small` place those on the macOS app icon grid: an 824×824 continuous-corner squircle inset 100 px on a 1024×1024 canvas, with the standard drop shadow and a rim light. The system does not add a backing plate, so the artwork must keep that shape and inset.
- `PixivBiu Icon / Menu Bar` is the macOS menu bar glyph: the Glyph in solid black on a transparent canvas.
- The `Icon exports` frame contains one frame per file in `build/icon-src/`, named after it (`icns-512`, `ico-32`, `icon-512`, `web-logo-120`), each set to export as PNG at 1x.

`build/icon-src/` holds those exports unmodified. To change the icon, edit the components in Figma, export the frames in `Icon exports` over the files in `build/icon-src/`, and run `node scripts/build-icons.mjs` from the repository root. The script only packages the exports; it does not redraw or resize them, and `scripts/release.test.mjs` fails when its outputs are stale:

- `build/icon.icns` is the macOS bundle icon, built with `iconutil` from the `icns-*` exports (16 to 1024 px), so the script must run on macOS to refresh it. Representations of 32 px and below use the small variant so the letter stays readable in Finder lists and menus.
- `build/icon.ico` is the Windows executable, NSIS installer, shortcut, and runtime icon, built from the `ico-*` exports. It is a rounded square that nearly fills the canvas. It contains 16, 20, 24, 30, 32, 36, 40, 48, 64, 72, and 96 px frames as 32-bit BMP, covering 100–200% display scaling, plus a 256 px PNG frame. Padding is a whole number of pixels in every frame so edges stay sharp. Frames of 48 px and below use the small variant so the letter stays legible in the taskbar and Explorer.
- `build/icon.png` is `icon-512.png`, used for Linux packages and the Linux runtime window.
- `build/trayTemplate.png` and `trayTemplate@2x.png` are `tray-template-18.png` and `tray-template-36.png`. The `Template` suffix makes macOS tint them for light and dark menu bars; Electron loads the `@2x` file beside the base file.
- The web app takes two exports without padding: `frontend/public/favicon.png` is `web-favicon-64.png` (the small variant, since browser tabs show it at 16–32 px), and `frontend/src/assets/logo.png` is `web-logo-120.png` (the full artwork, shown at 48 px in the About card of the settings page and at 56 px on the login welcome). `BrandLockup` in `frontend/src/components/brand.tsx` renders it beside the wordmark, and `BrandIcon` alone.

The startup page draws the icon itself: `src/startup-logo.ts` is the `PixivBiu Icon` component exported as SVG (Tile, then the Mark's P and Star with their gradients and shadows as SVG filters), path coordinates rounded to 0.1 of the 1024 grid. The star's outline is defined once and drawn twice, the second time filled with a white band that SMIL slides across (CSS hides it under reduced motion and forced colors). The export draws the tile's smoothed corners as a plain `rx`, which does not show at 64px. Its filters are tidied by hand, and a re-export (when the icon changes) needs the same: drop the transparent `BackgroundImageFix` flood the shadows are blended onto, and cut inner shadows from `SourceAlpha` instead of the export's hardened alpha (`0 0 0 127 0`), which rings edges with white pixels in a browser.

The runtime PNG/ICO files are copied into app resources so `BrowserWindow` can select the platform-appropriate icon explicitly. The core no longer ships a Windows `.exe` icon, so the desktop app owns all icon assets.
