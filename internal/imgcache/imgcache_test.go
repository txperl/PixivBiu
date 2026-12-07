package imgcache

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/txperl/PixivBiu/internal/pximg"
)

// dirSize sums the bytes of every regular file in dir — the on-disk truth the
// sweeper reconciles against (the cache keeps no in-memory total).
func dirSize(t *testing.T, dir string) int64 {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir(%q): %v", dir, err)
	}
	var total int64
	for _, e := range entries {
		if info, err := e.Info(); err == nil {
			total += info.Size()
		}
	}
	return total
}

const testReferer = "https://app-api.pixiv.net/"

// TestServeMissThenHit covers the core path: a miss fetches upstream (with
// the Pixiv Referer), persists to disk, and streams back with the immutable
// header + upstream Content-Type; the next request is served from disk
// without touching upstream, still typed from the filename extension.
func TestServeMissThenHit(t *testing.T) {
	var hits int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		if got := r.Header.Get("Referer"); got != testReferer {
			t.Errorf("Referer = %q, want %q", got, testReferer)
		}
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte("PNGDATA"))
	}))
	defer upstream.Close()

	dir := t.TempDir()
	p, err := NewProxy(dir, 0, testReferer, "", time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	imgURL := upstream.URL + "/img/12345_p0.png"
	req := httptest.NewRequest(http.MethodGet, "/proxy/img?url="+imgURL, nil)

	// Miss.
	rec := httptest.NewRecorder()
	if err := p.Serve(rec, req, imgURL); err != nil {
		t.Fatalf("Serve (miss): %v", err)
	}
	if rec.Code != http.StatusOK {
		t.Fatalf("miss status = %d, want 200", rec.Code)
	}
	if got := rec.Body.String(); got != "PNGDATA" {
		t.Fatalf("miss body = %q, want PNGDATA", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
		t.Errorf("Cache-Control = %q", got)
	}
	if got := rec.Header().Get("Content-Type"); got != "image/png" {
		t.Errorf("Content-Type = %q, want image/png", got)
	}

	// Exactly one cached file on disk.
	files, _ := os.ReadDir(dir)
	if len(files) != 1 {
		t.Fatalf("cache files = %d, want 1", len(files))
	}

	// Hit: same bytes, no second upstream request.
	rec2 := httptest.NewRecorder()
	if err := p.Serve(rec2, req, imgURL); err != nil {
		t.Fatalf("Serve (hit): %v", err)
	}
	if got := rec2.Body.String(); got != "PNGDATA" {
		t.Fatalf("hit body = %q, want PNGDATA", got)
	}
	if got := rec2.Header().Get("Content-Type"); got != "image/png" {
		t.Errorf("hit Content-Type = %q, want image/png (inferred from .png)", got)
	}
	if n := atomic.LoadInt32(&hits); n != 1 {
		t.Errorf("upstream hits = %d, want 1 (second served from cache)", n)
	}
}

// TestServeUpstreamError surfaces a non-2xx upstream as *UpstreamError
// carrying the status, so the api layer can return a kind=upstream 502.
func TestServeUpstreamError(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer upstream.Close()

	p, err := NewProxy(t.TempDir(), 0, "", "", time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	imgURL := upstream.URL + "/x.jpg"
	rec := httptest.NewRecorder()
	err = p.Serve(rec, httptest.NewRequest(http.MethodGet, "/", nil), imgURL)
	var ue *UpstreamError
	if !errors.As(err, &ue) {
		t.Fatalf("err = %v, want *UpstreamError", err)
	}
	if ue.Status != http.StatusInternalServerError {
		t.Errorf("Status = %d, want 500", ue.Status)
	}
}

// TestServeRejectsOversized verifies an upstream body over maxImageBytes is
// rejected as an upstream error and not cached truncated.
func TestServeRejectsOversized(t *testing.T) {
	orig := maxImageBytes
	maxImageBytes = 8
	defer func() { maxImageBytes = orig }()

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("way more than eight bytes"))
	}))
	defer upstream.Close()

	dir := t.TempDir()
	p, err := NewProxy(dir, 0, "", "", time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	imgURL := upstream.URL + "/big.jpg"
	rec := httptest.NewRecorder()
	err = p.Serve(rec, httptest.NewRequest(http.MethodGet, "/", nil), imgURL)
	var ue *UpstreamError
	if !errors.As(err, &ue) {
		t.Fatalf("err = %v, want *UpstreamError for oversized body", err)
	}
	if files, _ := os.ReadDir(dir); len(files) != 0 {
		t.Errorf("cached %d files, want 0 (oversized must not be cached)", len(files))
	}
}

