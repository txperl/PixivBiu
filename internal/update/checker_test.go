package update

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"aead.dev/minisign"

	"github.com/txperl/PixivBiu/internal/config"
)

func TestIsDevVersion(t *testing.T) {
	cases := map[string]bool{
		"0.1.0-dev":             true,  // the built-in default
		"":                      true,  // unset
		"v2.6.4b":               true,  // legacy, not valid semver
		"0.0.0-snapshot-abc123": true,  // goreleaser --snapshot
		"3.0.0-5-gdeadbee":      true,  // git describe between tags
		"3.0.0-dirty":           true,  // dirty worktree
		"3.0.0":                 false, // clean release
		"v3.0.0":                false, // clean release with v
		"3.1.0-beta.1":          false, // prerelease channel
		"3.1.0-rc.2":            false, // prerelease channel
		"v3.1.0-alpha":          false, // prerelease channel
	}
	for v, want := range cases {
		if got := isDevVersion(v); got != want {
			t.Errorf("isDevVersion(%q) = %v, want %v", v, got, want)
		}
	}
}

func TestDefaultChannel(t *testing.T) {
	cases := map[string]string{
		"3.1.0-alpha":    "alpha", // alpha build → alpha channel
		"v3.1.0-alpha.1": "alpha",
		"3.1.0-beta.1":   "beta", // beta build → beta channel
		"3.1.0-rc.2":     "beta", // rc folds into beta (no rc-only channel)
		"3.0.0":          "stable",
		"v3.0.0":         "stable",
		"0.1.0-dev":      "stable", // dev build stays on stable
		"":               "stable", // unset
		"v2.6.4b":        "stable", // legacy, not valid semver
	}
	for v, want := range cases {
		if got := DefaultChannel(v); got != want {
			t.Errorf("DefaultChannel(%q) = %q, want %q", v, got, want)
		}
	}
}

func TestAssetName(t *testing.T) {
	// The version's leading "v" must be stripped to match GoReleaser's .Version.
	got := assetName("v3.0.0")
	if got == "" || got[:9] != "PixivBiu_" {
		t.Fatalf("assetName = %q, want PixivBiu_… prefix", got)
	}
}

// testOwner/testRepo are the repository coordinates every test Service uses;
// serveGitHub validates the request path against them.
const (
	testOwner = "txperl"
	testRepo  = "PixivBiu"
)

// serveGitHub serves releases as the GitHub list-releases API response and the
// given asset bodies (path → bytes), pointing githubAPI at the test server for
// the test's lifetime. Host-relative asset BrowserDownloadURLs ("/dl/…") in the
// fixtures are rewritten to absolute test-server URLs, since the real API hands
// out absolute URLs.
func serveGitHub(t *testing.T, releases []ghRelease, assets map[string][]byte) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("User-Agent") == "" {
			t.Errorf("request missing User-Agent header")
		}
		if r.URL.Path == "/repos/"+testOwner+"/"+testRepo+"/releases" {
			_ = json.NewEncoder(w).Encode(releases)
			return
		}
		if body, ok := assets[r.URL.Path]; ok {
			_, _ = w.Write(body)
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(srv.Close)
	for i := range releases {
		for j := range releases[i].Assets {
			if u := releases[i].Assets[j].BrowserDownloadURL; strings.HasPrefix(u, "/") {
				releases[i].Assets[j].BrowserDownloadURL = srv.URL + u
			}
		}
	}
	old := githubAPI
	githubAPI = srv.URL
	t.Cleanup(func() { githubAPI = old })
}

// newTestService wires a Service to a fake GitHub API serving releases. keys are
// the trusted minisign public keys: none → the unsigned fork/dev trust mode
// (HTTPS + checksum only), any → a signature-enforcing official build.
func newTestService(t *testing.T, current, channel string, releases []ghRelease, keys ...string) *Service {
	t.Helper()
	serveGitHub(t, releases, nil)
	return NewService(current, testOwner, testRepo, keys, config.UpdateConfig{
		Enabled: true,
		Channel: channel,
	}, "")
}

