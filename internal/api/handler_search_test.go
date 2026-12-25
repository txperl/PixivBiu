package api

import (
	"cmp"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

// searchPage is one stubbed upstream /v1/search/illust response: works as
// "id:bookmarks" pairs, whether it carries a next_url, or an HTTP error status.
type searchPage struct {
	works   []string
	more    bool
	nextURL string // optional override for malformed or stale continuations
	status  int
}

type searchStub struct {
	mu    sync.Mutex
	calls []string // "sort@offset", in arrival order
	pages map[int]searchPage
}

func (s *searchStub) serve(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	off, _ := strconv.Atoi(q.Get("offset"))
	s.mu.Lock()
	s.calls = append(s.calls, fmt.Sprintf("%s@%d", q.Get("sort"), off))
	page := s.pages[off]
	s.mu.Unlock()
	writeSearchPage(w, page, off)
}

// writeSearchPage answers with page; the zero page is empty with no next_url.
func writeSearchPage(w http.ResponseWriter, page searchPage, off int) {
	if page.status != 0 {
		w.WriteHeader(page.status)
		w.Write([]byte(`{"error":{"message":"offset"}}`))
		return
	}
	illusts := make([]string, 0, len(page.works))
	for _, wk := range page.works {
		id, bm, _ := strings.Cut(wk, ":")
		illusts = append(illusts, fmt.Sprintf(`{"id":%s,"total_bookmarks":%s,"total_view":%s}`, id, bm, id))
	}
	next := "null"
	if page.nextURL != "" {
		next = strconv.Quote(page.nextURL)
	} else if page.more {
		next = fmt.Sprintf(`"https://app-api.pixiv.net/v1/search/illust?offset=%d"`, off+upstreamSearchPageSize)
	}
	fmt.Fprintf(w, `{"illusts":[%s],"next_url":%s}`, strings.Join(illusts, ","), next)
}

// sortedCalls returns the upstream calls ordered by offset (they arrive concurrently).
func (s *searchStub) sortedCalls() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := slices.Clone(s.calls)
	offsetOf := func(c string) int {
		_, off, _ := strings.Cut(c, "@")
		n, _ := strconv.Atoi(off)
		return n
	}
	slices.SortFunc(out, func(a, b string) int { return cmp.Compare(offsetOf(a), offsetOf(b)) })
	return out
}

func newSearchTestHandler(t *testing.T, upstream http.HandlerFunc, pages, concurrency int64) http.Handler {
	t.Helper()
	h := &APIHandler{svc: stubPixivService(t, upstream), searchSamplePages: &atomic.Int64{}, searchSampleConcurrency: &atomic.Int64{}}
	h.searchSamplePages.Store(pages)
	h.searchSampleConcurrency.Store(concurrency)
	return HandlerWithOptions(h, ChiServerOptions{})
}

type searchResult struct {
	status  int
	ids     []int
	next    *int64
	rawBody string
}

func doSearch(t *testing.T, stub *searchStub, pages, concurrency int64, query string) searchResult {
	t.Helper()
	return runSearch(t, stub.serve, pages, concurrency, query)
}