// TestSweepEvictsOverCap checks a sweep reconciles an over-cap directory back
// under the cap (down to the low-water mark).
func TestSweepEvictsOverCap(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(make([]byte, 100)) // 100-byte "images"
	}))
	defer upstream.Close()

	// Cap 250 → low-water 225. Five 100-byte writes (=500) get trimmed to ≤225.
	p, err := NewProxy(t.TempDir(), 250, "", "", time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	for i := range 5 {
		imgURL := fmt.Sprintf("%s/img%d.jpg", upstream.URL, i)
		rec := httptest.NewRecorder()
		if err := p.Serve(rec, httptest.NewRequest(http.MethodGet, "/", nil), imgURL); err != nil {
			t.Fatalf("Serve %d: %v", i, err)
		}
	}

	p.cache.sweep()

	if got := dirSize(t, p.cache.dir); got > 250 {
		t.Errorf("on-disk cache = %d after sweep, want ≤ cap 250", got)
	}
}

// TestServeRejectsCrossHostRedirect is the redirect-SSRF guard: a 3xx from the
// fetched host must not be followed to a different host, even though the
// handler only validated the original url.
func TestServeRejectsCrossHostRedirect(t *testing.T) {
	var hitSecond int32
	second := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		atomic.AddInt32(&hitSecond, 1)
		_, _ = w.Write([]byte("SECRET"))
	}))
	defer second.Close()
	first := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, second.URL+"/leak.jpg", http.StatusFound)
	}))
	defer first.Close()

	p, err := NewProxy(t.TempDir(), 0, "", "", time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	rec := httptest.NewRecorder()
	err = p.Serve(rec, httptest.NewRequest(http.MethodGet, "/", nil), first.URL+"/x.jpg")
	var ue *UpstreamError
	if !errors.As(err, &ue) {
		t.Fatalf("err = %v, want *UpstreamError (cross-host redirect blocked)", err)
	}
	if n := atomic.LoadInt32(&hitSecond); n != 0 {
		t.Errorf("followed redirect to a different host (%d hits) — SSRF guard bypassed", n)
	}
}

// TestSweepUnderConcurrentMisses verifies a sweep restores the cap after many
// concurrent distinct misses. The reconcile reads live disk truth, so nothing
// about the concurrency can corrupt it (the class of bugs the old in-memory
// counter kept hitting).
func TestSweepUnderConcurrentMisses(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(make([]byte, 100)) // 100-byte "images"
	}))
	defer upstream.Close()

	const cap = 500 // ~5 files; 50 distinct misses must not leave it over cap
	p, err := NewProxy(t.TempDir(), cap, "", "", 5*time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	var wg sync.WaitGroup
	for i := range 50 {
		wg.Go(func() {
			imgURL := fmt.Sprintf("%s/img%d.jpg", upstream.URL, i)
			rec := httptest.NewRecorder()
			_ = p.Serve(rec, httptest.NewRequest(http.MethodGet, "/", nil), imgURL)
		})
	}
	wg.Wait()

	p.cache.sweep()
	if got := dirSize(t, p.cache.dir); got > cap {
		t.Errorf("on-disk cache = %d after sweep, want ≤ cap %d", got, cap)
	}
}

// TestServeCoalescesConcurrentMisses verifies concurrent misses for the SAME
// url hit the upstream once and write one file (stampede control: they all
// join one in-flight fill).
func TestServeCoalescesConcurrentMisses(t *testing.T) {
	var hits int32
	release := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		atomic.AddInt32(&hits, 1)
		<-release // hold the in-flight fetch so the others coalesce onto it
		_, _ = w.Write(make([]byte, 100))
	}))
	defer upstream.Close()

	p, err := NewProxy(t.TempDir(), 0, "", "", 5*time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	imgURL := upstream.URL + "/same.jpg"
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			rec := httptest.NewRecorder()
			_ = p.Serve(rec, httptest.NewRequest(http.MethodGet, "/", nil), imgURL)
		})
	}
	time.Sleep(100 * time.Millisecond) // let all 10 join the in-flight fill
	close(release)
	wg.Wait()

	if n := atomic.LoadInt32(&hits); n != 1 {
		t.Errorf("upstream hits = %d, want 1 (concurrent same-url misses must coalesce)", n)
	}
	if got := dirSize(t, p.cache.dir); got != 100 {
		t.Errorf("on-disk cache = %d, want 100 (one file, one fetch)", got)
	}
}

