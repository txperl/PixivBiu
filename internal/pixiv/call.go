package pixiv

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/txperl/pixivgo"

	"github.com/txperl/PixivBiu/internal/state"
)

// expirySkew is how close to its recorded expiry an access token may be before
// Call refreshes it up front. After sleep or a long idle the background loop
// may not have run yet; using the dead token would cost a 401, a refresh and a
// replay, three upstream round trips instead of two.
const expirySkew = 30 * time.Second

// Call runs fn against the pixiv client and, on an auth error (expired access
// token — pixivgo's ErrAuthRequired or a *pixivgo.PixivError 401), refreshes
// once and retries fn exactly once, self-healing without a restart. A token
// already known to be expired is refreshed before the first attempt instead.
//
// The retry runs on a private Clone pinned to the refreshed same-identity token,
// so a concurrent login/logout can't make the replay run as the wrong account,
// and no lock is held across it. Identity changed, or refresh failed → no retry.
func Call[T any](ctx context.Context, s *Service, fn func(*pixivgo.Client) (T, error)) (T, error) {
	before := s.Snapshot()
	if tokenExpired(before) {
		if pinned, ok := s.refreshForRetry(ctx, before); ok {
			return fn(s.clientFor(pinned))
		}
		// The refresh failed or the session changed. Make one ordinary attempt
		// without a second refresh: the error it gets is the one to report.
		return fn(s.Client())
	}
	v, err := fn(s.Client())
	if err == nil || !isAuthError(err) {
		return v, err
	}
	pinned, ok := s.refreshForRetry(ctx, before)
	if !ok {
		return v, err
	}
	return fn(s.clientFor(pinned))
}

// tokenExpired reports whether tok carries an access token whose recorded
// expiry is past or within expirySkew. A zero expiry is unknown, not expired.
func tokenExpired(tok state.Token) bool {
	if tok.AccessToken == "" || tok.RefreshToken == "" || tok.AccessTokenExpiresAt.IsZero() {
		return false
	}
	return time.Until(tok.AccessTokenExpiresAt) <= expirySkew
}

// clientFor returns a private Clone of the current client carrying tok's
// credentials, so a concurrent login/logout can't change the account it uses.
func (s *Service) clientFor(tok state.Token) *pixivgo.Client {
	c := s.Client().Clone()
	c.SetAuth(tok.AccessToken, tok.RefreshToken)
	return c
}

// pinned returns the current token and a client carrying exactly its
// credentials, read under one lock, so identity and credentials always match.
func (s *Service) pinned() (state.Token, *pixivgo.Client) {
	s.mu.RLock()
	tok, client := s.token, s.client
	s.mu.RUnlock()
	c := client.Clone()
	c.SetAuth(tok.AccessToken, tok.RefreshToken)
	return tok, c
}

// Exec is the no-value sibling of Call for write calls (bookmark / follow
// add+delete) whose pixivgo method returns only an error.
func Exec(ctx context.Context, s *Service, fn func(*pixivgo.Client) error) error {
	_, err := Call(ctx, s, func(c *pixivgo.Client) (struct{}, error) {
		return struct{}{}, fn(c)
	})
	return err
}

// isAuthError reports whether err is a token rejection a refresh can fix:
// pixivgo's ErrAuthRequired (no token) or a Pixiv HTTP 401.
func isAuthError(err error) bool {
	if errors.Is(err, pixivgo.ErrAuthRequired) {
		return true
	}
	if pe, ok := errors.AsType[*pixivgo.PixivError](err); ok {
		return pe.StatusCode == http.StatusUnauthorized
	}
	return false
}

// refreshForRetry returns a fresh same-identity token to pin for the retry, or
// ({}, false) if the identity changed (login/logout) or the refresh failed —
// then the caller must not replay. Single-flighted by refreshMu, which also
// serializes Login/Logout, so the UserID check below can't race a switch.
func (s *Service) refreshForRetry(ctx context.Context, before state.Token) (state.Token, bool) {
	s.refreshMu.Lock()
	defer s.refreshMu.Unlock()
	cur := s.Snapshot()
	if cur.UserID != before.UserID {
		return state.Token{}, false // identity changed — not our session
	}
	if cur.AccessToken != before.AccessToken {
		return cur, true // another goroutine already refreshed the same identity
	}
	if cur.RefreshToken == "" {
		return state.Token{}, false
	}
	// refreshSessionLocked clears the session if Pixiv permanently rejects the
	// token (invalid_grant) so we don't loop 401→refresh→401; refreshMu is held.
	tok, err := s.refreshSessionLocked(ctx, cur.RefreshToken)
	if err != nil {
		return state.Token{}, false
	}
	return tok, true
}