// withAssets attaches what installable() requires of a release on an unsigned
// build — the archive for the running platform plus checksums.txt — and any
// extra asset names (e.g. checksumsSigAssetName for signed-build fixtures). The
// archive name is built from assetName so the fixture stays correct on whatever
// OS/arch the test runs on. URLs are host-relative; serveGitHub makes them
// absolute. Check only gates on presence, so Check-only tests need no bodies.
func withAssets(r ghRelease, extra ...string) ghRelease {
	names := append([]string{assetName(r.TagName), checksumsAssetName}, extra...)
	for _, n := range names {
		r.Assets = append(r.Assets, ghAsset{
			Name:               n,
			BrowserDownloadURL: "/dl/" + normalizeVersion(r.TagName) + "/" + n,
		})
	}
	return r
}

func TestCheckUpdateAvailable(t *testing.T) {
	s := newTestService(t, "3.0.0", "stable", []ghRelease{
		{TagName: "v3.0.0", HTMLURL: "https://example/v3.0.0"},
		withAssets(ghRelease{TagName: "v3.1.0", HTMLURL: "https://example/v3.1.0"}),
		{TagName: "v2.6.4b"}, // legacy non-semver, must be ignored
	})
	st, err := s.Check(context.Background())
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if st.LatestVersion != "v3.1.0" {
		t.Errorf("LatestVersion = %q, want v3.1.0", st.LatestVersion)
	}
	if !st.UpdateAvailable {
		t.Error("UpdateAvailable = false, want true")
	}
	if st.IsDev {
		t.Error("IsDev = true, want false for a clean release build")
	}
}

// TestCheckChannelFloors exercises the cumulative channel model: a channel
// accepts its own maturity floor and everything more stable. The fixture holds
// a stable, a beta, and an alpha; each channel should resolve to the newest tag
// it's allowed to see.
func TestCheckChannelFloors(t *testing.T) {
	// Filtering keys off the tag suffix (via releaseRank), not a prerelease bool.
	releases := []ghRelease{
		withAssets(ghRelease{TagName: "v3.0.0", HTMLURL: "https://example/v3.0.0"}),
		withAssets(ghRelease{TagName: "v3.2.0-beta.1", HTMLURL: "https://example/beta"}),
		withAssets(ghRelease{TagName: "v3.3.0-alpha.1", HTMLURL: "https://example/alpha"}),
	}

	cases := []struct {
		channel    string
		wantLatest string
		wantAvail  bool
	}{
		// Stable: betas/alphas invisible, so v3.0.0 is latest and we're current.
		{"stable", "v3.0.0", false},
		// Beta: accepts beta+stable but not alpha → the beta is newest.
		{"beta", "v3.2.0-beta.1", true},
		// Alpha: accepts everything → the alpha is newest.
		{"alpha", "v3.3.0-alpha.1", true},
		// Unknown channel falls back to the stable floor.
		{"nonsense", "v3.0.0", false},
	}
	for _, c := range cases {
		t.Run(c.channel, func(t *testing.T) {
			s := newTestService(t, "3.0.0", c.channel, releases)
			st, err := s.Check(context.Background())
			if err != nil {
				t.Fatalf("Check: %v", err)
			}
			if st.LatestVersion != c.wantLatest {
				t.Errorf("LatestVersion = %q, want %q", st.LatestVersion, c.wantLatest)
			}
			if st.UpdateAvailable != c.wantAvail {
				t.Errorf("UpdateAvailable = %v, want %v", st.UpdateAvailable, c.wantAvail)
			}
		})
	}
}

func TestCheckDevBuildNeverOffersUpdate(t *testing.T) {
	s := newTestService(t, "0.1.0-dev", "stable", []ghRelease{
		withAssets(ghRelease{TagName: "v9.9.9", HTMLURL: "https://example/v9.9.9"}),
	})
	st, err := s.Check(context.Background())
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if !st.IsDev {
		t.Error("IsDev = false, want true for a dev build")
	}
	if st.UpdateAvailable {
		t.Error("UpdateAvailable = true, want false for a dev build")
	}
	// The latest version is still surfaced for display.
	if st.LatestVersion != "v9.9.9" {
		t.Errorf("LatestVersion = %q, want v9.9.9", st.LatestVersion)
	}
}

