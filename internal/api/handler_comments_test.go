package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func commentRequest(t *testing.T, h http.Handler, method, path, body string, status int) string {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set(appRequestHeader, "1")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != status {
		t.Fatalf("%s %s: %d %s (want %d)", method, path, w.Code, w.Body, status)
	}
	return w.Body.String()
}

func TestCommentPages(t *testing.T) {
	h := HandlerWithOptions(&APIHandler{svc: stubPixivService(t, func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		switch r.URL.Path {
		case "/v3/illust/comments":
			if q.Get("illust_id") != "42" || q.Get("include_total_comments") != "true" {
				t.Error(q)
			}
			if q.Get("offset") == "30" {
				fmt.Fprint(w, `{"comments":[{"id":7,"comment":"hidden"}],"comment_access_control":1,"total_comments":22}`)
				return
			}
			fmt.Fprint(w, `{"comments":[{"id":"7","user":null,"has_replies":true,"stamp":{"stamp_id":"304","stamp_url":"https://s.pximg.net/common/images/stamp/generated-stamps/304_s.jpg?20180605"}}],"comment_access_control":{"can_comment":false},"next_url":"https://app-api.pixiv.net/v3/illust/comments?offset=30"}`)
		case "/v2/illust/comment/replies":
			if q.Get("comment_id") != "7" || q.Get("offset") != "9" {
				t.Error(q)
			}
			fmt.Fprint(w, `{"comments":[],"next_url":"https://app-api.pixiv.net/v2/illust/comment/replies?offset=9"}`)
		case "/v1/stamps":
			fmt.Fprint(w, `{"stamps":[{"stamp_id":2,"stamp_url":"https://s.pximg.net/common/images/stamp/generated-stamps/2_s.jpg"},{"stamp_id":9,"stamp_url":"https://example.org/9.png"}]}`)
		default:
			t.Error(r.URL.Path)
		}
	})}, ChiServerOptions{})
	page := func(path string) CommentPage {
		var p CommentPage
		if err := json.Unmarshal([]byte(commentRequest(t, h, "GET", path, "", 200)), &p); err != nil {
			t.Fatal(err)
		}
		return p
	}
	p := page("/illusts/42/comments")
	if p.TotalComments != nil || p.Closed || p.CanComment == nil || *p.CanComment || p.NextOffset == nil || *p.NextOffset != 30 || len(p.Comments) != 1 || !p.Comments[0].HasReplies || p.Comments[0].User != nil || p.Comments[0].Stamp == nil || p.Comments[0].Stamp.StampID != 304 {
		t.Fatal(p)
	}
	p = page("/illusts/42/comments?offset=30")
	if !p.Closed || p.TotalComments != nil || p.Comments == nil || len(p.Comments) != 0 {
		t.Fatal(p)
	}
	p = page("/illust-comments/7/replies?offset=9")
	if p.NextOffset != nil || p.Comments == nil {
		t.Fatal(p)
	}
	if got := commentRequest(t, h, "GET", "/comment-stamps", "", 200); strings.Contains(got, "example.org") || !strings.Contains(got, "2_s.jpg") {
		t.Fatal(got)
	}
	commentRequest(t, h, "GET", "/comment-stamps/9/image", "", 404)
	commentRequest(t, h, "GET", "/comment-stamps/0/image", "", 400)
	commentRequest(t, h, "GET", "/comment-emojis/311/image", "", 400)
	commentRequest(t, h, "GET", "/illusts/42/comments?offset=-1", "", 400)
}

func TestCommentWriteGuards(t *testing.T) {
	var calls atomic.Int32
	h := HandlerWithOptions(&APIHandler{svc: stubPixivService(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if err := r.ParseForm(); err != nil {
			t.Error(err)
		}
		if r.URL.Path != "/v1/illust/comment/add" || r.PostForm.Get("illust_id") != "42" {
			t.Error(r.URL.Path)
		}
		fmt.Fprint(w, `{"comment":{"id":"74"}}`)
	})}, ChiServerOptions{})
	path := "/illusts/42/comments"
	for _, body := range []string{`{}`, `null`, `{"comment":"no account"}`, `{"account_id":123,"comment":"  "}`, `{"account_id":123,"comment":"x","stamp_id":3}`, `{"account_id":123,"stamp_id":0}`, `{"account_id":123,"parent_comment_id":-3,"comment":"x"}`, `{"account_id":123,"comment":"x"}{}`, `{"account_id":123,"comment":"` + strings.Repeat("猫", 141) + `"}`} {
		commentRequest(t, h, "POST", path, body, 400)
	}
	commentRequest(t, h, "POST", path, `{"account_id":456,"comment":"x"}`, 409)
	for method, url := range map[string]string{"POST": path, "DELETE": "/illust-comments/74?illust_id=42&account_id=123"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, url, strings.NewReader(`{"account_id":123,"stamp_id":2}`)))
		if w.Code != 403 {
			t.Error(w.Code)
		}
	}
	if calls.Load() != 0 {
		t.Fatal("unexpected upstream write")
	}
	if got := commentRequest(t, h, "POST", path, `{"account_id":123,"comment":"`+strings.Repeat("🌸", 140)+`"}`, 201); !strings.Contains(got, `"comment_id":74`) {
		t.Fatal(got)
	}
	commentRequest(t, h, "POST", path, `{"account_id":123,"stamp_id":304,"parent_comment_id":2}`, 201)
	if calls.Load() != 2 {
		t.Fatal(calls.Load())
	}
}

func TestCommentNoReplay(t *testing.T) {
	for code, want := range map[int]int{401: 401, 200: 502, 503: 502} {
		var calls atomic.Int32
		h := HandlerWithOptions(&APIHandler{svc: stubPixivService(t, func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			w.WriteHeader(code)
			fmt.Fprint(w, `{"untrusted":"secret"`)
		})}, ChiServerOptions{})
		got := commentRequest(t, h, "POST", "/illusts/42/comments", `{"account_id":123,"comment":"test"}`, want)
		if calls.Load() != 1 || strings.Contains(got, "secret") {
			t.Fatal(calls.Load(), got)
		}
	}
}

func TestDeleteOwnCommentOnly(t *testing.T) {
	var deletes atomic.Int32
	h := HandlerWithOptions(&APIHandler{svc: stubPixivService(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v2/illust/comment/replies":
			if r.URL.Query().Get("comment_id") != "77" || r.URL.Query().Get("offset") != "30" {
				t.Error(r.URL.RawQuery)
			}
			fmt.Fprint(w, `{"comments":[{"id":"12","user":{"id":"123"}},{"id":13,"user":{"id":456}},{"id":14,"user":null}]}`)
		case "/v1/illust/comment/delete":
			if r.PostFormValue("comment_id") != "12" {
				t.Error("wrong delete target")
			}
			deletes.Add(1)
			w.WriteHeader(204)
		default:
			t.Error(r.URL.Path)
		}
	})}, ChiServerOptions{})
	for id, code := range map[string]int{"12": 204, "13": 403, "14": 403, "15": 409} {
		commentRequest(t, h, "DELETE", "/illust-comments/"+id+"?illust_id=42&account_id=123&parent_comment_id=77&offset=30", "", code)
	}
	if deletes.Load() != 1 {
		t.Fatal(deletes.Load())
	}
}