// TestSweepTrimsExistingOverCap covers an already-over-cap cache at startup
// (limit lowered, or a prior oversized run): the manager's boot sweep trims it
// even though those files were never seen by this process's writes.
func TestSweepTrimsExistingOverCap(t *testing.T) {
	dir := t.TempDir()
	for i := range 5 {
		name := filepath.Join(dir, fmt.Sprintf("f%d.jpg", i))
		if err := os.WriteFile(name, make([]byte, 100), 0o600); err != nil {
			t.Fatalf("seed file: %v", err)
		}
	}
	c, err := newCache(dir, 250) // cap below the existing 500 bytes
	if err != nil {
		t.Fatalf("newCache: %v", err)
	}
	c.sweep() // what run() does first on boot
	if got := dirSize(t, dir); got > 250 {
		t.Errorf("on-disk cache = %d after boot sweep, want ≤ cap 250", got)
	}
}

// TestManagerStart proves the background-manager wiring: Start launches the
// reconcile loop and a write-kick drives eviction without an explicit sweep().
func TestManagerStart(t *testing.T) {
	prev := sweepInterval
	sweepInterval = 20 * time.Millisecond // shrink the backstop tick for the test
	defer func() { sweepInterval = prev }()

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(make([]byte, 100))
	}))
	defer upstream.Close()

	const cap = 300
	p, err := NewProxy(t.TempDir(), cap, "", "", 5*time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	p.Start(t.Context()) // cancelled when the test ends, stopping the manager

	for i := range 8 { // 800 bytes » cap
		imgURL := fmt.Sprintf("%s/img%d.jpg", upstream.URL, i)
		rec := httptest.NewRecorder()
		_ = p.Serve(rec, httptest.NewRequest(http.MethodGet, "/", nil), imgURL)
	}

	// The manager (write-kick + tiny ticker) should bring it under cap shortly.
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if dirSize(t, p.cache.dir) <= cap {
			return // success
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Errorf("cache still over cap %d after manager ran: %d bytes", cap, dirSize(t, p.cache.dir))
}

// firstWrite is a ResponseWriter that reports when the first body byte is
// written, so a test can observe streaming without racing on a recorder.
type firstWrite struct {
	*httptest.ResponseRecorder
	mu    sync.Mutex
	first chan struct{}
	once  sync.Once
}

func newFirstWrite() *firstWrite {
	return &firstWrite{ResponseRecorder: httptest.NewRecorder(), first: make(chan struct{})}
}

func (w *firstWrite) Write(b []byte) (int, error) {
	w.mu.Lock()
	n, err := w.ResponseRecorder.Write(b)
	w.mu.Unlock()
	w.once.Do(func() { close(w.first) })
	return n, err
}

// TestServeStreamsMissBeforeUpstreamCompletes is the latency fix: on a miss the
// first bytes reach the client while the upstream body is still arriving,
// instead of after the whole image is buffered and written to disk.
func TestServeStreamsMissBeforeUpstreamCompletes(t *testing.T) {
	release := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("Content-Length", "8")
		_, _ = w.Write([]byte("HEAD"))
		w.(http.Flusher).Flush()
		<-release
		_, _ = w.Write([]byte("TAIL"))
	}))
	defer upstream.Close()

	dir := t.TempDir()
	p, err := NewProxy(dir, 0, "", "", 5*time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	imgURL := upstream.URL + "/slow.jpg"
	w := newFirstWrite()
	done := make(chan error, 1)
	go func() { done <- p.Serve(w, httptest.NewRequest(http.MethodGet, "/", nil), imgURL) }()

	select {
	case <-w.first:
	case <-time.After(2 * time.Second):
		close(release)
		t.Fatal("no bytes streamed while upstream was still sending")
	}
	close(release)
	if err := <-done; err != nil {
		t.Fatalf("Serve: %v", err)
	}
	if got := w.Body.String(); got != "HEADTAIL" {
		t.Errorf("body = %q, want HEADTAIL", got)
	}
	if got := w.Header().Get("Content-Length"); got != "8" {
		t.Errorf("Content-Length = %q, want 8", got)
	}
	if got := w.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
		t.Errorf("Cache-Control = %q", got)
	}
	if got := dirSize(t, dir); got != 8 {
		t.Errorf("on-disk cache = %d, want 8", got)
	}
}

