package update

import (
	"context"
	"log/slog"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/mod/semver"
)

// releaseRank ranks a release tag by maturity: stable > rc > beta > alpha.
// A higher rank is more stable. Unknown prerelease suffixes (-dev, -snapshot,
// a git-describe -N-gHASH, …) rank -1 so they are never offered as an update,
// consistent with isDevVersion treating them as dev builds.
func releaseRank(v string) int {
	switch pre := strings.ToLower(semver.Prerelease(v)); {
	case pre == "":
		return 3 // stable
	case strings.HasPrefix(pre, "-rc"):
		return 2
	case strings.HasPrefix(pre, "-beta"):
		return 1
	case strings.HasPrefix(pre, "-alpha"):
		return 0
	default:
		return -1
	}
}

// channelFloor maps an update channel to the minimum maturity rank it accepts.
// The model is cumulative: a riskier channel is a superset of the safer ones
// (beta also takes rc+stable; alpha takes everything). An unknown channel
// resolves to the stable floor (see resolveLatest).
var channelFloor = map[string]int{
	"stable": 3,
	"beta":   1,
	"alpha":  0,
}

// DefaultChannel returns the update channel a build should default to — the
// channel whose floor matches the build's own maturity, so a pre-release build
// keeps receiving its line's pre-releases out of the box while a stable/dev
// build stays on stable. It is the build-derived seed for app.update.channel;
// an explicit user override still wins. rc folds into beta (there is no rc-only
// channel, and beta's floor already accepts rc), mirroring channelFloor.
func DefaultChannel(version string) string {
	nv := normalizeVersion(version)
	if isDevVersion(nv) {
		return "stable"
	}
	switch releaseRank(nv) {
	case 0: // alpha
		return "alpha"
	case 1, 2: // beta, rc
		return "beta"
	default: // stable
		return "stable"
	}
}

// startupDelay holds the first automatic check briefly after boot so it doesn't
// compete with startup work (auth refresh, download resume).
const startupDelay = 10 * time.Second

// Start launches the background check loop in a goroutine. It performs an
// initial check shortly after boot, then re-checks every checkInterval (a fixed
// 3-hour cadence), skipping ticks while disabled (app.update.enabled), which it
// re-reads live each cycle so a config reload takes effect without a restart.
// The loop exits when ctx is cancelled.
func (s *Service) Start(ctx context.Context, logger *slog.Logger) {
	go s.loop(ctx, logger)
}

func (s *Service) loop(ctx context.Context, logger *slog.Logger) {
	timer := time.NewTimer(startupDelay)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			cfg := s.config()
			if cfg.Enabled {
				if _, err := s.Check(ctx); err != nil {
					logger.Warn("update check failed", slog.Any("error", err))
				} else if st := s.Status(); st.UpdateAvailable {
					logger.Info("update available",
						slog.String("current", st.CurrentVersion),
						slog.String("latest", st.LatestVersion))
				}
			}
			timer.Reset(checkInterval)
		}
	}
}

// releaseInfo is the resolved "newest applicable release" shared by Check and
// Apply. Assets are indexed by name for asset/checksums lookup.
type releaseInfo struct {
	tag         string
	version     string // normalized semver with leading "v"
	notes       []ReleaseNote
	htmlURL     string
	publishedAt time.Time
	assets      map[string]ghAsset
}

// installable reports whether the release carries everything Apply needs for
// the running OS/arch: the archive built for this platform, the checksums.txt
// used to verify it, and — on signature-enforcing builds — the detached
// minisign signature of that checksums file. Check gates UpdateAvailable on
// this so it never advertises an update Apply would immediately refuse.
func (ri *releaseInfo) installable(requireSig bool) bool {
	if _, ok := ri.assets[assetName(ri.version)]; !ok {
		return false
	}
	if _, ok := ri.assets[checksumsAssetName]; !ok {
		return false
	}
	if requireSig {
		if _, ok := ri.assets[checksumsSigAssetName]; !ok {
			return false
		}
	}
	return true
}

