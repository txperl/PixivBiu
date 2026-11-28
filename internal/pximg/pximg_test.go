package pximg

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"testing"
)

func TestParseUpstream(t *testing.T) {
	cases := []struct {
		in      string
		want    string // String() of the result
		wantErr bool
	}{
		{in: "", want: ""},
		{in: "   ", want: ""},
		{in: "https://i.pximg.net", want: ""},
		{in: "https://i.pximg.net/", want: ""},
		{in: "https://i.pixiv.re", want: "https://i.pixiv.re"},
		{in: "https://I.Pixiv.RE/", want: "https://i.pixiv.re"},
		{in: " https://i.pixiv.re ", want: "https://i.pixiv.re"},
		{in: "http://192.168.1.2:8080", want: "http://192.168.1.2:8080"},
		{in: "https://w.example.dev/pximg/", want: "https://w.example.dev/pximg"},
		{in: "https://i.pximg.net/prefix", want: "https://i.pximg.net/prefix"},
		{in: "ftp://x.example", wantErr: true},
		{in: "i.pixiv.re", wantErr: true},
		{in: "//i.pixiv.re", wantErr: true},
		{in: "https://", wantErr: true},
		{in: "https://u:p@i.pixiv.re", wantErr: true},
		{in: "https://i.pixiv.re/?a=1", wantErr: true},
		{in: "https://i.pixiv.re/?", wantErr: true},
		{in: "https://i.pixiv.re/#x", wantErr: true},
		{in: "https://bad host", wantErr: true},
	}
	for _, c := range cases {
		got, err := ParseUpstream(c.in)
		if c.wantErr {
			if err == nil {
				t.Errorf("ParseUpstream(%q) = %q, want error", c.in, got)
			}
			continue
		}
		if err != nil {
			t.Errorf("ParseUpstream(%q) error: %v", c.in, err)
			continue
		}
		if got.String() != c.want {
			t.Errorf("ParseUpstream(%q) = %q, want %q", c.in, got, c.want)
		}
		if got.IsMirror() != (c.want != "") {
			t.Errorf("ParseUpstream(%q).IsMirror() = %v", c.in, got.IsMirror())
		}
	}
}

func TestUpstreamComparable(t *testing.T) {
	a, _ := ParseUpstream("https://i.pixiv.re/")
	b, _ := ParseUpstream("https://I.PIXIV.RE")
	if a != b {
		t.Fatalf("equivalent upstreams compare unequal: %#v vs %#v", a, b)
	}
}

func TestRewrite(t *testing.T) {
	const orig = "https://i.pximg.net/img-original/img/2024/01/01/00/00/00/123_p0.png"
	cases := []struct {
		upstream, in, want string
	}{
		{"", orig, orig},
		{"https://i.pixiv.re", orig, "https://i.pixiv.re/img-original/img/2024/01/01/00/00/00/123_p0.png"},
		{"http://127.0.0.1:9000/", orig, "http://127.0.0.1:9000/img-original/img/2024/01/01/00/00/00/123_p0.png"},
		{"https://w.example.dev/pximg/", orig, "https://w.example.dev/pximg/img-original/img/2024/01/01/00/00/00/123_p0.png"},
		{"https://w.example.dev/a%20b", "https://i.pximg.net/x/y.jpg", "https://w.example.dev/a%20b/x/y.jpg"},
		{"https://i.pixiv.re", "https://i.pximg.net/c/250x250/x.jpg?v=1", "https://i.pixiv.re/c/250x250/x.jpg?v=1"},
		// Non-canonical inputs pass through untouched.
		{"https://i.pixiv.re", "https://s.pximg.net/common/x.png", "https://s.pximg.net/common/x.png"},
		{"https://i.pixiv.re", "http://i.pximg.net/x.jpg", "http://i.pximg.net/x.jpg"},
		{"https://i.pixiv.re", "https://i.pximg.net:8443/x.jpg", "https://i.pximg.net:8443/x.jpg"},
	}
	for _, c := range cases {
		up, err := ParseUpstream(c.upstream)
		if err != nil {
			t.Fatalf("ParseUpstream(%q): %v", c.upstream, err)
		}
		u, _ := url.Parse(c.in)
		if got := up.Rewrite(u).String(); got != c.want {
			t.Errorf("Rewrite(%q via %q) = %q, want %q", c.in, c.upstream, got, c.want)
		}
	}
}

