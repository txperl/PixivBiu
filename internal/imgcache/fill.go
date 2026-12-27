package imgcache

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"path"
	"regexp"
	"strconv"
	"sync"
	"time"

	"github.com/txperl/PixivBiu/internal/atomicfile"
	"github.com/txperl/PixivBiu/internal/pximg"
)

// ErrStreamAborted is returned by Serve when the upstream fetch failed after
// part of the image was already sent. The response can't carry an error
// envelope any more and must not end cleanly either: a clean end would let
// the browser cache a truncated image as immutable. The HTTP handler aborts
// the connection instead (panic(http.ErrAbortHandler)).
var ErrStreamAborted = errors.New("imgcache: upstream failed mid-stream")

// fillChunk is the upstream read size; each chunk is handed to waiting
// clients as soon as it arrives.
const fillChunk = 32 << 10

// fill is one in-flight upstream fetch of a cache key. Every request for the
// key while it runs joins the same fill and streams bytes from its shared
// buffer as they arrive, so the first byte reaches the browser after one
// upstream round trip instead of after the whole image plus a disk write.
//
// Exactly one fill per key runs at a time, so the cache file is written once,
// as before. The fetch runs on its own context and is cancelled when the last
// waiting request goes away, so images scrolled past stop using bandwidth.
type fill struct {
	cancel context.CancelFunc

	mu          sync.Mutex
	changed     chan struct{} // closed and replaced on every state change below
	headerReady bool
	contentType string
	size        int64 // upstream Content-Length; -1 when unknown
	modTime     time.Time
	data        []byte // only ever appended to, so handed-out slices stay valid
	complete    bool   // every byte received
	err         error  // terminal failure, set at most once

	waiters int // guarded by Proxy.fillsMu, not mu
}

// fillState is a consistent snapshot of a fill taken under its lock.
type fillState struct {
	headerReady bool
	contentType string
	size        int64
	modTime     time.Time
	data        []byte // data[off:] for the caller's offset
	all         []byte // the whole buffer so far
	complete    bool
	err         error
	changed     <-chan struct{}
}

func newFill(cancel context.CancelFunc) *fill {
	return &fill{cancel: cancel, changed: make(chan struct{}), size: -1}
}

func (f *fill) broadcastLocked() {
	close(f.changed)
	f.changed = make(chan struct{})
}

func (f *fill) snapshot(off int) fillState {
	f.mu.Lock()
	defer f.mu.Unlock()
	return fillState{
		headerReady: f.headerReady,
		contentType: f.contentType,
		size:        f.size,
		modTime:     f.modTime,
		data:        f.data[off:],
		all:         f.data,
		complete:    f.complete,
		err:         f.err,
		changed:     f.changed,
	}
}

func (f *fill) done() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.complete || f.err != nil
}

func (f *fill) setHeader(contentType string, size int64) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.headerReady = true
	f.contentType = contentType
	f.size = size
	f.modTime = time.Now()
	if size > 0 {
		f.data = make([]byte, 0, size)
	}
	f.broadcastLocked()
}

func (f *fill) append(b []byte) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.data = append(f.data, b...)
	f.broadcastLocked()
}

func (f *fill) finish(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.complete || f.err != nil {
		return
	}
	if err != nil {
		f.err = err
	} else {
		f.complete = true
	}
	f.broadcastLocked()
}

// join attaches the caller to the running fill for name, starting one if none
// runs. Every join must be paired with leave.
func (p *Proxy) join(name, rawURL, cachePath string) *fill {
	p.fillsMu.Lock()
	defer p.fillsMu.Unlock()
	if f := p.fills[name]; f != nil {
		f.waiters++
		return f
	}
	ctx, cancel := context.WithCancel(context.Background())
	f := newFill(cancel)
	f.waiters = 1
	p.fills[name] = f
	go p.runFill(ctx, f, name, rawURL, cachePath)
	return f
}

