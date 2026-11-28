// Package pximg centralizes how PixivBiu reaches the Pixiv image CDN
// (i.pximg.net): the canonical host, the optional user-configured mirror
// (image.upstream), redirect policy, and when a failed mirror fetch should
// fall back to the official host.
//
// Callers always carry canonical i.pximg.net URLs (cache keys, filenames,
// API payloads). Only the outgoing request is rewritten, so switching or
// clearing the mirror never changes what is cached or saved on disk.
package pximg

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
)

// Host is the official Pixiv image CDN host.
const Host = "i.pximg.net"

// maxRedirects re-imposes Go's default cap, which a custom CheckRedirect drops.
const maxRedirects = 10

// Upstream is a parsed image.upstream value. The zero value means "official"
// (no rewrite). It is comparable, so reload paths can diff it with ==.
type Upstream struct {
	scheme string
	host   string // host[:port]
	prefix string // path prefix without trailing slash; "" or "/..."
}

// ParseUpstream validates an image.upstream setting. An empty (or
// whitespace-only) value is the official CDN. Otherwise it must be an
// absolute http(s) URL with a host and no credentials, query, or fragment;
// an optional path prefix is kept so a worker mounted under a sub-path works.
func ParseUpstream(raw string) (Upstream, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return Upstream{}, nil
	}
	u, err := url.Parse(raw)
	if err != nil {
		return Upstream{}, err
	}
	switch {
	case u.Scheme != "http" && u.Scheme != "https":
		return Upstream{}, fmt.Errorf("scheme must be http or https (got %q)", raw)
	case u.Host == "" || u.Hostname() == "":
		return Upstream{}, fmt.Errorf("missing host (got %q)", raw)
	case u.User != nil:
		return Upstream{}, errors.New("credentials are not allowed")
	case u.RawQuery != "" || u.ForceQuery || u.Fragment != "":
		return Upstream{}, fmt.Errorf("query and fragment are not allowed (got %q)", raw)
	}
	up := Upstream{
		scheme: u.Scheme,
		host:   strings.ToLower(u.Host),
		prefix: strings.TrimRight(u.EscapedPath(), "/"),
	}
	// Pointing the mirror at the official host is just "official".
	if up.scheme == "https" && up.host == Host && up.prefix == "" {
		return Upstream{}, nil
	}
	return up, nil
}

// IsMirror reports whether requests are rewritten to a non-official host.
func (up Upstream) IsMirror() bool { return up.host != "" }

// String renders the mirror base URL, or "" for the official CDN.
func (up Upstream) String() string {
	if !up.IsMirror() {
		return ""
	}
	return up.scheme + "://" + up.host + up.prefix
}

// IsCanonical reports whether u is an https i.pximg.net URL.
func IsCanonical(u *url.URL) bool {
	return u != nil && u.Scheme == "https" && strings.EqualFold(u.Hostname(), Host) && u.Port() == ""
}

// Rewrite maps a canonical i.pximg.net URL onto the mirror, preserving the
// path and query. Non-canonical URLs, and every URL when no mirror is set,
// are returned unchanged (the same pointer).
func (up Upstream) Rewrite(u *url.URL) *url.URL {
	if !up.IsMirror() || !IsCanonical(u) {
		return u
	}
	out := *u
	out.Scheme = up.scheme
	out.Host = up.host
	out.User = nil
	if up.prefix != "" {
		out.RawPath = up.prefix + u.EscapedPath()
		p, err := url.PathUnescape(out.RawPath)
		if err != nil {
			return u
		}
		out.Path = p
	}
	return &out
}

// Targets returns the URLs to try for rawURL, in order: the mirror first and
// the canonical URL as a fallback when a mirror applies, otherwise just the
// canonical URL. An unparseable rawURL is returned as-is for the caller's
// request builder to reject.
func (up Upstream) Targets(rawURL string) []string {
	u, err := url.Parse(rawURL)
	if err != nil {
		return []string{rawURL}
	}
	if m := up.Rewrite(u); m != u {
		return []string{m.String(), rawURL}
	}
	return []string{rawURL}
}

// CheckRedirect is an http.Client.CheckRedirect that keeps image fetches on
// a known host: a hop may stay on the original request's scheme and host
// (the official CDN or the mirror being tried) or go to the official CDN.
// Anything else — another host or an https→http downgrade — is refused, so
// a mirror can't turn the server into an open proxy.
func CheckRedirect(req *http.Request, via []*http.Request) error {
	if len(via) >= maxRedirects {
		return errors.New("pximg: too many redirects")
	}
	if len(via) > 0 {
		first := via[0].URL
		if req.URL.Scheme == first.Scheme && strings.EqualFold(req.URL.Host, first.Host) {
			return nil
		}
	}
	if IsCanonical(req.URL) {
		return nil
	}
	return fmt.Errorf("pximg: refusing redirect to %q", req.URL.Host)
}

// ShouldFallback reports whether a failed mirror attempt should be retried
// against the official CDN. It falls back on fast, mirror-specific failures
// (DNS/connect/TLS errors, refused redirects, bad responses, non-2xx
// statuses) but not on cancellation or timeouts, which would only double the
// wait, nor on 429, which is a rate limit the caller should surface.
//
// Pass the transport error (nil when a response arrived) and the status (0
// when no response arrived). A 2xx status with a nil error means the response
// was rejected for its content; that also falls back.
func ShouldFallback(err error, status int) bool {
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return false
		}
		var ne net.Error
		if errors.As(err, &ne) && ne.Timeout() {
			return false
		}
		return true
	}
	return status != http.StatusTooManyRequests
}
