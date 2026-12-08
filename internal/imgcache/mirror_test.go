package imgcache

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/txperl/PixivBiu/internal/pximg"
)

const canonicalImg = "https://i.pximg.net/img-master/img/2024/01/01/00/00/00/1_p0_master1200.jpg"

// countingServer serves body with contentType (or status when non-zero) and
// counts requests and the last path seen.
type countingServer struct {
	*httptest.Server
	hits     atomic.Int32
	lastPath atomic.Value
}

func newServer(t *testing.T, h func(w http.ResponseWriter, r *http.Request)) *countingServer {
	t.Helper()
	cs := &countingServer{}
	cs.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cs.hits.Add(1)
		cs.lastPath.Store(r.URL.Path)
		h(w, r)
	}))
	t.Cleanup(cs.Close)
	return cs
}

func imageHandler(body string) func(http.ResponseWriter, *http.Request) {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte(body))
	}
}

// originTransport routes requests for the canonical i.pximg.net host to the
// given test server, leaving every other request (the mirror) untouched.
type originTransport struct {
	origin *url.URL
	base   http.RoundTripper
}

func (o originTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Hostname() == pximg.Host {
		r = r.Clone(r.Context())
		r.URL.Scheme = o.origin.Scheme
		r.URL.Host = o.origin.Host
	}
	return o.base.RoundTrip(r)
}

// newMirrorProxy builds a Proxy whose mirror is mirror.URL (+prefix) and
// whose canonical-host traffic lands on origin.
func newMirrorProxy(t *testing.T, mirror, origin *countingServer, prefix string, timeout time.Duration) (*Proxy, string) {
	t.Helper()
	up, err := pximg.ParseUpstream(mirror.URL + prefix)
	if err != nil {
		t.Fatalf("ParseUpstream: %v", err)
	}
	dir := t.TempDir()
	p, err := NewProxy(dir, 0, testReferer, "", timeout, up)
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	ou, _ := url.Parse(origin.URL)
	p.client.Transport = originTransport{origin: ou, base: p.client.Transport}
	return p, dir
}

func serve(p *Proxy) (*httptest.ResponseRecorder, error) {
	rec := httptest.NewRecorder()
	err := p.Serve(rec, httptest.NewRequest(http.MethodGet, "/", nil), canonicalImg)
	return rec, err
}

func TestMirrorServesAndKeepsCanonicalCacheKey(t *testing.T) {
	mirror := newServer(t, imageHandler("MIRROR"))
	origin := newServer(t, imageHandler("ORIGIN"))
	p, dir := newMirrorProxy(t, mirror, origin, "/pximg", time.Second)

	rec, err := serve(p)
	if err != nil {
		t.Fatalf("Serve: %v", err)
	}
	if got := rec.Body.String(); got != "MIRROR" {
		t.Fatalf("body = %q, want MIRROR", got)
	}
	if origin.hits.Load() != 0 {
		t.Errorf("origin hit %d times, want 0", origin.hits.Load())
	}
	wantPath := "/pximg/img-master/img/2024/01/01/00/00/00/1_p0_master1200.jpg"
	if got := mirror.lastPath.Load(); got != wantPath {
		t.Errorf("mirror path = %v, want %s", got, wantPath)
	}
	if _, err := os.Stat(filepath.Join(dir, cacheName(canonicalImg))); err != nil {
		t.Errorf("cache file not keyed by canonical URL: %v", err)
	}
}

func TestMirrorFallsBackToOrigin(t *testing.T) {
	cases := map[string]func(http.ResponseWriter, *http.Request){
		"5xx": func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusBadGateway) },
		"404": func(w http.ResponseWriter, _ *http.Request) { http.NotFound(w, nil) },
		"html with 200": func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html>blocked</html>"))
		},
	}
	for name, h := range cases {
		t.Run(name, func(t *testing.T) {
			mirror := newServer(t, h)
			origin := newServer(t, imageHandler("ORIGIN"))
			p, _ := newMirrorProxy(t, mirror, origin, "", time.Second)

			rec, err := serve(p)
			if err != nil {
				t.Fatalf("Serve: %v", err)
			}
			if got := rec.Body.String(); got != "ORIGIN" {
				t.Fatalf("body = %q, want ORIGIN", got)
			}
			if mirror.hits.Load() != 1 || origin.hits.Load() != 1 {
				t.Errorf("hits mirror=%d origin=%d, want 1/1", mirror.hits.Load(), origin.hits.Load())
			}
		})
	}
}

func TestMirrorRefusedRedirectFallsBack(t *testing.T) {
	elsewhere := newServer(t, imageHandler("ELSEWHERE"))
	mirror := newServer(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, elsewhere.URL+"/x.jpg", http.StatusFound)
	})
	origin := newServer(t, imageHandler("ORIGIN"))
	p, _ := newMirrorProxy(t, mirror, origin, "", time.Second)

	rec, err := serve(p)
	if err != nil {
		t.Fatalf("Serve: %v", err)
	}
	if rec.Body.String() != "ORIGIN" || elsewhere.hits.Load() != 0 {
		t.Fatalf("body=%q elsewhere hits=%d; want ORIGIN and 0", rec.Body.String(), elsewhere.hits.Load())
	}
}