// Draft releases are visible only to an authenticated owner, but the guard must
// hold regardless: an unfinished release is never offered nor counted as latest.
func TestCheckIgnoresDraftReleases(t *testing.T) {
	s := newTestService(t, "3.0.0", "stable", []ghRelease{
		withAssets(ghRelease{TagName: "v3.2.0", Draft: true, HTMLURL: "https://example/draft"}),
		withAssets(ghRelease{TagName: "v3.1.0", HTMLURL: "https://example/v3.1.0"}),
	})
	st, err := s.Check(context.Background())
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	if st.LatestVersion != "v3.1.0" {
		t.Errorf("LatestVersion = %q, want v3.1.0 (draft must be ignored)", st.LatestVersion)
	}
}

// A newer release is only advertised as available when it actually ships
// everything Apply needs on this platform — the archive plus the checksums.txt
// that verifies it; otherwise Apply would refuse. The latest version is still
// surfaced for display, but without an offer or an asset name.
func TestCheckOnlyOffersApplicableReleases(t *testing.T) {
	const v = "v3.1.0"
	archive := ghAsset{Name: assetName(v), BrowserDownloadURL: "https://example/a"}
	sums := ghAsset{Name: checksumsAssetName, BrowserDownloadURL: "https://example/c"}

	cases := map[string]struct {
		assets        []ghAsset
		wantAvailable bool
	}{
		"archive and checksums":     {[]ghAsset{archive, sums}, true},
		"archive without checksums": {[]ghAsset{archive}, false},
		"no assets":                 {nil, false},
		// One release carries the desktop installers and update metadata too.
		"alongside desktop assets": {[]ghAsset{
			{Name: "PixivBiu-Desktop-3.1.0-darwin-arm64.dmg", BrowserDownloadURL: "https://example/d"},
			{Name: "latest-mac.yml", BrowserDownloadURL: "https://example/m"},
			archive, sums,
		}, true},
		"only desktop assets": {[]ghAsset{
			{Name: "PixivBiu-Desktop-3.1.0-windows-x64-setup.exe", BrowserDownloadURL: "https://example/w"},
			{Name: "latest.yml", BrowserDownloadURL: "https://example/l"},
			sums,
		}, false},
		"archive for another OS": {[]ghAsset{{
			Name: "PixivBiu_3.1.0_someos_somearch.tar.gz", BrowserDownloadURL: "https://example/x",
		}, sums}, false},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			s := newTestService(t, "3.0.0", "stable", []ghRelease{
				{TagName: "v3.0.0"},
				{TagName: v, HTMLURL: "https://example/v3.1.0", Assets: c.assets},
			})
			st, err := s.Check(context.Background())
			if err != nil {
				t.Fatalf("Check: %v", err)
			}
			if st.LatestVersion != v {
				t.Errorf("LatestVersion = %q, want %q (always surfaced)", st.LatestVersion, v)
			}
			if st.UpdateAvailable != c.wantAvailable {
				t.Errorf("UpdateAvailable = %v, want %v", st.UpdateAvailable, c.wantAvailable)
			}
			// AssetName tracks availability: set only when the offer is real.
			if (st.AssetName != "") != c.wantAvailable {
				t.Errorf("AssetName = %q, want non-empty=%v", st.AssetName, c.wantAvailable)
			}
		})
	}
}

// A signature-enforcing build (trusted keys stamped) additionally gates the
// offer on the checksums signature asset: without checksums.txt.minisig, Apply
// would refuse the release, so Check must not advertise it. An unsigned build
// offers the same release fine (covered by TestCheckUpdateAvailable).
func TestCheckSignedBuildRequiresSignatureAsset(t *testing.T) {
	pub, _, err := minisign.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	cases := map[string]struct {
		release       ghRelease
		wantAvailable bool
	}{
		"unsigned release": {withAssets(ghRelease{TagName: "v3.1.0"}), false},
		"signed release":   {withAssets(ghRelease{TagName: "v3.1.0"}, checksumsSigAssetName), true},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			s := newTestService(t, "3.0.0", "stable", []ghRelease{c.release}, pub.String())
			st, err := s.Check(context.Background())
			if err != nil {
				t.Fatalf("Check: %v", err)
			}
			if st.UpdateAvailable != c.wantAvailable {
				t.Errorf("UpdateAvailable = %v, want %v", st.UpdateAvailable, c.wantAvailable)
			}
		})
	}
}