func runSearch(t *testing.T, upstream http.HandlerFunc, pages, concurrency int64, query string) searchResult {
	t.Helper()
	h := newSearchTestHandler(t, upstream, pages, concurrency)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/search/illusts?word=cat"+query, nil))
	res := searchResult{status: w.Code, rawBody: w.Body.String()}
	if w.Code != http.StatusOK {
		return res
	}
	var page struct {
		Illusts []struct {
			ID int `json:"id"`
		} `json:"illusts"`
		NextOffset *int64 `json:"next_offset"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &page); err != nil {
		t.Fatalf("decode %s: %v", w.Body.String(), err)
	}
	for _, il := range page.Illusts {
		res.ids = append(res.ids, il.ID)
	}
	res.next = page.NextOffset
	return res
}

func fullPages(n int, mk func(i int) []string) map[int]searchPage {
	m := make(map[int]searchPage, n)
	for i := range n {
		m[i*upstreamSearchPageSize] = searchPage{works: mk(i), more: true}
	}
	return m
}

func assertIDs(t *testing.T, got, want []int) {
	t.Helper()
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("ids = %v, want %v", got, want)
	}
}

func assertNext(t *testing.T, got *int64, want int64) {
	t.Helper()
	if want < 0 {
		if got != nil {
			t.Fatalf("next_offset = %d, want null", *got)
		}
		return
	}
	if got == nil || *got != want {
		t.Fatalf("next_offset = %v, want %d", got, want)
	}
}

func TestSearchIllustsNativeSortsUseWindow(t *testing.T) {
	for _, sort := range []string{"popular_desc", "date_asc", "date_desc"} {
		t.Run(sort, func(t *testing.T) {
			// Bookmark counts deliberately ascend so a stray local re-rank would show.
			stub := &searchStub{pages: fullPages(10, func(i int) []string {
				return []string{fmt.Sprintf("%d:1", 10*i+1), fmt.Sprintf("%d:2", 10*i+2)}
			})}
			res := doSearch(t, stub, 3, 2, "&sort="+sort+"&offset=60")
			if res.status != http.StatusOK {
				t.Fatalf("status=%d body=%s", res.status, res.rawBody)
			}
			assertIDs(t, res.ids, []int{21, 22, 31, 32, 41, 42})
			assertNext(t, res.next, 150)
			want := []string{sort + "@60", sort + "@90", sort + "@120"}
			if got := stub.sortedCalls(); fmt.Sprint(got) != fmt.Sprint(want) {
				t.Fatalf("upstream calls = %v, want %v", got, want)
			}
		})
	}
}

func TestSearchIllustsRankedSortReRanksDateWindow(t *testing.T) {
	stub := &searchStub{pages: map[int]searchPage{
		0:  {works: []string{"1:5", "2:9", "3:5"}, more: true},
		30: {works: []string{"4:7", "2:9", "5:9"}, more: true}, // 2 duplicates page 0
	}}
	res := doSearch(t, stub, 2, 2, "&sort=bookmarks_desc")
	if res.status != http.StatusOK {
		t.Fatalf("status=%d body=%s", res.status, res.rawBody)
	}
	// Descending by bookmarks; ties keep date (offset) order; duplicate dropped.
	assertIDs(t, res.ids, []int{2, 5, 4, 1, 3})
	assertNext(t, res.next, 60)
	if got := stub.sortedCalls(); fmt.Sprint(got) != fmt.Sprint([]string{"date_desc@0", "date_desc@30"}) {
		t.Fatalf("upstream calls = %v", got)
	}
}

func TestSearchIllustsWindowTail(t *testing.T) {
	t.Run("empty page with continuation keeps later results", func(t *testing.T) {
		stub := &searchStub{pages: map[int]searchPage{
			0:  {works: []string{"1:5"}, more: true},
			30: {more: true},
			60: {works: []string{"2:9"}, more: true},
		}}
		res := doSearch(t, stub, 3, 2, "&sort=popular_desc")
		assertIDs(t, res.ids, []int{1, 2})
		assertNext(t, res.next, 90)
	})
	t.Run("empty page at window boundary keeps next offset", func(t *testing.T) {
		stub := &searchStub{pages: map[int]searchPage{
			60: {works: []string{"3:1"}, more: true},
			90: {more: true},
		}}
		res := doSearch(t, stub, 2, 2, "&sort=bookmarks_desc&offset=60")
		assertIDs(t, res.ids, []int{3})
		assertNext(t, res.next, 120)
	})
	t.Run("empty window can still have a next page", func(t *testing.T) {
		stub := &searchStub{pages: map[int]searchPage{0: {more: true}}}
		res := doSearch(t, stub, 1, 1, "&sort=popular_desc")
		assertIDs(t, res.ids, nil)
		assertNext(t, res.next, 30)
	})
	t.Run("empty page without forward progress ends results", func(t *testing.T) {
		for _, nextURL := range []string{"", "?offset=90", "?offset=60"} {
			stub := &searchStub{pages: map[int]searchPage{
				60:  {works: []string{"1:5"}, more: true},
				90:  {nextURL: nextURL},
				120: {status: http.StatusBadRequest},
			}}
			res := doSearch(t, stub, 3, 2, "&sort=popular_desc&offset=60")
			assertIDs(t, res.ids, []int{1})
			assertNext(t, res.next, -1)
		}
	})
	t.Run("short tail closes paging", func(t *testing.T) {
		stub := &searchStub{pages: map[int]searchPage{
			0:  {works: []string{"1:0"}, more: true},
			30: {works: []string{"2:0"}, more: false},
			60: {works: []string{"3:0"}, more: true}, // past the tail: ignored
		}}
		res := doSearch(t, stub, 3, 1, "&sort=popular_desc")
		assertIDs(t, res.ids, []int{1, 2})
		assertNext(t, res.next, -1)
	})
	t.Run("error past tail is ignored", func(t *testing.T) {
		stub := &searchStub{pages: map[int]searchPage{
			0:  {works: []string{"1:0"}, more: false},
			30: {status: http.StatusBadRequest},
			60: {status: http.StatusBadRequest},
		}}
		res := doSearch(t, stub, 3, 3, "&sort=date_desc")
		if res.status != http.StatusOK {
			t.Fatalf("status=%d body=%s", res.status, res.rawBody)
		}
		assertIDs(t, res.ids, []int{1})
		assertNext(t, res.next, -1)
	})
	t.Run("error before tail fails the window", func(t *testing.T) {
		stub := &searchStub{pages: map[int]searchPage{
			0:  {works: []string{"1:0"}, more: true},
			30: {status: http.StatusBadRequest},
			60: {works: []string{"3:0"}, more: false},
		}}
		res := doSearch(t, stub, 3, 3, "&sort=popular_desc")
		if res.status == http.StatusOK {
			t.Fatalf("expected an error, got 200 body=%s", res.rawBody)
		}
	})
}

func TestSearchIllustsSinglePageWindow(t *testing.T) {
	stub := &searchStub{pages: fullPages(2, func(i int) []string { return []string{fmt.Sprintf("%d:0", i+1)} })}
	// Out-of-range settings clamp to one page and one worker.
	res := doSearch(t, stub, 0, 0, "&sort=popular_desc&offset=30")
	assertIDs(t, res.ids, []int{2})
	assertNext(t, res.next, 60)
	if got := stub.sortedCalls(); fmt.Sprint(got) != fmt.Sprint([]string{"popular_desc@30"}) {
		t.Fatalf("upstream calls = %v", got)
	}
}

// popularStub serves the sources behind sort=popular_mix. Pages are keyed
// "preview" or "<tag>@<offset>"; anything else answers empty, as past the end.
type popularStub struct {
	mu    sync.Mutex
	calls []string
	pages map[string]searchPage
	query map[string]string // query params every call must carry
	t     *testing.T
}

func (s *popularStub) serve(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	for k, want := range s.query {
		if got := q.Get(k); got != want {
			s.t.Errorf("%s: %s = %q, want %q", r.URL.Path, k, got, want)
		}
	}
	off, _ := strconv.Atoi(q.Get("offset"))
	var key string
	switch r.URL.Path {
	case "/v1/search/popular-preview/illust":
		key = "preview"
		if got := q.Get("word"); got != "cat" {
			s.t.Errorf("preview word = %q", got)
		}
	case "/v1/search/illust":
		tag, ok := strings.CutPrefix(q.Get("word"), "cat ")
		if !ok || q.Get("sort") != "date_desc" {
			s.t.Errorf("tag search word = %q sort = %q", q.Get("word"), q.Get("sort"))
		}
		key = fmt.Sprintf("%s@%d", strings.TrimSuffix(tag, "users入り"), off)
	default:
		s.t.Errorf("unexpected path %s", r.URL.Path)
	}
	s.mu.Lock()
	s.calls = append(s.calls, key)
	s.mu.Unlock()
	writeSearchPage(w, s.pages[key], off)
}

func doPopular(t *testing.T, stub *popularStub, pages int64, query string) searchResult {
	t.Helper()
	stub.t = t
	return runSearch(t, stub.serve, pages, 3, "&sort=popular_mix"+query)
}

func assertCalls(t *testing.T, got []string, want ...string) {
	t.Helper()
	got, want = slices.Sorted(slices.Values(got)), slices.Sorted(slices.Values(want))
	if !slices.Equal(got, want) {
		t.Fatalf("upstream calls = %v, want %v", got, want)
	}
}

func TestSearchIllustsPopularSources(t *testing.T) {
	t.Run("windows follow the page setting", func(t *testing.T) {
		stub := &popularStub{}
		doPopular(t, stub, 5, "")
		assertCalls(t, stub.calls, "preview", "10000@0", "5000@0", "1000@0", "10000@30")
		stub = &popularStub{}
		doPopular(t, stub, 5, "&offset=150")
		assertCalls(t, stub.calls, "5000@30", "1000@30", "10000@60", "5000@60", "1000@60")
	})
	t.Run("small settings still cover every source", func(t *testing.T) {
		stub := &popularStub{}
		doPopular(t, stub, 1, "")
		assertCalls(t, stub.calls, "preview", "10000@0", "5000@0", "1000@0")
		stub = &popularStub{}
		doPopular(t, stub, 1, "&offset=30")
		assertCalls(t, stub.calls, "10000@30", "5000@30", "1000@30", "10000@60")
	})
	t.Run("windows neither repeat nor skip a source", func(t *testing.T) {
		for _, pages := range []int64{1, 3, 4, 5, 10} {
			seen := map[string]bool{}
			for window := range int64(6) {
				stub := &popularStub{}
				doPopular(t, stub, pages, fmt.Sprintf("&offset=%d", window*pages*upstreamSearchPageSize))
				if len(stub.calls) != int(max(pages, 4)) {
					t.Fatalf("pages=%d window=%d: %d calls", pages, window, len(stub.calls))
				}
				for _, c := range stub.calls {
					if seen[c] {
						t.Fatalf("pages=%d window=%d repeats %s", pages, window, c)
					}
					seen[c] = true
				}
			}
			for i := range int(max(pages, 4))*6 - 1 {
				key := fmt.Sprintf("%s@%d", []string{"10000", "5000", "1000"}[i%3], i/3*upstreamSearchPageSize)
				if !seen[key] {
					t.Fatalf("pages=%d skipped %s", pages, key)
				}
			}
		}
	})
	t.Run("filters reach every source", func(t *testing.T) {
		stub := &popularStub{query: map[string]string{
			"search_target": "exact_match_for_tags", "start_date": "2026-01-01", "end_date": "2026-02-01",
			"duration": "within_last_week", "search_ai_type": "1", "filter": "for_ios",
		}}
		doPopular(t, stub, 5, "&search_target=exact_match_for_tags&start_date=2026-01-01&end_date=2026-02-01&duration=within_last_week&exclude_ai=true")
		if len(stub.calls) != 5 {
			t.Fatalf("calls = %v", stub.calls)
		}
	})
}

func TestSearchIllustsPopularMerge(t *testing.T) {
	stub := &popularStub{pages: map[string]searchPage{
		"preview": {works: []string{"1:20", "2:9000"}}, // the preview has no minimum
		"10000@0": {works: []string{"3:12000", "2:9000", "4:999"}},
		"5000@0":  {works: []string{"5:1000", "6:9000"}},
		"1000@0":  {works: []string{"3:12000", "7:3"}},
	}}
	res := doPopular(t, stub, 5, "")
	// Ranked by bookmarks, ties in source order; duplicates and mislabelled works dropped.
	assertIDs(t, res.ids, []int{3, 2, 6, 5, 1})
	assertNext(t, res.next, -1)
}

func TestSearchIllustsPopularPaging(t *testing.T) {
	t.Run("one tag with more keeps paging", func(t *testing.T) {
		stub := &popularStub{pages: map[string]searchPage{"1000@0": {works: []string{"1:5"}, more: true}}}
		res := doPopular(t, stub, 5, "")
		assertIDs(t, res.ids, nil) // all mislabelled, yet more may follow
		assertNext(t, res.next, 150)
	})
	t.Run("next offset uses the client stride below the minimum window", func(t *testing.T) {
		stub := &popularStub{pages: map[string]searchPage{"5000@30": {more: true}}}
		assertNext(t, doPopular(t, stub, 2, "&offset=60").next, 120)
	})
	t.Run("nothing past a tag's end counts", func(t *testing.T) {
		stub := &popularStub{pages: map[string]searchPage{
			"10000@0":  {works: []string{"1:20000"}},
			"10000@30": {status: http.StatusBadGateway},
		}}
		res := doPopular(t, stub, 5, "")
		if res.status != http.StatusOK {
			t.Fatalf("status=%d body=%s", res.status, res.rawBody)
		}
		assertIDs(t, res.ids, []int{1})
		assertNext(t, res.next, -1)
	})
	t.Run("a deeper 400 ends only its tag", func(t *testing.T) {
		stub := &popularStub{pages: map[string]searchPage{
			"5000@30": {status: http.StatusBadRequest},
			"5000@60": {works: []string{"9:9999"}, more: true},
			"1000@30": {works: []string{"1:2000"}, more: true},
			"1000@60": {works: []string{"2:3000"}, more: true},
		}}
		res := doPopular(t, stub, 5, "&offset=150")
		assertIDs(t, res.ids, []int{2, 1})
		assertNext(t, res.next, 300)
	})
	t.Run("other errors fail the window", func(t *testing.T) {
		for key, status := range map[string]int{
			"preview": http.StatusBadRequest,
			"1000@0":  http.StatusBadRequest,
			"5000@0":  http.StatusForbidden,
		} {
			stub := &popularStub{pages: map[string]searchPage{key: {status: status}}}
			if res := doPopular(t, stub, 5, ""); res.status == http.StatusOK {
				t.Fatalf("%s: expected an error, got 200 body=%s", key, res.rawBody)
			}
		}
		stub := &popularStub{pages: map[string]searchPage{"5000@30": {status: http.StatusForbidden}}}
		if res := doPopular(t, stub, 5, "&offset=150"); res.status == http.StatusOK {
			t.Fatalf("expected an error, got 200 body=%s", res.rawBody)
		}
	})
}

func TestUserSearchSortDropsSyntheticSorts(t *testing.T) {
	for _, sort := range []SearchSort{PopularMix, BookmarksDesc, ViewsDesc} {
		if got := userSearchSort(&sort); got != string(DateDesc) {
			t.Errorf("userSearchSort(%s) = %s", sort, got)
		}
	}
	native := PopularDesc
	if got := userSearchSort(&native); got != string(PopularDesc) {
		t.Errorf("userSearchSort(%s) = %s", native, got)
	}
}