// leave detaches the caller. When the last waiter leaves before the image is
// complete, the upstream fetch is cancelled and the fill forgotten, so a later
// request starts afresh. A complete fill is left to finish its cache write.
func (p *Proxy) leave(name string, f *fill) {
	p.fillsMu.Lock()
	defer p.fillsMu.Unlock()
	f.waiters--
	if f.waiters > 0 || f.done() {
		return
	}
	f.cancel()
	p.forgetLocked(name, f)
}

func (p *Proxy) forgetLocked(name string, f *fill) {
	if p.fills[name] == f {
		delete(p.fills, name)
	}
}

// runFill fetches rawURL into f, then stores the complete image in the cache.
// It is the only writer of f and of cachePath for this key.
func (p *Proxy) runFill(ctx context.Context, f *fill, name, rawURL, cachePath string) {
	defer f.cancel()
	err := p.fetchInto(ctx, f, rawURL)
	if err == nil {
		// Waiters have already been sent every byte; they only wait for the
		// end of the response. Store before finishing so the file exists once
		// a response completes. Best-effort: a failed write only costs a
		// refetch next time.
		data := f.snapshot(0).all
		if werr := atomicfile.Write(cachePath, data); werr == nil {
			p.cache.added(int64(len(data)))
		}
	}
	f.finish(err)
	// Forget the fill only after the file is in place, so a request arriving
	// in between joins the finished fill instead of refetching.
	p.fillsMu.Lock()
	p.forgetLocked(name, f)
	p.fillsMu.Unlock()
}

// fetchInto streams the image into f. With a mirror configured it tries the
// mirror first and falls back to the canonical URL once on a fast mirror
// failure (see pximg.ShouldFallback), as long as no byte has reached the
// waiters yet: after that the response is committed to the mirror's bytes.
// The cache key stays the canonical rawURL either way.
func (p *Proxy) fetchInto(ctx context.Context, f *fill, rawURL string) error {
	client, upstream := p.current()
	targets := upstream.Targets(rawURL)
	var err error
	for i, target := range targets {
		var started bool
		started, err = p.fetchTarget(ctx, client, f, target)
		if err == nil {
			return nil
		}
		var ue *UpstreamError
		if started || i == len(targets)-1 || !errors.As(err, &ue) || !pximg.ShouldFallback(ue.err, ue.Status) {
			return err
		}
		if !p.fallbackLogged.Swap(true) {
			slog.Warn("image mirror failed; falling back to the official CDN",
				slog.String("mirror", upstream.String()),
				slog.Any("error", err))
		}
	}
	return err
}

// Only Pixiv's generated stamps and built-in inline emoji are eligible.
// The generic image proxy continues to accept only i.pximg.net.
var stampURL = regexp.MustCompile(`^https://s\.pximg\.net/common/images/stamp/generated-stamps/([1-9][0-9]*)(_[a-z]+)?\.(jpg|png|gif|webp)(\?[0-9]+)?$`)
var emojiURL = regexp.MustCompile(`^https://s\.pximg\.net/common/images/emoji/(?:[14]0[1-8]|20[1-9]|30[1-9]|310|50[1-3])\.png$`)

func CommentEmojiURL(id int64) (string, bool) {
	raw := "https://s.pximg.net/common/images/emoji/" + strconv.FormatInt(id, 10) + ".png"
	return raw, emojiURL.MatchString(raw)
}

func ValidStampURL(id int64, raw string) bool {
	parts := stampURL.FindStringSubmatch(raw)
	return parts != nil && parts[1] == strconv.FormatInt(id, 10)
}

