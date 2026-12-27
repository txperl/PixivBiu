package pixiv

import (
	"context"
	"errors"
	"net/http"

	"github.com/txperl/pixivgo"
)

var (
	ErrCommentConflict = errors.New("comment page or account changed")
	ErrCommentOwner    = errors.New("only your own comments can be deleted")
)

// CommentSource identifies a page, never the authority to delete from it.
// ParentID is the root of a replies list, not necessarily the reply's addressee.
type CommentSource struct {
	IllustID int
	ParentID *int
	Offset   *int
}

func (src CommentSource) read(ctx context.Context, c *pixivgo.Client) (*pixivgo.IllustCommentsResponse, error) {
	if src.ParentID != nil {
		return c.IllustCommentReplies(ctx, pixivgo.IllustCommentRepliesParams{CommentID: *src.ParentID, Offset: src.Offset})
	}
	return c.IllustComments(ctx, pixivgo.IllustCommentsParams{IllustID: src.IllustID, Offset: src.Offset, IncludeTotalComments: pixivgo.Bool(true)})
}

func (s *Service) Comments(ctx context.Context, src CommentSource) (*pixivgo.IllustCommentsResponse, error) {
	return Call(ctx, s, func(c *pixivgo.Client) (*pixivgo.IllustCommentsResponse, error) {
		return src.read(ctx, c)
	})
}

// Public writes pin one identity, refresh before dispatch if needed and
// deliberately bypass Call's 401 replay. Never retry an uncertain write.
func (s *Service) commentWriter(ctx context.Context, account int64) (*pixivgo.Client, error) {
	tok, c := s.pinned()
	if tok.IsEmpty() {
		return nil, ErrNotAuthenticated
	}
	if account <= 0 || tok.UserID != account {
		return nil, ErrCommentConflict
	}
	if tokenExpired(tok) || tok.AccessToken == "" {
		fresh, ok := s.refreshForRetry(ctx, tok)
		if !ok || fresh.UserID != account {
			return nil, ErrCommentConflict
		}
		c = s.clientFor(fresh)
	}
	return c, nil
}

func (s *Service) AddComment(ctx context.Context, account int64, p pixivgo.IllustCommentAddParams) (int, error) {
	c, err := s.commentWriter(ctx, account)
	if err != nil {
		return 0, err
	}
	id, err := c.IllustCommentAdd(ctx, p)
	// A broken 2xx receipt is an uncertain upstream result. Do not let an
	// embedded JSON decoder error be classified as a bad client request.
	if pe, ok := errors.AsType[*pixivgo.PixivError](err); ok && pe.StatusCode >= http.StatusOK && pe.StatusCode < 300 {
		return 0, &pixivgo.PixivError{Message: "unconfirmed comment", StatusCode: pe.StatusCode}
	}
	return id, err
}

func (s *Service) DeleteComment(ctx context.Context, account int64, id int, src CommentSource) error {
	c, err := s.commentWriter(ctx, account)
	if err != nil {
		return err
	}
	page, err := src.read(ctx, c)
	if err != nil {
		return err
	}
	if page.CommentAccessControl.Closed() || s.Snapshot().UserID != account {
		return ErrCommentConflict
	}
	for _, row := range page.Comments {
		if row.ID.Int() != id {
			continue
		}
		if row.User == nil || int64(row.User.ID) != account {
			return ErrCommentOwner
		}
		return c.IllustCommentDelete(ctx, id)
	}
	return ErrCommentConflict
}
