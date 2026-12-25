package api

import (
	"cmp"
	"context"
	"errors"
	"net/http"
	"slices"

	"github.com/txperl/pixivgo"
	"golang.org/x/sync/errgroup"

	"github.com/txperl/PixivBiu/internal/pixiv"
)

// upstreamSearchPageSize is Pixiv's fixed search page size: every search response
// carries at most this many works and its next_url advances the offset by exactly
// this amount. The illust search window relies on that determinism to fan its
// upstream pages out (offset = base + i*upstreamSearchPageSize) instead of walking
// next_url one page at a time; the client's fixed-stride pager assumes the same size.
const upstreamSearchPageSize = 30

// popularTags are the bookmark-milestone tags Pixiv users add to popular works.
// Adding one to a query only narrows it, so every match still fits the query.
var popularTags = [...]string{"10000users入り", "5000users入り", "1000users入り"}

// popularMinBookmarks drops works that carry a milestone tag they never reached.
const popularMinBookmarks = 1000

// SearchIllusts serves every illust sort in windows of search.sample.pages upstream
// pages, so all sorts share one client stride (sample.pages*30). Pixiv-native sorts
// (date_desc / date_asc / popular_desc) keep Pixiv's order. The synthetic ones work
// the same for every account: bookmarks_desc / views_desc rank a date_desc window
// locally, and popular_mix gathers popular works from several sources (fetchPopular).
// next_offset is where the next window begins, or null at the true end of results.
func (h *APIHandler) SearchIllusts(w http.ResponseWriter, r *http.Request, params SearchIllustsParams) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	// Both live via atomic (Manager.Config() is boot-pinned).
	pages := max(int(h.searchSamplePages.Load()), 1)
	concurrency := max(int(h.searchSampleConcurrency.Load()), 1)
	base := 0
	if params.Offset != nil {
		base = int(*params.Offset)
	}

	var illusts []pixivgo.IllustrationInfo
	var next *int64
	var err error
	sort := derefEnum(params.Sort)
	switch SearchSort(sort) {
	case PopularMix:
		illusts, next, err = h.fetchPopular(r.Context(), params, base, pages, concurrency)
		rankDesc(illusts, func(il pixivgo.IllustrationInfo) int { return il.TotalBookmarks })
	case BookmarksDesc:
		illusts, next, err = h.fetchIllustWindow(r.Context(), params, pixivgo.SortDateDesc, base, pages, concurrency)
		rankDesc(illusts, func(il pixivgo.IllustrationInfo) int { return il.TotalBookmarks })
	case ViewsDesc:
		illusts, next, err = h.fetchIllustWindow(r.Context(), params, pixivgo.SortDateDesc, base, pages, concurrency)
		rankDesc(illusts, func(il pixivgo.IllustrationInfo) int { return il.TotalView })
	default:
		illusts, next, err = h.fetchIllustWindow(r.Context(), params, pixivgo.Sort(sort), base, pages, concurrency)
	}
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, IllustPage{Illusts: illusts, NextOffset: next})
}

// rankDesc sorts by count, highest first. Stable, so ties keep their fetched order.
func rankDesc(illusts []pixivgo.IllustrationInfo, count func(pixivgo.IllustrationInfo) int) {
	slices.SortStableFunc(illusts, func(a, b pixivgo.IllustrationInfo) int {
		return cmp.Compare(count(b), count(a))
	})
}

// searchSlot is the outcome of one upstream page in a window.
type searchSlot struct {
	resp *pixivgo.SearchIllustrations
	err  error
}

// hasNext reports whether the page fetched at offset points further ahead. An
// empty page can; a next_url that doesn't move forward ends the results.
func (s searchSlot) hasNext(offset int) bool {
	next := pixiv.NextOffset(s.resp.NextURL)
	return next != nil && *next > int64(offset)
}

// fetchSlots runs n upstream requests, at most concurrency at a time, and returns
// their outcomes in order. A failure doesn't cancel the others: it may lie past the
// end of results, where the caller ignores it.
func (h *APIHandler) fetchSlots(ctx context.Context, n, concurrency int, fetch func(c *pixivgo.Client, i int) (*pixivgo.SearchIllustrations, error)) []searchSlot {
	// Pre-sized: each goroutine writes its own index without locking.
	slots := make([]searchSlot, n)
	var g errgroup.Group
	g.SetLimit(concurrency)
	for i := range n {
		g.Go(func() error {
			slots[i].resp, slots[i].err = pixiv.Call(ctx, h.svc, func(c *pixivgo.Client) (*pixivgo.SearchIllustrations, error) {
				return fetch(c, i)
			})
			return nil
		})
	}
	_ = g.Wait() // goroutines report through their slots
	return slots
}

