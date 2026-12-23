package schedule

import (
	"context"
	"errors"
	"net/http"
	"slices"

	"github.com/txperl/pixivgo"

	"github.com/txperl/PixivBiu/internal/pixiv"
)

// Page is one page of a Pixiv list. Next is the cursor of the following page:
// an offset, or max_bookmark_id for bookmarks. Nil means the end.
type Page struct {
	Illusts []pixivgo.IllustrationInfo
	Next    *int64
}

// Pixiv is what the scheduler needs from the Pixiv service.
type Pixiv interface {
	// Account is the signed-in user's id, 0 when signed out.
	Account() int64
	User(ctx context.Context, id int64) (name, avatar string, err error)
	// List fetches one page of one of the source's lists for account.
	List(ctx context.Context, account int64, src Source, list string, cursor *int64) (Page, error)
}

// Client implements Pixiv on the shared Pixiv service.
type Client struct{ Svc *pixiv.Service }

func (c Client) Account() int64 {
	tok := c.Svc.Snapshot()
	if tok.RefreshToken == "" {
		return 0
	}
	return tok.UserID
}

func (c Client) User(ctx context.Context, id int64) (string, string, error) {
	resp, err := pixiv.Call(ctx, c.Svc, func(p *pixivgo.Client) (*pixivgo.UserInfoDetailed, error) {
		return p.UserDetail(ctx, pixivgo.UserDetailParams{UserID: int(id)})
	})
	if err != nil {
		return "", "", err
	}
	return resp.User.Name, resp.User.ProfileImageUrls.Medium, nil
}

func (c Client) List(ctx context.Context, account int64, src Source, list string, cursor *int64) (Page, error) {
	var at *int
	if cursor != nil {
		v := int(*cursor)
		at = &v
	}
	switch src.Type {
	case SourceFollowing:
		resp, err := pixiv.Call(ctx, c.Svc, func(p *pixivgo.Client) (*pixivgo.IllustListResponse, error) {
			return p.IllustFollow(ctx, pixivgo.IllustFollowParams{Restrict: src.Restrict, Offset: at})
		})
		if err != nil {
			return Page{}, err
		}
		return Page{resp.Illusts, pixiv.NextOffset(resp.NextURL)}, nil
	case SourceBookmarks:
		resp, err := pixiv.Call(ctx, c.Svc, func(p *pixivgo.Client) (*pixivgo.UserBookmarksIllustrations, error) {
			return p.UserBookmarksIllust(ctx, pixivgo.UserBookmarksIllustParams{
				UserID: int(account), Restrict: src.Restrict, MaxBookmarkID: at,
			})
		})
		if err != nil {
			return Page{}, err
		}
		return Page{resp.Illusts, pixiv.NextMaxBookmarkID(resp.NextURL)}, nil
	case SourceUser:
		resp, err := pixiv.Call(ctx, c.Svc, func(p *pixivgo.Client) (*pixivgo.UserIllustrations, error) {
			return p.UserIllusts(ctx, pixivgo.UserIllustsParams{
				UserID: int(src.UserID), Type: pixivgo.IllustType(list), Offset: at,
			})
		})
		if err != nil {
			return Page{}, err
		}
		return Page{resp.Illusts, pixiv.NextOffset(resp.NextURL)}, nil
	default: // SourceRanking; normalize admits nothing else
		resp, err := pixiv.Call(ctx, c.Svc, func(p *pixivgo.Client) (*pixivgo.IllustListResponse, error) {
			return p.IllustRanking(ctx, pixivgo.IllustRankingParams{Mode: src.Mode, Offset: at})
		})
		if err != nil {
			return Page{}, err
		}
		return Page{resp.Illusts, pixiv.NextOffset(resp.NextURL)}, nil
	}
}

// Mark is how far down a list a task has been.
//
// Works in the following feed and on an artist's page appear in id order, so
// the highest id seen is enough, and stays right when works are deleted or an
// artist is newly followed. Bookmarks appear in the order they were made,
// which their works' ids say nothing about. Pixiv only reveals that order as
// the cursor between pages, so the mark is the cursor under page 1, plus the
// works on pages 1 and 2: enough to recognise everything on the page that
// straddles the cursor after some bookmarks were removed.
type Mark struct {
	MaxID  int64   `json:"max_id,omitempty"`
	Cursor int64   `json:"cursor,omitempty"`
	IDs    []int64 `json:"ids,omitempty"`
}

