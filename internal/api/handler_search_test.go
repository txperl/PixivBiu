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
	page, ok := s.pages[off]
	s.mu.Unlock()
	if page.status != 0 {
		w.WriteHeader(page.status)
		w.Write([]byte(`{"error":{"message":"offset"}}`))
		return
	}
	if !ok {
		w.Write([]byte(`{"illusts":[]}`))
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

func newSearchTestHandler(t *testing.T, stub *searchStub, pages, concurrency int64) http.Handler {
	t.Helper()
	h := &APIHandler{svc: stubPixivService(t, stub.serve), searchSamplePages: &atomic.Int64{}, searchSampleConcurrency: &atomic.Int64{}}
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
	h := newSearchTestHandler(t, stub, pages, concurrency)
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