// An update that skips intermediate versions should surface every skipped
// version's changelog, newest-first — not just the newest hop — with each body
// normalized (commit SHA, "(@author)", the conventional prefix, and the
// per-release "## Changelog" heading stripped).
func TestCheckCollectsNotesAcrossVersions(t *testing.T) {
	s := newTestService(t, "3.0.0", "stable", []ghRelease{
		{TagName: "v3.0.0", Body: "installed"},
		{TagName: "v3.1.0", Body: "## Changelog\n### Features\n* 12d8eaacc0b65e76dede78bc67252c8f3be31827: feat: thing one (@txperl)"},
		{TagName: "v3.2.0", Body: "## Changelog\n### Bug fixes\n* a6f4c52a5b4900fef85a47c7eaf523c758d0c4c3: fix: thing two (@txperl)"},
		{TagName: "v3.2.1"}, // published without a body
		withAssets(ghRelease{TagName: "v3.3.0", HTMLURL: "https://example/v3.3.0", Body: "## Changelog\n### Features\n* fbb56ddb997b8608aae3cd048f3ecae5b6543025: feat: thing three (@txperl)"}),
	})
	st, err := s.Check(context.Background())
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	want := []ReleaseNote{
		{Version: "v3.3.0", Notes: map[string]string{"en": "### Features\n* Thing three"}},
		{Version: "v3.2.0", Notes: map[string]string{"en": "### Bug fixes\n* Thing two"}},
		{Version: "v3.1.0", Notes: map[string]string{"en": "### Features\n* Thing one"}},
	}
	if !reflect.DeepEqual(st.ReleaseNotes, want) {
		t.Errorf("ReleaseNotes =\n%q\nwant\n%q", st.ReleaseNotes, want)
	}
}

// Translations travel in the release body beside the English changelog. Each
// version carries the locales it was published with, and an unterminated or
// empty one is dropped without affecting the rest.
func TestCheckReadsTranslatedNotes(t *testing.T) {
	fence := func(locale, text string) string {
		return "<!-- pixivbiu:changelog:" + locale + ":start -->\n\n" + text + "\n\n<!-- pixivbiu:changelog:" + locale + ":end -->\n"
	}
	english := func(text string) string { return changelogStart + "\n\n" + text + "\n\n" + changelogEnd + "\n\n" }
	s := newTestService(t, "3.0.0", "stable", []ghRelease{
		withAssets(ghRelease{TagName: "v3.2.0", Body: english("- Two") +
			"<details>\n<summary>简体中文</summary>\n\n" + fence("zh-CN", "- 二") + "\n</details>\n\n" + fence("ja", "- に") +
			fence("fr", "") + "<!-- pixivbiu:changelog:zh-TW:start -->\n\n- 未完\n\n## Download"}),
		{TagName: "v3.1.0", Body: english("- One") + "## Download"},
	})
	st, err := s.Check(context.Background())
	if err != nil {
		t.Fatalf("Check: %v", err)
	}
	want := []ReleaseNote{
		{Version: "v3.2.0", Notes: map[string]string{"en": "- Two", "zh-CN": "- 二", "ja": "- に"}},
		{Version: "v3.1.0", Notes: map[string]string{"en": "- One"}},
	}
	if !reflect.DeepEqual(st.ReleaseNotes, want) {
		t.Errorf("ReleaseNotes =\n%q\nwant\n%q", st.ReleaseNotes, want)
	}
}