// Check fetches the newest applicable release, recomputes the cached Status,
// and returns it. Network/parse failures are recorded in Status.LastError (and
// returned) but never panic; the previously-known latest is preserved.
func (s *Service) Check(ctx context.Context) (Status, error) {
	ri, err := s.resolveLatest(ctx)

	s.mu.Lock()
	defer s.mu.Unlock()

	s.status.CurrentVersion = s.current
	s.status.IsDev = isDevVersion(s.current)
	s.status.LastChecked = time.Now()

	if err != nil {
		s.status.LastError = err.Error()
		return s.status, err
	}
	s.status.LastError = ""

	s.status.LatestVersion = ri.tag
	s.status.ReleaseURL = ri.htmlURL
	s.status.ReleaseNotes = ri.notes
	s.status.PublishedAt = ri.publishedAt

	// An update is offered only when it is strictly newer, a real release build
	// (not a dev/`go run`/local build, which is meaningless to swap), and
	// actually installable on this platform — the release must carry the archive
	// for this OS/arch plus the (signed, on official builds) checksums.txt that
	// verifies it. Otherwise Apply would refuse it, leaving the user a
	// badge/button that can never succeed. The latest version is still recorded
	// above for display regardless.
	applicable := ri.installable(s.requireSig)
	s.status.AssetName = ""
	if applicable {
		s.status.AssetName = assetName(ri.version)
	}
	s.status.UpdateAvailable = !s.status.IsDev && applicable &&
		semver.Compare(ri.version, normalizeVersion(s.current)) > 0
	return s.status, nil
}

// resolveLatest returns the newest release at or above the current channel's
// maturity floor. Channels are cumulative (stable < beta < alpha): beta also
// accepts rc+stable, alpha accepts everything, and stable accepts only final
// releases — so semver.Compare still picks the single newest applicable tag and
// every channel converges onto stable releases when they're newest. Releases
// whose tag isn't valid semver (e.g. legacy "v2.6.4b") are skipped, as are
// unknown prerelease suffixes (releaseRank -1). An unknown channel falls back to
// the stable floor.
func (s *Service) resolveLatest(ctx context.Context) (*releaseInfo, error) {
	releases, err := s.fetchReleases(ctx)
	if err != nil {
		return nil, err
	}

	floor, ok := channelFloor[s.config().Channel]
	if !ok {
		floor = channelFloor["stable"]
	}
	var best *ghRelease
	var bestVer string
	for i := range releases {
		r := &releases[i]
		v, ok := applicableVersion(r, floor)
		if !ok {
			continue
		}
		if best == nil || semver.Compare(v, bestVer) > 0 {
			best = r
			bestVer = v
		}
	}
	if best == nil {
		return nil, refusedf("no applicable release found")
	}

	assets := make(map[string]ghAsset, len(best.Assets))
	for _, a := range best.Assets {
		assets[a.Name] = a
	}
	return &releaseInfo{
		tag:         normalizeVersion(best.TagName),
		version:     bestVer,
		notes:       collectNotes(releases, floor, s.current),
		htmlURL:     best.HTMLURL,
		publishedAt: best.PublishedAt,
		assets:      assets,
	}, nil
}

// applicableVersion reports whether r is a release this channel can offer — not a
// draft, a valid semver tag, and at or above the channel's maturity floor — and
// returns its normalized version so callers reuse it without re-parsing. Shared by
// resolveLatest (which picks the single newest) and collectNotes (which collects
// the whole in-range set) so the predicate can't drift between them.
func applicableVersion(r *ghRelease, floor int) (string, bool) {
	if r.Draft {
		return "", false
	}
	v := normalizeVersion(r.TagName)
	if !semver.IsValid(v) || releaseRank(v) < floor {
		return "", false
	}
	return v, true
}

// Release bodies published since the shared notes generator fence their
// display-ready changelog with these markers: English in the plain pair, each
// translation in a pair naming its locale (see translatedNotes). Mirrored in
// scripts/release-notes.mjs (which writes them) and desktop/src/release-notes.ts.
const (
	changelogStart = "<!-- pixivbiu:changelog:start -->"
	changelogEnd   = "<!-- pixivbiu:changelog:end -->"
)

// translationStartRe matches the marker that opens a translated changelog, e.g.
// "<!-- pixivbiu:changelog:zh-CN:start -->".
var translationStartRe = regexp.MustCompile(`<!-- pixivbiu:changelog:([A-Za-z0-9-]+):start -->`)

