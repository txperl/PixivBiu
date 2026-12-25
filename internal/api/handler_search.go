package api

import (
	"cmp"
	"context"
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

// SearchIllusts serves every illust sort as one window of search.sample.pages
// upstream pages starting at params.Offset, so all sorts share the same page
// density (the client pages by a fixed stride of sample.pages*30). Pixiv-native
// sorts (date_desc / date_asc / popular_desc) keep Pixiv's order. bookmarks_desc /
// views_desc are synthetic: Pixiv's popularity sort is Premium-only, so the window
// is fetched date_desc and ranked locally on counts every account already sees.
// next_offset is the upstream offset where the next window begins, or null at the
// true end of results.
func (h *APIHandler) SearchIllusts(w http.ResponseWriter, r *http.Request, params SearchIllustsParams) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	sort := derefEnum(params.Sort)
	ranked := isRankedSort(sort)
	upstreamSort := pixivgo.Sort(sort)
	if ranked {
		upstreamSort = pixivgo.SortDateDesc
	}

	// Both live via atomic (Manager.Config() is boot-pinned). Clamp concurrency to
	// [1, pages]: a wider limit can't help a window smaller than it.
	pages := max(int(h.searchSamplePages.Load()), 1)
	concurrency := min(max(int(h.searchSampleConcurrency.Load()), 1), pages)
	base := 0
	if params.Offset != nil {
		base = int(*params.Offset)
	}

	illusts, next, err := h.fetchIllustWindow(r.Context(), params, upstreamSort, base, pages, concurrency)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	if ranked {
		field := func(il pixivgo.IllustrationInfo) int { return il.TotalBookmarks }
		if sort == string(ViewsDesc) {
			field = func(il pixivgo.IllustrationInfo) int { return il.TotalView }
		}
		// Stable, so ties keep date order.
		slices.SortStableFunc(illusts, func(a, b pixivgo.IllustrationInfo) int {
			return cmp.Compare(field(b), field(a)) // descending
		})
	}
	writeJSON(w, http.StatusOK, IllustPage{Illusts: illusts, NextOffset: next})
}

// fetchIllustWindow fetches `pages` upstream search pages (sorted by upstreamSort)
// at offsets base, base+30, ... in parallel, bounded by concurrency, and merges
// them in offset order, deduped by illust id. Pixiv search offsets are
// deterministic, so there's no need to walk next_url one page at a time.
//
// An empty page can still point to more results. Stop at the first page without
// a forward next_url and ignore every later slot, including its error.
// Offsets past the end of results (or past Pixiv's offset ceiling) may fail rather
// than return empty, and that must not sink a window whose earlier pages hold the
// real tail. An error before the tail is returned instead of a short window: the
// client pages by a fixed offset stride, so a partial window would silently skip
// offsets on the next page. Because a failing slot may lie past the tail, errors
// don't cancel siblings; the window is small (bounded by search.sample.pages).
//
// The returned next offset is base + pages*30, or nil once the tail is reached.
func (h *APIHandler) fetchIllustWindow(ctx context.Context, params SearchIllustsParams, upstreamSort pixivgo.Sort, base, pages, concurrency int) ([]pixivgo.IllustrationInfo, *int64, error) {
	// Pre-sized slots: each goroutine writes its own index without locking, and
	// the order is preserved for the in-order merge below.
	type slot struct {
		resp *pixivgo.SearchIllustrations
		err  error
	}
	slots := make([]slot, pages)
	var g errgroup.Group
	g.SetLimit(concurrency)
	for i := range pages {
		off := base + i*upstreamSearchPageSize
		g.Go(func() error {
			p := searchIllustParams(params, upstreamSort, &off)
			slots[i].resp, slots[i].err = pixiv.Call(ctx, h.svc, func(c *pixivgo.Client) (*pixivgo.SearchIllustrations, error) {
				return c.SearchIllust(ctx, p)
			})
			return nil
		})
	}
	_ = g.Wait() // goroutines report through their slots

	seen := make(map[int]struct{}, pages*upstreamSearchPageSize)
	all := make([]pixivgo.IllustrationInfo, 0, pages*upstreamSearchPageSize)
	for i, s := range slots {
		if s.err != nil {
			return nil, nil, s.err
		}
		for _, il := range s.resp.Illusts {
			id := il.ID.Int()
			if _, dup := seen[id]; dup {
				continue
			}
			seen[id] = struct{}{}
			all = append(all, il)
		}
		offset := int64(base + i*upstreamSearchPageSize)
		if next := pixiv.NextOffset(s.resp.NextURL); next == nil || *next <= offset {
			return all, nil, nil
		}
	}
	next := int64(base + pages*upstreamSearchPageSize)
	return all, &next, nil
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

// isRankedSort reports whether s is one of the synthetic local-ranking sorts
// (bookmarks_desc / views_desc) the server fulfills by ranking a
// date_desc window locally, rather than forwarding the sort to Pixiv.
func isRankedSort(s string) bool {
	return s == string(BookmarksDesc) || s == string(ViewsDesc)
}

// searchIllustParams maps our query params to pixivgo's. The caller supplies the
// upstream sort (the requested one, or date_desc for ranked sorts) and the offset
// of one upstream page within the window.
func searchIllustParams(params SearchIllustsParams, sort pixivgo.Sort, offset *int) pixivgo.SearchIllustParams {
	return pixivgo.SearchIllustParams{
		Word:         params.Word,
		SearchTarget: pixivgo.SearchTarget(derefEnum(params.SearchTarget)),
		Sort:         sort,
		Duration:     durationOpt(params.Duration),
		StartDate:    params.StartDate,
		EndDate:      params.EndDate,
		Filter:       pixivgo.Filter(derefEnum(params.ClientMode)),
		SearchAIType: excludeAIOpt(params.ExcludeAi),
		Offset:       offset,
	}
}

// userSearchSort maps the shared SearchSort to a value valid for user search.
// bookmarks_desc/views_desc are illust-only synthetic sorts (the UI doesn't
// offer them for users); if one slips through, fall back to date_desc so we
// never hand Pixiv's user-search endpoint a token it would reject.
func userSearchSort(p *SearchSort) string {
	sort := derefEnum(p)
	if isRankedSort(sort) {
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