// A dev build has no usable lower bound, so it gets the newest release only.
func TestCollectNotesDevBuild(t *testing.T) {
	got := collectNotes([]ghRelease{{TagName: "v3.1.0", Body: "one"}, {TagName: "v3.2.0", Body: "two"}}, channelFloor["stable"], "dev")
	want := []ReleaseNote{{Version: "v3.2.0", Notes: map[string]string{"en": "two"}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("collectNotes = %q, want %q", got, want)
	}
}

// Bodies from the shared notes generator yield only their fenced changelog; a
// legacy GoReleaser body is normalized into the same item wording, so a range
// spanning the switch reads consistently.
func TestDisplayNotes(t *testing.T) {
	cases := []struct{ name, body, want string }{
		{
			name: "fenced",
			body: "Intro\n\n" + changelogStart + "\n\nHighlights.\n\n### New\n\n- Add a\n\n" + changelogEnd + "\n\n## Downloads",
			want: "Highlights.\n\n### New\n\n- Add a",
		},
		{
			name: "legacy",
			body: "## Changelog\n### Features\n* 12d8eaacc0b65e76dede78bc67252c8f3be31827: feat(viewer): add fullscreen preview (@txperl)\n" +
				"* 0a1b2c3: feat!: drop old flag (@txperl)\n### Bug fixes\n* a6f4c52: fix: repair search (@txperl)\n\n",
			want: "### Features\n* Add fullscreen preview\n* **Breaking:** Drop old flag\n### Bug fixes\n* Repair search",
		},
		{
			name: "unterminated marker falls back to legacy cleanup",
			body: changelogStart + "\n* feat: thing",
			want: changelogStart + "\n* Thing",
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := displayNotes(c.body); got != c.want {
				t.Errorf("displayNotes =\n%q\nwant\n%q", got, c.want)
			}
		})
	}
}

func TestApplyRefusesDevBuild(t *testing.T) {
	s := NewService("0.1.0-dev", testOwner, testRepo, nil, config.UpdateConfig{}, "")
	err := s.Apply(context.Background())
	var ue *Error
	if !errors.As(err, &ue) || ue.Kind != KindRefused {
		t.Fatalf("Apply on a dev build = %v, want a KindRefused *Error", err)
	}
}

// A non-2xx from the GitHub API must classify as upstream so the API returns
// 502, not a 400 with raw text. (A rate-limit 403 takes the same path.)
func TestCheckClassifiesGitHubFailureAsUpstream(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	t.Cleanup(srv.Close)
	old := githubAPI
	githubAPI = srv.URL
	t.Cleanup(func() { githubAPI = old })

	s := NewService("3.0.0", testOwner, testRepo, nil, config.UpdateConfig{Enabled: true, Channel: "stable"}, "")
	_, err := s.Check(context.Background())
	var ue *Error
	if !errors.As(err, &ue) || ue.Kind != KindUpstream {
		t.Fatalf("Check against a failing API = %v, want a KindUpstream *Error", err)
	}
}

func TestFetchBytesEnforcesBodyLimit(t *testing.T) {
	const limit = int64(5)
	tests := []struct {
		name    string
		body    string
		wantErr bool
	}{
		{name: "under limit", body: "1234"},
		{name: "exactly at limit", body: "12345"},
		{name: "over limit", body: "123456", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				_, _ = w.Write([]byte(tt.body))
			}))
			t.Cleanup(srv.Close)

			s := NewService("3.0.0", testOwner, testRepo, nil, config.UpdateConfig{}, "")
			got, err := s.fetchBytes(context.Background(), srv.URL, limit)
			if tt.wantErr {
				var ue *Error
				if !errors.As(err, &ue) || ue.Kind != KindUpstream {
					t.Fatalf("fetchBytes over the limit = (%q, %v), want a KindUpstream *Error", got, err)
				}
				if got != nil {
					t.Errorf("fetchBytes over the limit returned %q, want no truncated body", got)
				}
				return
			}
			if err != nil {
				t.Fatalf("fetchBytes = %v", err)
			}
			if string(got) != tt.body {
				t.Errorf("fetchBytes = %q, want %q", got, tt.body)
			}
		})
	}
}

// "no applicable release" is a refusal (precondition), not a transport failure.
func TestCheckNoApplicableReleaseIsRefused(t *testing.T) {
	s := newTestService(t, "3.0.0", "stable", []ghRelease{{TagName: "v2.6.4b"}}) // legacy non-semver only
	_, err := s.Check(context.Background())
	var ue *Error
	if !errors.As(err, &ue) || ue.Kind != KindRefused {
		t.Fatalf("Check with no semver release = %v, want a KindRefused *Error", err)
	}
}