func TestTargets(t *testing.T) {
	const orig = "https://i.pximg.net/x/y.jpg"
	if got := (Upstream{}).Targets(orig); len(got) != 1 || got[0] != orig {
		t.Fatalf("official Targets = %v", got)
	}
	up, _ := ParseUpstream("https://i.pixiv.re")
	got := up.Targets(orig)
	if len(got) != 2 || got[0] != "https://i.pixiv.re/x/y.jpg" || got[1] != orig {
		t.Fatalf("mirror Targets = %v", got)
	}
	if got := up.Targets("https://example.com/x.jpg"); len(got) != 1 {
		t.Fatalf("non-canonical Targets = %v", got)
	}
}

func TestCheckRedirect(t *testing.T) {
	req := func(raw string) *http.Request {
		u, _ := url.Parse(raw)
		return &http.Request{URL: u}
	}
	cases := []struct {
		first, next string
		ok          bool
	}{
		{"https://i.pximg.net/a", "https://i.pximg.net/b", true},
		{"https://i.pximg.net/a", "https://evil.example/b", false},
		{"https://i.pximg.net/a", "http://i.pximg.net/b", false},
		{"https://i.pixiv.re/a", "https://i.pixiv.re/b", true},
		{"https://i.pixiv.re/a", "https://i.pximg.net/a", true},
		{"https://i.pixiv.re/a", "https://other.example/a", false},
		{"https://i.pixiv.re/a", "http://i.pixiv.re/a", false},
		{"http://127.0.0.1:9000/a", "http://127.0.0.1:9000/b", true},
		{"http://127.0.0.1:9000/a", "http://127.0.0.1:9001/b", false},
	}
	for _, c := range cases {
		err := CheckRedirect(req(c.next), []*http.Request{req(c.first)})
		if (err == nil) != c.ok {
			t.Errorf("redirect %s -> %s: err=%v, want ok=%v", c.first, c.next, err, c.ok)
		}
	}
	via := make([]*http.Request, maxRedirects)
	for i := range via {
		via[i] = req("https://i.pximg.net/a")
	}
	if err := CheckRedirect(req("https://i.pximg.net/b"), via); err == nil {
		t.Error("expected too-many-redirects error")
	}
}

type timeoutErr struct{}

func (timeoutErr) Error() string   { return "timeout" }
func (timeoutErr) Timeout() bool   { return true }
func (timeoutErr) Temporary() bool { return true }

func TestShouldFallback(t *testing.T) {
	cases := []struct {
		name   string
		err    error
		status int
		want   bool
	}{
		{"dial error", errors.New("dial tcp: connection refused"), 0, true},
		{"wrapped timeout", &url.Error{Op: "Get", URL: "x", Err: timeoutErr{}}, 0, false},
		{"os deadline", fmt.Errorf("read: %w", os.ErrDeadlineExceeded), 0, false},
		{"canceled", fmt.Errorf("x: %w", context.Canceled), 0, false},
		{"deadline", context.DeadlineExceeded, 0, false},
		{"404", nil, 404, true},
		{"502", nil, 502, true},
		{"429", nil, 429, false},
		{"bad content", nil, 200, true},
	}
	for _, c := range cases {
		if got := ShouldFallback(c.err, c.status); got != c.want {
			t.Errorf("%s: ShouldFallback = %v, want %v", c.name, got, c.want)
		}
	}
}
