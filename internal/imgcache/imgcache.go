// Package imgcache fetches Pixiv CDN images (i.pximg.net) with the Pixiv
// Referer, caches them on disk, and streams them back. It exists so the
// frontend can load images same-origin with a persistent local cache. The
// outgoing fetch may go through a user-configured mirror (image.upstream,
// see package pximg); the cache is always keyed by the canonical URL.
package imgcache

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/txperl/PixivBiu/internal/httpclient"
	"github.com/txperl/PixivBiu/internal/pximg"
)

// AllowedHost is the only host a caller may ask the proxy for. Pinning it
// turns the endpoint from an open proxy into a narrow Pixiv-image relay
// (SSRF guard): a caller can't make the server fetch arbitrary URLs. The
// configured mirror only changes where that canonical URL is fetched from.
const AllowedHost = pximg.Host

// userAgent matches the download worker so upstream sees one client.
const userAgent = "PixivBiu/3.x"

// maxImageBytes caps a single fetched image so a malicious or broken
// upstream can't OOM the process by streaming forever. Real Pixiv images
// are well under this. A var (not const) so tests can lower it.
var maxImageBytes int64 = 64 << 20 // 64 MiB

// ErrInvalidURL is returned for a url that fails the host allowlist; the api
// package maps it to a 400 bad_request.
var ErrInvalidURL = errors.New("imgcache: invalid image url")

// UpstreamError is returned when the upstream image fetch fails. Status is the
// upstream HTTP status, or 0 when no response arrived (transport failure).
// The api package maps it to a kind=upstream 502 envelope — the same
// discriminator pixiv upstream failures use. The wrapped cause is for logs
// only and never reaches the client.
type UpstreamError struct {
	Status int
	err    error
}

func (e *UpstreamError) Error() string {
	if e.Status != 0 {
		return fmt.Sprintf("imgcache: upstream status %d", e.Status)
	}
	return fmt.Sprintf("imgcache: upstream fetch failed: %v", e.err)
}

func (e *UpstreamError) Unwrap() error { return e.err }

// Proxy fetches and caches Pixiv images. The HTTP client and mirror are
// swapped under a lock on Reload so a live change to pixiv.proxy /
// download.http_timeout / image.upstream takes effect without disturbing
// in-flight requests (they keep the old values). Safe for concurrent use.
type Proxy struct {
	cache   *cache
	referer string

	mu       sync.RWMutex
	client   *http.Client
	proxyURL string         // last-applied, so Reload can skip an unchanged rebuild
	timeout  time.Duration  // last-applied
	upstream pximg.Upstream // image.upstream; zero = official CDN

	// fallbackLogged limits the mirror-fallback warning to once per
	// configured mirror, so a dead mirror doesn't log on every image.
	fallbackLogged atomic.Bool

	// fills holds the in-flight upstream fetch per cache key (see fill.go), so
	// concurrent misses for one image share a single fetch and a single write.
	fillsMu sync.Mutex
	fills   map[string]*fill
}

// Start launches the background cache manager, which reconciles the on-disk
// cache against the size cap until ctx is cancelled. Call once after NewProxy
// (wired in cmd/server/main.go alongside the other services' Start).
func (p *Proxy) Start(ctx context.Context) {
	go p.cache.run(ctx)
}

// NewProxy builds the disk cache (creating dir) and the initial HTTP
// client. maxBytes ≤ 0 disables eviction (unbounded cache). upstream is the
// parsed image.upstream mirror (zero value = official CDN).
func NewProxy(dir string, maxBytes int64, referer, proxyURL string, timeout time.Duration, upstream pximg.Upstream) (*Proxy, error) {
	c, err := newCache(dir, maxBytes)
	if err != nil {
		return nil, err
	}
	client, err := buildClient(proxyURL, timeout)
	if err != nil {
		return nil, err
	}
	return &Proxy{
		cache:    c,
		referer:  referer,
		client:   client,
		proxyURL: proxyURL,
		timeout:  timeout,
		upstream: upstream,
		fills:    make(map[string]*fill),
	}, nil
}

