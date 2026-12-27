package imgcache

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

type stampTransport func(*http.Request) (*http.Response, error)

func (f stampTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestCommentEmojiURL(t *testing.T) {
	for _, id := range []int64{101, 108, 209, 301, 309, 310, 408, 501, 503} {
		raw, ok := CommentEmojiURL(id)
		if !ok || ValidStampURL(id, raw) || emojiURL.MatchString(raw+"?a") {
			t.Errorf("invalid emoji mapping %d: %s", id, raw)
		}
	}
	for _, id := range []int64{-1, 0, 100, 109, 210, 300, 311, 409, 504} {
		if _, ok := CommentEmojiURL(id); ok {
			t.Errorf("unexpected emoji %d", id)
		}
	}
}

func TestStampGuard(t *testing.T) {
	const valid = "https://s.pximg.net/common/images/stamp/generated-stamps/304_s.jpg?20180605"
	if !ValidStampURL(304, valid) || ValidStampURL(305, valid) {
		t.Fatal("stamp ID mismatch")
	}
	for _, bad := range []string{"https://s.pximg.net/304.jpg", strings.Replace(valid, "https", "http", 1), strings.Replace(valid, ".net", ".net:999", 1), strings.Replace(valid, ".net", ".net.example", 1), strings.Replace(valid, "304_s", "../304_s", 1), valid + "&url=a"} {
		if ValidStampURL(304, bad) {
			t.Error(bad)
		}
	}
	for _, tc := range []struct {
		status int
		ct     string
		length int64
		ok     bool
	}{{200, "image/jpeg", 3, true}, {302, "image/jpeg", 3, false}, {200, "image/svg+xml", 3, false}, {200, "text/html", 3, false}, {200, "image/png", 3 << 20, false}} {
		calls := 0
		client := &http.Client{Transport: stampTransport(func(*http.Request) (*http.Response, error) {
			calls++
			return &http.Response{StatusCode: tc.status, Header: http.Header{"Location": {valid}, "Content-Type": {tc.ct}}, Body: io.NopCloser(strings.NewReader("jpg")), ContentLength: tc.length}, nil
		})}
		_, err := new(Proxy).fetchTarget(t.Context(), client, newFill(func() {}), valid)
		if (err == nil) != tc.ok || calls != 1 {
			t.Errorf("%+v calls=%d err=%v", tc, calls, err)
		}
	}
}
