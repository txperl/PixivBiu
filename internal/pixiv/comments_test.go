package pixiv

import (
	"errors"
	"net/http"
	"sync/atomic"
	"testing"
	"time"

	"github.com/txperl/pixivgo"

	"github.com/txperl/PixivBiu/internal/config"
)

func TestCommentRefreshesBeforeWrite(t *testing.T) {
	svc := newTestService(t, config.PixivConfig{})
	var writes atomic.Int32
	srv := routeServer(t, map[string]http.HandlerFunc{
		"/auth/token": func(w http.ResponseWriter, _ *http.Request) {
			w.Write([]byte(`{"response":{"access_token":"new","refresh_token":"renew","expires_in":3600,"user":{"id":"123"}}}`))
		},
		"/v1/illust/comment/add": func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer new" {
				t.Error("used expired credentials")
			}
			writes.Add(1)
			w.Write([]byte(`{"comment_id":98}`))
		},
	})
	seedStaleAuth(t, svc, srv)
	svc.token.UserID = 123
	svc.token.AccessTokenExpiresAt = time.Now().Add(10 * time.Second)
	id, err := svc.AddComment(t.Context(), 123, pixivgo.IllustCommentAddParams{IllustID: 42, Comment: "hi"})
	if err != nil || id != 98 || writes.Load() != 1 {
		t.Fatal(err, id, writes.Load())
	}
}

func TestCommentAccountSwitchDuringOwnershipCheck(t *testing.T) {
	svc := newTestService(t, config.PixivConfig{})
	srv := routeServer(t, map[string]http.HandlerFunc{
		"/v3/illust/comments": func(w http.ResponseWriter, _ *http.Request) {
			svc.mu.Lock()
			svc.token.UserID = 456
			svc.mu.Unlock()
			w.Write([]byte(`{"comments":[{"id":7,"user":{"id":123}}]}`))
		},
	})
	seedStaleAuth(t, svc, srv)
	svc.token.UserID = 123
	err := svc.DeleteComment(t.Context(), 123, 7, CommentSource{IllustID: 42})
	if !errors.Is(err, ErrCommentConflict) {
		t.Fatal(err)
	}
}