// Reload updates the cache size ceiling and mirror and, only when
// proxy/timeout actually changed, rebuilds the HTTP client. Skipping the
// rebuild on an unrelated config save keeps the warm idle-connection pool
// alive (matching the download/pixiv/update reload pattern, which all diff
// before rebuilding). Called from the config OnReload hook.
func (p *Proxy) Reload(maxBytes int64, proxyURL string, timeout time.Duration, upstream pximg.Upstream) error {
	p.cache.setMax(maxBytes)

	p.mu.Lock()
	if upstream != p.upstream {
		p.upstream = upstream
		p.fallbackLogged.Store(false)
	}
	p.mu.Unlock()

	p.mu.RLock()
	unchanged := proxyURL == p.proxyURL && timeout == p.timeout
	p.mu.RUnlock()
	if unchanged {
		return nil
	}
	client, err := buildClient(proxyURL, timeout)
	if err != nil {
		return err
	}
	p.mu.Lock()
	p.client = client
	p.proxyURL = proxyURL
	p.timeout = timeout
	p.mu.Unlock()
	return nil
}

// current returns the client and mirror as one consistent snapshot.
func (p *Proxy) current() (*http.Client, pximg.Upstream) {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.client, p.upstream
}

// FetchTimeout reports the upstream fetch timeout so the HTTP handler can widen
// its response write deadline to cover a slow cache-miss fetch.
func (p *Proxy) FetchTimeout() time.Duration {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.timeout <= 0 {
		return 60 * time.Second
	}
	return p.timeout
}

// Serve resolves rawURL from the cache or fetches it upstream, writing the
// image bytes to w. The caller must have already validated the URL host. On a
// miss the bytes are streamed to the client as they arrive from upstream and
// stored once complete (best-effort). An error other than ErrStreamAborted is
// returned only before any body is written, so the caller can still emit an
// error envelope.
func (p *Proxy) Serve(w http.ResponseWriter, r *http.Request, rawURL string) error {
	name := cacheName(rawURL)
	cachePath := filepath.Join(p.cache.dir, name)

	// Cache hit: ServeContent gives us Range + If-Modified-Since for free,
	// and infers Content-Type from the filename extension.
	if f, err := os.Open(cachePath); err == nil {
		defer f.Close()
		if st, err := f.Stat(); err == nil && !st.IsDir() {
			setImmutable(w)
			http.ServeContent(w, r, name, st.ModTime(), f)
			p.cache.touch(cachePath, st.ModTime())
			return nil
		}
		// stat failed / unexpected dir — fall through and refetch.
	}

	// Miss: join (or start) the single in-flight fetch for this key.
	f := p.join(name, rawURL, cachePath)
	defer p.leave(name, f)
	return p.serveFill(w, r, name, f)
}

// imageType classifies an upstream Content-Type. It returns the type to pass
// through ("" to let ServeContent derive one) and whether the response is
// acceptable: image/* passes through; a missing or application/octet-stream
// type is accepted untyped; anything else (including a malformed header) is
// rejected.
func imageType(ct string) (string, bool) {
	if ct == "" {
		return "", true
	}
	mt, _, err := mime.ParseMediaType(ct)
	switch {
	case err != nil:
		return "", false
	case strings.HasPrefix(mt, "image/"):
		return ct, true
	case mt == "application/octet-stream":
		return "", true
	default:
		return "", false
	}
}

// cacheName is the on-disk filename for rawURL: sha256(url) plus the URL's
// extension, so ServeContent can infer Content-Type on later cache hits.
func cacheName(rawURL string) string {
	sum := sha256.Sum256([]byte(rawURL))
	name := hex.EncodeToString(sum[:])
	if u, err := url.Parse(rawURL); err == nil {
		// A pixiv path yields ".jpg"/".png"/".gif"/".webp"; bound the
		// length so a crafted url can't smuggle a long/odd suffix.
		if e := path.Ext(u.Path); len(e) >= 2 && len(e) <= 6 {
			name += e
		}
	}
	return name
}

func setImmutable(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
}

// buildClient mirrors download/worker.go::buildHTTPClient (kept local so
// this package doesn't depend on download's unexported helpers).
func buildClient(proxyURL string, timeout time.Duration) (*http.Client, error) {
	var proxy *url.URL
	if proxyURL != "" {
		u, err := url.Parse(proxyURL)
		if err != nil {
			return nil, fmt.Errorf("invalid proxy URL: %w", err)
		}
		proxy = u
	}
	tr := httpclient.NewTransport(proxy, httpclient.NoEnvProxy, 4)
	if timeout <= 0 {
		timeout = 60 * time.Second
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: tr,
		// Keep the SSRF guard effective across redirects: the handler validates
		// only the original url, so without this a 3xx could send the fetch to
		// any host. Hops may stay on the host being tried (official CDN or the
		// mirror) or move to the official CDN; see pximg.CheckRedirect.
		CheckRedirect: pximg.CheckRedirect,
	}, nil
}