// illustSet collects works in order, keeping the first of each id.
type illustSet struct {
	seen map[int]struct{}
	all  []pixivgo.IllustrationInfo
}

func newIllustSet(pages int) *illustSet {
	n := pages * upstreamSearchPageSize
	return &illustSet{seen: make(map[int]struct{}, n), all: make([]pixivgo.IllustrationInfo, 0, n)}
}

func (s *illustSet) add(il pixivgo.IllustrationInfo) {
	id := il.ID.Int()
	if _, dup := s.seen[id]; dup {
		return
	}
	s.seen[id] = struct{}{}
	s.all = append(s.all, il)
}

// fetchIllustWindow fetches `pages` upstream search pages (sorted by upstreamSort)
// at offsets base, base+30, ... in parallel and merges them in offset order. Pixiv
// search offsets are deterministic, so there's no need to walk next_url one page at
// a time.
//
// The merge stops at the first page without a forward next_url and ignores every
// later slot, including its error. Offsets past the end of results (or past Pixiv's
// offset ceiling) may fail rather than return empty, and that must not sink a window
// whose earlier pages hold the real tail. An error before the tail is returned
// instead of a short window: the client pages by a fixed offset stride, so a partial
// window would silently skip offsets on the next page.
//
// The returned next offset is base + pages*30, or nil once the tail is reached.
func (h *APIHandler) fetchIllustWindow(ctx context.Context, params SearchIllustsParams, upstreamSort pixivgo.Sort, base, pages, concurrency int) ([]pixivgo.IllustrationInfo, *int64, error) {
	offsetOf := func(i int) int { return base + i*upstreamSearchPageSize }
	slots := h.fetchSlots(ctx, pages, concurrency, func(c *pixivgo.Client, i int) (*pixivgo.SearchIllustrations, error) {
		return c.SearchIllust(ctx, searchIllustParams(params, params.Word, upstreamSort, offsetOf(i)))
	})

	set := newIllustSet(pages)
	for i, s := range slots {
		if s.err != nil {
			return nil, nil, s.err
		}
		for _, il := range s.resp.Illusts {
			set.add(il)
		}
		if !s.hasNext(offsetOf(i)) {
			return set.all, nil, nil
		}
	}
	next := int64(offsetOf(pages))
	return set.all, &next, nil
}

// fetchPopular gathers one window of popular works for any account. Its sources
// form one endless row of upstream pages: Pixiv's popular preview first, then the
// query narrowed by each of popularTags in turn, going one page deeper every round.
// Each window takes the next `pages` of them, so windows never fetch the same page
// twice. It takes at least four (the preview and every tag): with fewer, a window
// could miss a tag and not know whether that tag has more.
//
// Each tag's results end on their own. Past its end a tag is ignored, as in
// fetchIllustWindow; a tag that ended in an earlier window may answer a deeper
// offset with a 400. Any other error fails the window.
//
// base counts in the shared client stride (pages*30), as does the returned next
// offset, which is nil once every tag has ended.
func (h *APIHandler) fetchPopular(ctx context.Context, params SearchIllustsParams, base, pages, concurrency int) ([]pixivgo.IllustrationInfo, *int64, error) {
	stride := pages * upstreamSearchPageSize
	window := base / stride
	size := max(pages, 1+len(popularTags))
	first := window * size
	// Source 0 is the preview; source n >= 1 is a tag at an upstream offset.
	tagSource := func(n int) (tag, offset int) {
		return (n - 1) % len(popularTags), (n - 1) / len(popularTags) * upstreamSearchPageSize
	}

	slots := h.fetchSlots(ctx, size, concurrency, func(c *pixivgo.Client, i int) (*pixivgo.SearchIllustrations, error) {
		if first+i == 0 {
			return c.SearchPopularPreviewIllust(ctx, popularPreviewParams(params))
		}
		tag, offset := tagSource(first + i)
		return c.SearchIllust(ctx, searchIllustParams(params, params.Word+" "+popularTags[tag], pixivgo.SortDateDesc, offset))
	})

	set := newIllustSet(size)
	var ended [len(popularTags)]bool
	for i, s := range slots {
		if first+i == 0 {
			if s.err != nil {
				return nil, nil, s.err
			}
			for _, il := range s.resp.Illusts {
				set.add(il)
			}
			continue
		}
		tag, offset := tagSource(first + i)
		if ended[tag] {
			continue
		}
		if s.err != nil {
			if offset > 0 && isUpstreamBadRequest(s.err) {
				ended[tag] = true
				continue
			}
			return nil, nil, s.err
		}
		for _, il := range s.resp.Illusts {
			if il.TotalBookmarks >= popularMinBookmarks {
				set.add(il)
			}
		}
		ended[tag] = !s.hasNext(offset)
	}
	if !slices.Contains(ended[:], false) {
		return set.all, nil, nil
	}
	next := int64((window + 1) * stride)
	return set.all, &next, nil
}