// Patterns that turn a legacy GoReleaser release body (published before the
// markers) into the same display format. The app is the single authority for
// this normalization (see displayNotes); the frontend only renders.
var (
	// changelogHeadingRe matches GoReleaser's top-of-body "## Changelog" line.
	changelogHeadingRe = regexp.MustCompile(`(?im)^[ \t]*##[ \t]+Changelog[ \t]*$`)
	// bulletRe splits a list item into its "* " marker and the rest.
	bulletRe = regexp.MustCompile(`^(\s*[-*]\s+)(.*)$`)
	// commitShaRe matches a bullet's leading commit SHA, e.g. "12d8eaa…<hex>: ".
	commitShaRe = regexp.MustCompile(`(?i)^[0-9a-f]{7,40}:\s*`)
	// authorSuffixRe matches the trailing " (@handle)" GoReleaser appends.
	authorSuffixRe = regexp.MustCompile(`\s*\(@[\w-]+\)\s*$`)
	// conventionalRe matches a Conventional Commit "type(scope)!: " prefix.
	conventionalRe = regexp.MustCompile(`^\w+(?:\([^)]*\))?(!)?:\s*(.+)$`)
)

// displayNotes turns a release body into display-ready English markdown. A body
// with the changelog markers yields just the fenced section. A legacy GoReleaser
// body loses its leading "## Changelog" heading and, from each bullet, the
// commit SHA, the trailing "(@author)", and the "feat(scope): " prefix, so its
// items read like the generated notes ("Add fullscreen artwork preview"). The
// "View on GitHub" link still points at the raw body.
func displayNotes(body string) string {
	if start := strings.Index(body, changelogStart); start >= 0 {
		rest := body[start+len(changelogStart):]
		if end := strings.Index(rest, changelogEnd); end >= 0 {
			return strings.TrimSpace(rest[:end])
		}
	}
	body = strings.TrimLeft(body, "\n")
	if loc := changelogHeadingRe.FindStringIndex(body); loc != nil && loc[0] == 0 {
		body = body[loc[1]:]
	}
	lines := strings.Split(body, "\n")
	for i, line := range lines {
		m := bulletRe.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		rest := commitShaRe.ReplaceAllString(m[2], "")
		rest = authorSuffixRe.ReplaceAllString(rest, "")
		if c := conventionalRe.FindStringSubmatch(rest); c != nil {
			rest = capitalize(c[2])
			if c[1] != "" {
				rest = "**Breaking:** " + rest
			}
		}
		lines[i] = m[1] + rest
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

// translatedNotes returns a release body's translated changelogs by locale. The
// locales come from the markers, so a new one needs no change here.
func translatedNotes(body string) map[string]string {
	notes := map[string]string{}
	for _, m := range translationStartRe.FindAllStringSubmatchIndex(body, -1) {
		locale, rest := body[m[2]:m[3]], body[m[1]:]
		end := strings.Index(rest, "<!-- pixivbiu:changelog:"+locale+":end -->")
		if end < 0 {
			continue
		}
		if text := strings.TrimSpace(rest[:end]); text != "" {
			notes[locale] = text
		}
	}
	return notes
}

func capitalize(s string) string {
	r, size := utf8.DecodeRuneInString(s)
	if r == utf8.RuneError {
		return s
	}
	return string(unicode.ToUpper(r)) + s[size:]
}

// collectNotes gathers the changelogs of an update that may span several
// versions: every applicable release strictly newer than current, newest first,
// so a user who skipped intermediate versions sees all of their changelogs, not
// just the newest hop. Releases without any notes are left out.
//
// When current is not valid semver (a dev build, where updates are never offered
// anyway) the lower bound is meaningless, so only the newest applicable release
// is kept.
func collectNotes(releases []ghRelease, floor int, current string) []ReleaseNote {
	cur := normalizeVersion(current)

	var collected []ReleaseNote
	for i := range releases {
		r := &releases[i]
		v, ok := applicableVersion(r, floor)
		if !ok || (semver.IsValid(cur) && semver.Compare(v, cur) <= 0) {
			continue
		}
		en := displayNotes(r.Body)
		if en == "" {
			continue
		}
		notes := translatedNotes(r.Body)
		notes["en"] = en
		collected = append(collected, ReleaseNote{Version: v, Notes: notes})
	}
	sort.Slice(collected, func(i, j int) bool {
		return semver.Compare(collected[i].Version, collected[j].Version) > 0
	})
	if !semver.IsValid(cur) && len(collected) > 1 {
		collected = collected[:1]
	}
	return collected
}