// fetchTarget performs one bounded GET of target into f. started reports
// whether any body byte was handed to f, after which no fallback is possible.
func (p *Proxy) fetchTarget(ctx context.Context, client *http.Client, f *fill, target string) (started bool, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return false, &UpstreamError{err: err}
	}
	if p.referer != "" {
		req.Header.Set("Referer", p.referer)
	}
	req.Header.Set("User-Agent", userAgent)

	limit := int64(maxImageBytes)
	commentImage := req.URL.Hostname() == "s.pximg.net"
	if commentImage {
		if !stampURL.MatchString(target) && !emojiURL.MatchString(target) {
			return false, ErrInvalidURL
		}
		limit = 2 << 20
		hc := *client
		hc.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
		client = &hc
	}
	resp, err := client.Do(req)
	if err != nil {
		return false, &UpstreamError{err: err}
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false, &UpstreamError{Status: resp.StatusCode}
	}
	// Everything served here is cached for a year as immutable, so a typed
	// non-image body (e.g. a mirror's HTML error page sent with 200) must not
	// be stored. Untyped bodies are accepted and typed from the extension.
	ct, ok := imageType(resp.Header.Get("Content-Type"))
	if commentImage {
		mt, _, _ := mime.ParseMediaType(ct)
		ok = mt == "image/jpeg" || mt == "image/png" || mt == "image/gif" || mt == "image/webp"
	}
	if !ok {
		return false, &UpstreamError{err: fmt.Errorf("unexpected content type %q", resp.Header.Get("Content-Type"))}
	}
	if resp.ContentLength > limit {
		return false, &UpstreamError{err: fmt.Errorf("image too large: %d bytes (cap %d)", resp.ContentLength, limit)}
	}
	// Waiters only use the header once the first byte arrives, so a fallback
	// before that simply replaces it.
	f.setHeader(ct, resp.ContentLength)

	// Count past the cap so a missing or under-reported Content-Length that
	// actually overruns is rejected, not cached truncated.
	buf := make([]byte, fillChunk)
	var total int64
	for {
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			total += int64(n)
			if total > limit {
				return true, &UpstreamError{err: fmt.Errorf("image exceeds cap of %d bytes", limit)}
			}
			f.append(buf[:n])
		}
		if rerr == io.EOF {
			return total > 0, nil
		}
		if rerr != nil {
			return total > 0, &UpstreamError{err: rerr}
		}
	}
}

// serveFill writes the fill's image to w. A plain GET streams bytes as they
// arrive. HEAD and Range requests wait for the whole image and then go through
// http.ServeContent, which implements both.
func (p *Proxy) serveFill(w http.ResponseWriter, r *http.Request, name string, f *fill) error {
	streaming := r.Method == http.MethodGet && r.Header.Get("Range") == ""
	off := 0
	wrote := false
	flush := func() { _ = http.NewResponseController(w).Flush() }
	for {
		st := f.snapshot(off)
		switch {
		case !streaming && st.err != nil:
			return st.err
		case !streaming && st.complete:
			if st.contentType != "" {
				w.Header().Set("Content-Type", st.contentType)
			}
			setImmutable(w)
			http.ServeContent(w, r, name, st.modTime, bytes.NewReader(st.all))
			return nil
		case streaming && len(st.data) > 0:
			if !wrote {
				writeStreamHeaders(w, name, st)
				wrote = true
			}
			if _, err := w.Write(st.data); err != nil {
				return nil // client went away
			}
			off += len(st.data)
			flush()
			continue
		case streaming && st.err != nil:
			if wrote {
				return ErrStreamAborted
			}
			return st.err
		case streaming && st.complete:
			if !wrote { // empty upstream body
				writeStreamHeaders(w, name, st)
				w.WriteHeader(http.StatusOK)
			}
			return nil
		}
		select {
		case <-st.changed:
		case <-r.Context().Done():
			return nil
		}
	}
}

// writeStreamHeaders sets the headers http.ServeContent would have produced
// for a full 200 response. They are written only once the first byte is
// available, so an upstream failure before that still leaves the response
// free for the JSON error envelope.
func writeStreamHeaders(w http.ResponseWriter, name string, st fillState) {
	h := w.Header()
	ct := st.contentType
	if ct == "" {
		ct = mime.TypeByExtension(path.Ext(name))
	}
	if ct == "" {
		ct = http.DetectContentType(st.data)
	}
	h.Set("Content-Type", ct)
	if st.size >= 0 {
		h.Set("Content-Length", fmt.Sprint(st.size))
	}
	h.Set("Last-Modified", st.modTime.UTC().Format(http.TimeFormat))
	setImmutable(w)
}