// lists names the Pixiv lists a source is made of.
func (s Source) lists() []string {
	if s.Type == SourceUser {
		return []string{string(pixivgo.IllustTypeIllust), string(pixivgo.IllustTypeManga)}
	}
	return []string{string(s.Type)}
}

type fetchFunc func(cursor *int64) (Page, error)

// collect returns the works the source has beyond the task's marks, in the
// order they should be queued, with the marks to store once they all are.
// A task that is new and leaves existing works alone only gets marks.
func collect(t *Task, fetch func(list string, cursor *int64) (Page, error)) ([]pixivgo.IllustrationInfo, map[string]Mark, error) {
	if t.Source.Type == SourceRanking {
		works, err := collectTop(t.Source.Limit, func(c *int64) (Page, error) { return fetch(string(SourceRanking), c) })
		return works, nil, err
	}
	onlyMark := t.Marks == nil && !t.IncludeExisting
	marks := make(map[string]Mark)
	var works []pixivgo.IllustrationInfo
	for _, list := range t.Source.lists() {
		walk := walkByID
		if t.Source.Type == SourceBookmarks {
			walk = walkBookmarks
		}
		found, mark, err := walk(t.Marks[list], onlyMark, func(c *int64) (Page, error) { return fetch(list, c) })
		if err != nil {
			return nil, nil, err
		}
		works = append(works, found...)
		marks[list] = mark
	}
	// Lists are newest first; queue the oldest first, as they were posted.
	slices.Reverse(works)
	return works, marks, nil
}

func collectTop(limit int, fetch fetchFunc) ([]pixivgo.IllustrationInfo, error) {
	var works []pixivgo.IllustrationInfo
	var cursor *int64
	for {
		page, err := fetch(cursor)
		if err != nil {
			return nil, err
		}
		works = append(works, page.Illusts...)
		if len(works) >= limit {
			return works[:limit], nil
		}
		if len(page.Illusts) == 0 || !advances(cursor, page.Next) {
			return works, nil
		}
		cursor = page.Next
	}
}

func walkByID(mark Mark, onlyMark bool, fetch fetchFunc) ([]pixivgo.IllustrationInfo, Mark, error) {
	var works []pixivgo.IllustrationInfo
	next := Mark{MaxID: mark.MaxID}
	var cursor *int64
	for {
		page, err := fetch(cursor)
		if cursor != nil && isBadRequest(err) {
			// Pixiv refuses offsets past a list's depth limit: that is its end.
			return works, next, nil
		}
		if err != nil {
			return nil, Mark{}, err
		}
		fresh := false
		for _, il := range page.Illusts {
			id := int64(il.ID)
			next.MaxID = max(next.MaxID, id)
			if id > mark.MaxID {
				fresh = true
				works = append(works, il)
			}
		}
		if onlyMark {
			return nil, next, nil
		}
		if !fresh || !advances(cursor, page.Next) {
			return works, next, nil
		}
		cursor = page.Next
	}
}

func walkBookmarks(mark Mark, onlyMark bool, fetch fetchFunc) ([]pixivgo.IllustrationInfo, Mark, error) {
	var works []pixivgo.IllustrationInfo
	var next Mark
	var cursor *int64
	reached := onlyMark // past the old mark: read on only for the new one
	for n := 1; ; n++ {
		page, err := fetch(cursor)
		if err != nil {
			return nil, Mark{}, err
		}
		for _, il := range page.Illusts {
			id := int64(il.ID)
			if n <= 2 {
				next.IDs = append(next.IDs, id)
			}
			if !reached && !slices.Contains(mark.IDs, id) {
				works = append(works, il)
			}
		}
		if page.Next == nil || (cursor != nil && *page.Next >= *cursor) {
			return works, next, nil
		}
		if n == 1 {
			next.Cursor = *page.Next
		}
		if *page.Next <= mark.Cursor {
			reached = true
		}
		// Page 2 is always read, for the new mark.
		if reached && n >= 2 {
			return works, next, nil
		}
		cursor = page.Next
	}
}

// advances guards against a list whose next page is the one just read.
func advances(cursor, next *int64) bool {
	return next != nil && (cursor == nil || *next > *cursor)
}

func isBadRequest(err error) bool {
	pe, ok := errors.AsType[*pixivgo.PixivError](err)
	return ok && pe.StatusCode == http.StatusBadRequest
}
