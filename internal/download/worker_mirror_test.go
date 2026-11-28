package download

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/txperl/PixivBiu/internal/pximg"
)

const canonicalOriginal = "https://i.pximg.net/img-original/img/2024/01/01/00/00/00/1_p0.png"

// routeOrigin sends requests for the canonical host to origin; everything
// else (the mirror) goes out unchanged.
type routeOrigin struct{ origin *url.URL }

func (r routeOrigin) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.URL.Hostname() == pximg.Host {
		req = req.Clone(req.Context())
		req.URL.Scheme = r.origin.Scheme
		req.URL.Host = r.origin.Host
	}
	return http.DefaultTransport.RoundTrip(req)
}

type hitServer struct {
	*httptest.Server
	hits atomic.Int32
	path atomic.Value
}

func newHitServer(t *testing.T, h http.HandlerFunc) *hitServer {
	t.Helper()
	s := &hitServer{}
	s.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.hits.Add(1)
		s.path.Store(r.URL.Path)
		h(w, r)
	}))
	t.Cleanup(s.Close)
	return s
}

func pngBody(body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte(body))
	}
}

func mirrorClient(t *testing.T, origin *hitServer) *http.Client {
	t.Helper()
	ou, _ := url.Parse(origin.URL)
	c, err := buildHTTPClient(0, "")
	if err != nil {
		t.Fatal(err)
	}
	c.Transport = routeOrigin{origin: ou}
	return c
}

func mustUpstream(t *testing.T, raw string) pximg.Upstream {
	t.Helper()
	up, err := pximg.ParseUpstream(raw)
	if err != nil {
		t.Fatal(err)
	}
	return up
}

func TestHttpDownload_UsesMirror(t *testing.T) {
	mirror := newHitServer(t, pngBody("MIRROR"))
	origin := newHitServer(t, pngBody("ORIGIN"))
	dest := filepath.Join(t.TempDir(), "out.png")

	_, _, err := httpDownload(context.Background(), mirrorClient(t, origin), mustUpstream(t, mirror.URL+"/p"),
		canonicalOriginal, "", dest, "tsk_m", nil, nil)
	if err != nil {
		t.Fatalf("httpDownload: %v", err)
	}
	if got, _ := os.ReadFile(dest); string(got) != "MIRROR" {
		t.Fatalf("file = %q, want MIRROR", got)
	}
	if p := mirror.path.Load(); p != "/p/img-original/img/2024/01/01/00/00/00/1_p0.png" {
		t.Errorf("mirror path = %v", p)
	}
	if origin.hits.Load() != 0 {
		t.Errorf("origin hits = %d, want 0", origin.hits.Load())
	}
}

func TestHttpDownload_MirrorFallsBack(t *testing.T) {
	cases := map[string]http.HandlerFunc{
		"503": func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusServiceUnavailable) },
		"html": func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte("<html>nope</html>"))
		},
	}
	for name, h := range cases {
		t.Run(name, func(t *testing.T) {
			mirror := newHitServer(t, h)
			origin := newHitServer(t, pngBody("ORIGIN"))
			dest := filepath.Join(t.TempDir(), "out.png")

			_, _, err := httpDownload(context.Background(), mirrorClient(t, origin), mustUpstream(t, mirror.URL),
				canonicalOriginal, "", dest, "tsk_f", nil, nil)
			if err != nil {
				t.Fatalf("httpDownload: %v", err)
			}
			if got, _ := os.ReadFile(dest); string(got) != "ORIGIN" {
				t.Fatalf("file = %q, want ORIGIN", got)
			}
		})
	}
}

func TestHttpDownload_MirrorRateLimitNoFallback(t *testing.T) {
	mirror := newHitServer(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTooManyRequests) })
	origin := newHitServer(t, pngBody("ORIGIN"))

	_, _, err := httpDownload(context.Background(), mirrorClient(t, origin), mustUpstream(t, mirror.URL),
		canonicalOriginal, "", filepath.Join(t.TempDir(), "x"), "tsk_r", nil, nil)
	var he *httpError
	if !errors.As(err, &he) || he.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("err = %v, want 429 httpError", err)
	}
	if he.URL != canonicalOriginal {
		t.Errorf("error URL = %q, want canonical", he.URL)
	}
	if !isRetryable(err) {
		t.Error("429 should stay retryable")
	}
	if origin.hits.Load() != 0 {
		t.Errorf("origin hit on 429")
	}
}

func TestHttpDownload_MirrorErrorPageNeverWritten(t *testing.T) {
	mirror := newHitServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"error":"x"}`))
	})
	origin := newHitServer(t, func(w http.ResponseWriter, _ *http.Request) { http.NotFound(w, nil) })
	dest := filepath.Join(t.TempDir(), "x")
	_, _, err := httpDownload(context.Background(), mirrorClient(t, origin), mustUpstream(t, mirror.URL),
		canonicalOriginal, "", dest, "tsk_e", nil, nil)
	var he *httpError
	if !errors.As(err, &he) || he.StatusCode != http.StatusNotFound {
		t.Fatalf("err = %v, want origin 404", err)
	}
	if _, statErr := os.Stat(dest); !os.IsNotExist(statErr) {
		t.Errorf("error page written to disk")
	}
}

func TestBuildHTTPClient_RefusesCrossHostRedirect(t *testing.T) {
	other := newHitServer(t, pngBody("OTHER"))
	first := newHitServer(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, other.URL+"/x.png", http.StatusFound)
	})
	c, err := buildHTTPClient(0, "")
	if err != nil {
		t.Fatal(err)
	}
	_, _, err = httpDownload(context.Background(), c, pximg.Upstream{}, first.URL+"/x.png", "", filepath.Join(t.TempDir(), "x"), "tsk_x", nil, nil)
	if err == nil || other.hits.Load() != 0 {
		t.Fatalf("err=%v other hits=%d; want refused redirect", err, other.hits.Load())
	}
}