func isUpstreamBadRequest(err error) bool {
	pe, ok := errors.AsType[*pixivgo.PixivError](err)
	return ok && pe.StatusCode == http.StatusBadRequest
}

func (h *APIHandler) SearchUsers(w http.ResponseWriter, r *http.Request, params SearchUsersParams) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	resp, err := pixiv.Call(r.Context(), h.svc, func(c *pixivgo.Client) (*pixivgo.UserListResponse, error) {
		return c.SearchUser(r.Context(), pixivgo.SearchUserParams{
			Word:     params.Word,
			Sort:     pixivgo.Sort(userSearchSort(params.Sort)),
			Duration: durationOpt(params.Duration),
			Filter:   pixivgo.Filter(derefEnum(params.ClientMode)),
			Offset:   i64OptToIntOpt(params.Offset),
		})
	})
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, UserPreviewPage{
		UserPreviews: resp.UserPreviews,
		NextOffset:   pixiv.NextOffset(resp.NextURL),
	})
}

// searchIllustParams maps our query params to pixivgo's for one upstream page. The
// caller supplies what synthetic sorts change: the word, the sort and the offset.
func searchIllustParams(params SearchIllustsParams, word string, sort pixivgo.Sort, offset int) pixivgo.SearchIllustParams {
	return pixivgo.SearchIllustParams{
		Word:         word,
		SearchTarget: pixivgo.SearchTarget(derefEnum(params.SearchTarget)),
		Sort:         sort,
		Duration:     durationOpt(params.Duration),
		StartDate:    params.StartDate,
		EndDate:      params.EndDate,
		Filter:       pixivgo.Filter(derefEnum(params.ClientMode)),
		SearchAIType: excludeAIOpt(params.ExcludeAi),
		Offset:       &offset,
	}
}

func popularPreviewParams(params SearchIllustsParams) pixivgo.SearchPopularPreviewIllustParams {
	return pixivgo.SearchPopularPreviewIllustParams{
		Word:         params.Word,
		SearchTarget: pixivgo.SearchTarget(derefEnum(params.SearchTarget)),
		Duration:     durationOpt(params.Duration),
		StartDate:    params.StartDate,
		EndDate:      params.EndDate,
		Filter:       pixivgo.Filter(derefEnum(params.ClientMode)),
		SearchAIType: excludeAIOpt(params.ExcludeAi),
	}
}

// userSearchSort maps the shared SearchSort to a value valid for user search.
// The synthetic sorts are illust-only (the UI doesn't offer them for users); if one
// slips through, fall back to date_desc so we never hand Pixiv's user-search
// endpoint a token it would reject.
func userSearchSort(p *SearchSort) string {
	sort := derefEnum(p)
	switch SearchSort(sort) {
	case PopularMix, BookmarksDesc, ViewsDesc:
		return string(DateDesc)
	}
	return sort
}

func durationOpt(p *DurationQuery) *pixivgo.Duration {
	if p == nil {
		return nil
	}
	d := pixivgo.Duration(*p)
	return &d
}

func excludeAIOpt(p *ExcludeAiQuery) *int {
	if p == nil || !*p {
		return nil
	}
	v := 1
	return &v
}