func TestMirrorSameHostRedirectFollowed(t *testing.T) {
	var mirror *countingServer
	mirror = newServer(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/final.jpg" {
			http.Redirect(w, r, mirror.URL+"/final.jpg", http.StatusFound)
			return
		}
		imageHandler("MIRROR")(w, r)
	})
	origin := newServer(t, imageHandler("ORIGIN"))
	p, _ := newMirrorProxy(t, mirror, origin, "", time.Second)

	rec, err := serve(p)
	if err != nil {
		t.Fatalf("Serve: %v", err)
	}
	if rec.Body.String() != "MIRROR" || origin.hits.Load() != 0 {
		t.Fatalf("body=%q origin hits=%d; want MIRROR and 0", rec.Body.String(), origin.hits.Load())
	}
}

func TestMirrorNoFallbackOnRateLimitOrTimeout(t *testing.T) {
	t.Run("429", func(t *testing.T) {
		mirror := newServer(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTooManyRequests) })
		origin := newServer(t, imageHandler("ORIGIN"))
		p, _ := newMirrorProxy(t, mirror, origin, "", time.Second)

		_, err := serve(p)
		var ue *UpstreamError
		if !errors.As(err, &ue) || ue.Status != http.StatusTooManyRequests {
			t.Fatalf("err = %v, want 429 UpstreamError", err)
		}
		if origin.hits.Load() != 0 {
			t.Errorf("origin hit on 429")
		}
	})
	t.Run("timeout", func(t *testing.T) {
		release := make(chan struct{})
		mirror := newServer(t, func(w http.ResponseWriter, r *http.Request) {
			select {
			case <-release:
			case <-r.Context().Done():
			}
		})
		defer close(release)
		origin := newServer(t, imageHandler("ORIGIN"))
		p, _ := newMirrorProxy(t, mirror, origin, "", 100*time.Millisecond)

		if _, err := serve(p); err == nil {
			t.Fatal("expected timeout error")
		}
		if origin.hits.Load() != 0 {
			t.Errorf("origin hit after mirror timeout")
		}
	})
}

func TestOfficialRejectsNonImage(t *testing.T) {
	upstream := newServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte("<html></html>"))
	})
	dir := t.TempDir()
	p, err := NewProxy(dir, 0, "", "", time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	err = p.Serve(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil), upstream.URL+"/x.jpg")
	var ue *UpstreamError
	if !errors.As(err, &ue) {
		t.Fatalf("err = %v, want *UpstreamError", err)
	}
	if files, _ := os.ReadDir(dir); len(files) != 0 {
		t.Errorf("non-image response was cached (%d files)", len(files))
	}
}

func TestReloadSwitchesMirror(t *testing.T) {
	mirror := newServer(t, imageHandler("MIRROR"))
	origin := newServer(t, imageHandler("ORIGIN"))
	p, _ := newMirrorProxy(t, mirror, origin, "", time.Second)

	if err := p.Reload(0, "", time.Second, pximg.Upstream{}); err != nil {
		t.Fatalf("Reload: %v", err)
	}
	rec, err := serve(p)
	if err != nil {
		t.Fatalf("Serve: %v", err)
	}
	if rec.Body.String() != "ORIGIN" || mirror.hits.Load() != 0 {
		t.Fatalf("after clearing mirror: body=%q mirror hits=%d", rec.Body.String(), mirror.hits.Load())
	}
}

// TestMirrorFailureAfterFirstByteDoesNotFallBack: once a mirror's bytes have
// been streamed to the client the response is committed to them, so a mirror
// that dies mid-body aborts the stream instead of splicing in the official
// CDN's bytes, and nothing is cached.
func TestMirrorFailureAfterFirstByteDoesNotFallBack(t *testing.T) {
	mirror := newServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("Content-Length", "100")
		_, _ = w.Write([]byte("MIRROR-PART"))
		w.(http.Flusher).Flush()
		panic(http.ErrAbortHandler)
	})
	origin := newServer(t, imageHandler("ORIGIN"))
	p, dir := newMirrorProxy(t, mirror, origin, "", 5*time.Second)

	rec, err := serve(p)
	if !errors.Is(err, ErrStreamAborted) {
		t.Fatalf("Serve = %v, want ErrStreamAborted", err)
	}
	if got := rec.Body.String(); got != "MIRROR-PART" {
		t.Errorf("body = %q, want only the mirror's bytes", got)
	}
	if n := origin.hits.Load(); n != 0 {
		t.Errorf("origin hits = %d, want 0 after bytes were streamed", n)
	}
	if files, _ := os.ReadDir(dir); len(files) != 0 {
		t.Errorf("cached %d files, want 0", len(files))
	}
}