// TestServeCancelsAbandonedFill: when every client waiting on a miss goes away,
// the upstream fetch is cancelled and nothing is cached, so images scrolled
// past stop competing for bandwidth.
func TestServeCancelsAbandonedFill(t *testing.T) {
	upstreamGone := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte("PART"))
		w.(http.Flusher).Flush()
		<-r.Context().Done()
		close(upstreamGone)
	}))
	defer upstream.Close()

	dir := t.TempDir()
	p, err := NewProxy(dir, 0, "", "", 30*time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	w := newFirstWrite()
	done := make(chan error, 1)
	go func() {
		done <- p.Serve(w, httptest.NewRequest(http.MethodGet, "/", nil).WithContext(ctx), upstream.URL+"/gone.jpg")
	}()
	select {
	case <-w.first:
	case err := <-done:
		t.Fatalf("Serve returned before streaming: %v", err)
	}
	cancel()
	if err := <-done; err != nil {
		t.Errorf("Serve after client cancel = %v, want nil", err)
	}
	select {
	case <-upstreamGone:
	case <-time.After(2 * time.Second):
		t.Fatal("upstream fetch kept running after its only client left")
	}
	p.fillsMu.Lock()
	n := len(p.fills)
	p.fillsMu.Unlock()
	if n != 0 {
		t.Errorf("in-flight fills = %d, want 0", n)
	}
	if files, _ := os.ReadDir(dir); len(files) != 0 {
		t.Errorf("cached %d files, want 0 (abandoned fill must not be stored)", len(files))
	}
}

// TestServeMidStreamFailureAborts: once bytes were sent, an upstream failure is
// reported as ErrStreamAborted (the handler then drops the connection) rather
// than a clean end that a browser would cache as a complete image.
func TestServeMidStreamFailureAborts(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("Content-Length", "100")
		_, _ = w.Write([]byte("PART"))
		w.(http.Flusher).Flush()
		panic(http.ErrAbortHandler) // drop the connection mid-body
	}))
	defer upstream.Close()

	dir := t.TempDir()
	p, err := NewProxy(dir, 0, "", "", 5*time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	w := newFirstWrite()
	err = p.Serve(w, httptest.NewRequest(http.MethodGet, "/", nil), upstream.URL+"/cut.jpg")
	if !errors.Is(err, ErrStreamAborted) {
		t.Fatalf("err = %v, want ErrStreamAborted", err)
	}
	if files, _ := os.ReadDir(dir); len(files) != 0 {
		t.Errorf("cached %d files, want 0 (truncated image must not be stored)", len(files))
	}
}

// TestServeRangeDuringFill: a Range request that joins a running fill waits for
// the whole image, then gets a proper 206 from ServeContent.
func TestServeRangeDuringFill(t *testing.T) {
	release := make(chan struct{})
	var hits int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		atomic.AddInt32(&hits, 1)
		<-release
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte("0123456789"))
	}))
	defer upstream.Close()

	p, err := NewProxy(t.TempDir(), 0, "", "", 5*time.Second, pximg.Upstream{})
	if err != nil {
		t.Fatalf("NewProxy: %v", err)
	}
	imgURL := upstream.URL + "/r.jpg"
	var wg sync.WaitGroup
	full := httptest.NewRecorder()
	wg.Go(func() { _ = p.Serve(full, httptest.NewRequest(http.MethodGet, "/", nil), imgURL) })
	time.Sleep(50 * time.Millisecond) // let the first request start the fill
	ranged := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Range", "bytes=2-4")
	wg.Go(func() { _ = p.Serve(ranged, req, imgURL) })
	time.Sleep(50 * time.Millisecond)
	close(release)
	wg.Wait()

	if ranged.Code != http.StatusPartialContent || ranged.Body.String() != "234" {
		t.Errorf("range response = %d %q, want 206 \"234\"", ranged.Code, ranged.Body.String())
	}
	if full.Body.String() != "0123456789" {
		t.Errorf("full body = %q", full.Body.String())
	}
	if n := atomic.LoadInt32(&hits); n != 1 {
		t.Errorf("upstream hits = %d, want 1", n)
	}
}
