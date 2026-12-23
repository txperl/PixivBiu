package schedule

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/txperl/pixivgo"

	"github.com/txperl/PixivBiu/internal/download"
)

const pageSize = 30

type bookmark struct{ id, work int64 }

// fakePixiv serves lists held newest first, paged like Pixiv.
type fakePixiv struct {
	mu             sync.Mutex
	account        int64
	lists          map[string][]int64 // by list name
	bookmarks      []bookmark
	lastBookmarkID int64
	hidden         map[int64]bool
	published      map[int64]string
	calls          int
	fail           func(call int) error
	onList         func()
}

func (f *fakePixiv) Account() int64 {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.account
}

func (f *fakePixiv) setAccount(id int64) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.account = id
}

func (f *fakePixiv) User(context.Context, int64) (string, string, error) {
	return "artist", "avatar", nil
}

func (f *fakePixiv) List(ctx context.Context, _ int64, src Source, list string, cursor *int64) (Page, error) {
	if f.onList != nil {
		f.onList()
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls++
	if f.fail != nil {
		if err := f.fail(f.calls); err != nil {
			return Page{}, err
		}
	}
	if err := ctx.Err(); err != nil {
		return Page{}, err
	}
	var page Page
	if src.Type == SourceBookmarks {
		for i, b := range f.bookmarks {
			if cursor != nil && b.id > *cursor {
				continue
			}
			if len(page.Illusts) == pageSize {
				next := f.bookmarks[i].id
				page.Next = &next
				break
			}
			page.Illusts = append(page.Illusts, f.work(b.work))
		}
		return page, nil
	}
	ids, start := f.lists[list], 0
	if cursor != nil {
		start = min(int(*cursor), len(ids))
	}
	end := min(start+pageSize, len(ids))
	for _, id := range ids[start:end] {
		page.Illusts = append(page.Illusts, f.work(id))
	}
	if end < len(ids) {
		next := int64(end)
		page.Next = &next
	}
	return page, nil
}

func (f *fakePixiv) work(id int64) pixivgo.IllustrationInfo {
	return pixivgo.IllustrationInfo{ID: pixivgo.FlexInt(id), Type: "illust", Visible: !f.hidden[id], CreateDate: f.published[id]}
}

// post puts works on top of a list, as if published in this order.
func (f *fakePixiv) post(list string, ids ...int64) {
	for _, id := range ids {
		f.lists[list] = slices.Insert(f.lists[list], 0, id)
	}
}

func (f *fakePixiv) bookmark(works ...int64) {
	for _, w := range works {
		// Removing the newest bookmarks must not recycle their cursors.
		f.lastBookmarkID += 3
		f.bookmarks = slices.Insert(f.bookmarks, 0, bookmark{f.lastBookmarkID, w})
	}
}

type fakeDownloads struct {
	mu      sync.Mutex
	history map[int64]bool
	got     []int64
	active  int
	fail    func(id int64) error
}

func (d *fakeDownloads) Has(id int64) bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.history[id]
}

func (d *fakeDownloads) SubmitIllust(_ context.Context, il pixivgo.IllustrationInfo) (*download.Job, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	id := int64(il.ID)
	if d.fail != nil {
		if err := d.fail(id); err != nil {
			return nil, err
		}
	}
	d.got = append(d.got, id)
	d.history[id] = true
	return &download.Job{IllustID: id, Title: "work"}, nil
}

func (d *fakeDownloads) Counts() (int, int) {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.active, 0
}

func (d *fakeDownloads) take() []int64 {
	d.mu.Lock()
	defer d.mu.Unlock()
	got := d.got
	d.got = nil
	return got
}

type nopPublisher struct{}

func (nopPublisher) Publish(string, string, any) {}

type fixture struct {
	*Manager
	t    *testing.T
	px   *fakePixiv
	dl   *fakeDownloads
	path string
	time time.Time
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{
		t:    t,
		px:   &fakePixiv{account: 1, lists: map[string][]int64{}, hidden: map[int64]bool{}},
		dl:   &fakeDownloads{history: map[int64]bool{}},
		path: filepath.Join(t.TempDir(), "schedules.json"),
		time: time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC),
	}
	f.reopen()
	return f
}

// reopen builds a new manager from the saved file, like an app restart.
func (f *fixture) reopen() {
	f.t.Helper()
	m, err := NewManager(f.px, f.dl, nopPublisher{}, NewStore(f.path), slog.New(slog.DiscardHandler))
	if err != nil {
		f.t.Fatal(err)
	}
	m.gap, m.loc, m.now = 0, time.UTC, func() time.Time { return f.time }
	f.Manager = m
}

func (f *fixture) create(src Source, existing bool) View {
	f.t.Helper()
	v, err := f.Create(context.Background(), src, Trigger{Every: "6h"}, existing)
	if err != nil {
		f.t.Fatal(err)
	}
	return v
}

// pass moves the clock and runs what is due.
func (f *fixture) pass(d time.Duration) []int64 {
	f.time = f.time.Add(d)
	f.runDue(context.Background())
	return f.dl.take()
}

func (f *fixture) want(got []int64, want ...int64) {
	f.t.Helper()
	if !slices.Equal(got, want) {
		f.t.Fatalf("queued %v, want %v", got, want)
	}
}

func seq(from, to int64) []int64 {
	var out []int64
	for i := from; i <= to; i++ {
		out = append(out, i)
	}
	return out
}

var (
	following = Source{Type: SourceFollowing, Restrict: pixivgo.RestrictPublic}
	bookmarks = Source{Type: SourceBookmarks, Restrict: pixivgo.RestrictPublic}
)

func TestFollowing_OnlyNewWorks(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", seq(100, 200)...)
	f.create(following, false)
	f.want(f.pass(0))

	// More than one page of new works, oldest first; an old one disappears,
	// and a newly followed artist brings in older works.
	f.px.lists["following"] = slices.DeleteFunc(f.px.lists["following"], func(id int64) bool { return id == 200 })
	f.px.lists["following"] = append(f.px.lists["following"], 50, 40)
	f.px.post("following", seq(201, 270)...)
	f.want(f.pass(6*time.Hour), seq(201, 270)...)
	f.want(f.pass(6 * time.Hour))
}

func TestFollowing_IncludeExisting(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", seq(1, 100)...)
	f.create(following, true)
	f.want(f.pass(0), seq(1, 100)...)
	f.want(f.pass(6 * time.Hour))
}

func TestFirstScanAfterFailureUsesCreationTime(t *testing.T) {
	for _, src := range []Source{following, {Type: SourceUser, UserID: 7}} {
		t.Run(string(src.Type), func(t *testing.T) {
			f := newFixture(t)
			list := src.lists()[0]
			f.px.post(list, 1, 2)
			v := f.create(src, false)
			f.px.fail = func(int) error { return &pixivgo.PixivError{StatusCode: 429} }
			f.want(f.pass(0))
			f.reopen()
			f.px.fail = nil
			f.px.post(list, seq(3, 40)...)
			f.px.published = map[int64]string{1: "invalid", 2: v.CreatedAt.Format(time.RFC3339)}
			published := v.CreatedAt.Add(time.Minute).In(time.FixedZone("JST", 9*3600)).Format(time.RFC3339)
			for id := int64(3); id <= 40; id++ {
				f.px.published[id] = published
			}
			f.want(f.pass(firstRetry), seq(3, 40)...)
			f.want(f.pass(6 * time.Hour))
		})
	}
}

func TestFollowing_EndsWherePixivRefusesDeeperOffsets(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", seq(1, 100)...)
	f.px.fail = func(call int) error {
		if call == 3 {
			return &pixivgo.PixivError{StatusCode: http.StatusBadRequest}
		}
		return nil
	}
	f.create(following, true)
	f.want(f.pass(0), seq(41, 100)...)
	if v := f.List()[0]; v.LastRun.Error != "" {
		t.Fatalf("run failed: %+v", v.LastRun)
	}
}

func TestUser_MarksEachListOnItsOwn(t *testing.T) {
	f := newFixture(t)
	f.px.post("illust", 10, 20)
	f.create(Source{Type: SourceUser, UserID: 7}, false)
	f.want(f.pass(0))
	// The manga is older than the newest illust seen, but new to its list.
	f.px.post("manga", 15)
	f.px.post("illust", 30)
	if got := f.pass(6 * time.Hour); len(got) != 2 || !slices.Contains(got, 15) || !slices.Contains(got, 30) {
		t.Fatalf("queued %v, want 15 and 30", got)
	}
	if src := f.List()[0].Source; src.UserName != "artist" || src.UserAvatar != "avatar" {
		t.Fatalf("artist not kept: %+v", src)
	}
}

func TestBookmarks_OnlyNewOnes(t *testing.T) {
	f := newFixture(t)
	// Work ids say nothing about bookmark order.
	f.px.bookmark(seq(500, 700)...)
	f.create(bookmarks, false)
	f.want(f.pass(0))

	f.px.bookmark(3, 900, 2)
	f.want(f.pass(6*time.Hour), 3, 900, 2)
	f.want(f.pass(6 * time.Hour))
}

func TestBookmarks_RemovalDoesNotSurfaceOldOnes(t *testing.T) {
	f := newFixture(t)
	f.px.bookmark(seq(500, 700)...)
	f.create(bookmarks, false)
	f.want(f.pass(0))

	f.px.bookmarks = f.px.bookmarks[12:]
	f.want(f.pass(6 * time.Hour))
	f.px.bookmarks = f.px.bookmarks[5:]
	f.px.bookmark(1)
	f.want(f.pass(6*time.Hour), 1)

	// The new first page can be wholly outside the old first two pages.
	f.px.bookmarks = f.px.bookmarks[31:]
	f.want(f.pass(6 * time.Hour))
	f.px.bookmarks = f.px.bookmarks[100:]
	f.px.bookmark(seq(20, 55)...)
	f.want(f.pass(6*time.Hour), seq(20, 55)...)
	f.px.bookmarks = f.px.bookmarks[70:]
	f.px.bookmark(5)
	f.want(f.pass(6*time.Hour), 5)
}

func TestBookmarks_BoundaryFetchFailureKeepsMark(t *testing.T) {
	f := newFixture(t)
	f.px.bookmark(seq(1, 100)...)
	f.create(bookmarks, false)
	f.pass(0)
	f.px.bookmarks = f.px.bookmarks[90:]
	f.px.bookmark(101)
	f.px.calls = 0
	f.px.fail = func(call int) error {
		if call == 2 {
			return errors.New("old cursor unavailable")
		}
		return nil
	}
	f.want(f.pass(6 * time.Hour))
	if f.List()[0].LastRun.Error == "" {
		t.Fatal("missing boundary error")
	}
	f.px.fail = nil
	f.reopen()
	f.want(f.pass(firstRetry), 101)
}

func TestBookmarks_ManyNewAcrossPages(t *testing.T) {
	for _, before := range []int64{0, 10, 45, 200} {
		f := newFixture(t)
		f.px.bookmark(seq(1, before)...)
		f.create(bookmarks, false)
		f.want(f.pass(0))
		f.px.bookmark(seq(1001, 1075)...)
		f.want(f.pass(6*time.Hour), seq(1001, 1075)...)
		f.want(f.pass(6 * time.Hour))
	}
}

func TestBookmarks_IncludeExisting(t *testing.T) {
	f := newFixture(t)
	f.px.bookmark(seq(1, 95)...)
	f.px.hidden[50] = true
	f.create(bookmarks, true)
	f.want(f.pass(0), slices.DeleteFunc(seq(1, 95), func(id int64) bool { return id == 50 })...)
}

func TestRanking_TakesTheTopEveryRun(t *testing.T) {
	f := newFixture(t)
	f.px.lists["ranking"] = seq(1, 100)
	f.create(Source{Type: SourceRanking, Mode: pixivgo.ModeDay, Limit: 50}, false)
	f.want(f.pass(0), seq(1, 50)...)
	f.px.lists["ranking"] = append([]int64{200, 49, 201}, seq(1, 100)...)
	f.want(f.pass(6*time.Hour), 200, 201)
}

func TestInterruptedRunIsFinishedLater(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", seq(1, 80)...)
	f.dl.fail = func(id int64) error {
		if id == 41 {
			return &pixivgo.PixivError{StatusCode: http.StatusForbidden, Body: `{"error":{"message":"Rate Limit"}}`}
		}
		return nil
	}
	f.create(following, true)
	f.want(f.pass(0), seq(1, 40)...)
	v := f.List()[0]
	if v.LastRun.Error != ReasonRateLimited || v.LastRun.Queued != 40 || v.NextRunAt.Sub(f.time) != firstRetry {
		t.Fatalf("unexpected result: %+v, next %v", v.LastRun, v.NextRunAt)
	}

	// Restarted, and the download history was cleared in the meantime.
	f.dl.fail = nil
	f.dl.history = map[int64]bool{}
	f.px.post("following", 81)
	f.reopen()
	f.want(f.pass(10 * time.Minute))
	f.want(f.pass(5*time.Minute), seq(41, 81)...)
	if v := f.List()[0]; v.Failures != 0 || v.LastRun.Error != "" || len(v.Recent) != recentLimit || v.Recent[0].IllustID != 81 {
		t.Fatalf("unexpected task: %+v", v)
	}
}

func TestListFailureKeepsMarks(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", seq(1, 40)...)
	f.create(following, false)
	f.want(f.pass(0))
	f.px.post("following", seq(41, 90)...)
	f.px.fail = func(int) error { return errors.New("boom") }
	f.want(f.pass(6 * time.Hour))
	if v := f.List()[0]; v.LastRun.Error != ReasonInternal {
		t.Fatalf("unexpected result: %+v", v.LastRun)
	}
	f.px.fail = nil
	f.want(f.pass(firstRetry), seq(41, 90)...)
}

func TestUnavailableWorkIsSkipped(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", 1, 2, 3)
	f.dl.fail = func(id int64) error {
		switch id {
		case 1:
			return download.ErrInvalidIllust
		case 2:
			return &pixivgo.PixivError{StatusCode: http.StatusNotFound}
		}
		return nil
	}
	f.create(following, true)
	f.want(f.pass(0), 3)
	if v := f.List()[0]; v.LastRun.Error != "" {
		t.Fatalf("run failed: %+v", v.LastRun)
	}
}

func TestTasksShareTheArchive(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", 1, 2)
	f.create(following, true)
	f.want(f.pass(0), 1, 2)
	f.dl.history = map[int64]bool{4: true} // downloaded by hand
	f.px.bookmark(2, 3, 4)
	v := f.create(bookmarks, true)
	f.want(f.pass(0), 3)

	// A deleted task leaves the archive: making it again queues nothing.
	if err := f.Delete(v.ID); err != nil {
		t.Fatal(err)
	}
	f.dl.history = map[int64]bool{}
	f.reopen()
	f.create(bookmarks, true)
	f.want(f.pass(0))
}

func TestMissedRunsCollapseIntoOne(t *testing.T) {
	f := newFixture(t)
	f.create(following, false)
	f.pass(0)
	f.px.calls = 0
	f.reopen()
	f.pass(10 * 24 * time.Hour)
	f.pass(0)
	if f.px.calls != 1 {
		t.Fatalf("%d list requests, want 1", f.px.calls)
	}
}

func TestAccountsAreSeparate(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", 1)
	v := f.create(following, true)
	for _, other := range []int64{0, 2} {
		f.px.account = other
		f.want(f.pass(24 * time.Hour))
		if len(f.List()) != 0 {
			t.Fatal("another account's task listed")
		}
		if err := f.Run(v.ID); !errors.Is(err, ErrNotFound) {
			t.Fatalf("Run: %v", err)
		}
		if err := f.Delete(v.ID); !errors.Is(err, ErrNotFound) {
			t.Fatalf("Delete: %v", err)
		}
	}
	f.create(following, false) // not a duplicate for account 2
	f.px.account = 1
	f.want(f.pass(0), 1)
}

func TestAccountChangeStopsTheRun(t *testing.T) {
	f := newFixture(t)
	f.px.post("following", 1, 2)
	f.create(following, true)
	f.px.onList = func() { f.px.setAccount(2) }
	f.want(f.pass(0))
	f.px.onList = nil
	f.px.setAccount(1)
	if v := f.List()[0]; v.LastRun != nil {
		t.Fatalf("interrupted run recorded: %+v", v.LastRun)
	}
	f.want(f.pass(0), 1, 2)
}

func TestCreate_RejectsDuplicatesAndBadInput(t *testing.T) {
	f := newFixture(t)
	f.create(Source{Type: SourceUser, UserID: 7}, false)
	ctx, daily := context.Background(), Trigger{"day", "03:00"}
	if _, err := f.Create(ctx, Source{Type: SourceUser, UserID: 7}, daily, false); !errors.Is(err, ErrDuplicate) {
		t.Errorf("got %v, want ErrDuplicate", err)
	}
	if _, err := f.Create(ctx, Source{Type: SourceUser, UserID: 8}, daily, false); err != nil {
		t.Error(err)
	}
	if _, err := f.Create(ctx, following, Trigger{Every: "day"}, false); err == nil {
		t.Error("accepted a daily trigger without a time")
	}
}

func TestDisabledTaskRunsOnlyWhenAsked(t *testing.T) {
	f := newFixture(t)
	v := f.create(following, true)
	off := false
	if _, err := f.Update(v.ID, nil, &off); err != nil {
		t.Fatal(err)
	}
	f.px.post("following", 1)
	f.want(f.pass(24 * time.Hour))
	if v := f.List()[0]; v.State != StateIdle || v.NextRunAt != nil {
		t.Fatalf("disabled task: %+v", v)
	}
	if err := f.Run(v.ID); err != nil {
		t.Fatal(err)
	}
	if err := f.Run(v.ID); !errors.Is(err, ErrBusy) {
		t.Fatalf("second Run: %v", err)
	}
	f.want(f.pass(0), 1)
}

func TestRun_WaitsForTheDownloadQueue(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFixture(t)
		f.px.post("following", 1)
		f.dl.active = maxActiveJobs
		f.create(following, true)
		f.Start(t.Context())
		time.Sleep(10 * time.Second)
		synctest.Wait()
		if v := f.List()[0]; v.State != StateRunning {
			t.Fatalf("state %s, want running", v.State)
		}
		f.want(f.dl.take())
		f.dl.mu.Lock()
		f.dl.active = 0
		f.dl.mu.Unlock()
		time.Sleep(capacityInterval)
		synctest.Wait()
		f.want(f.dl.take(), 1)
		f.Shutdown()
	})
}

func TestRun_ManualDownloadDuringWait(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFixture(t)
		f.px.post("following", 401)
		f.dl.active = maxActiveJobs
		f.create(following, true)
		f.Start(t.Context())
		defer f.Shutdown()
		synctest.Wait()
		if f.List()[0].State != StateRunning {
			t.Fatal("expected the task to wait for capacity")
		}
		f.dl.mu.Lock()
		f.dl.history[401] = true
		f.dl.active = 0
		f.dl.mu.Unlock()
		time.Sleep(capacityInterval)
		synctest.Wait()
		f.want(f.dl.take())
		if v := f.List()[0]; !f.archived(401) || v.LastRun == nil || v.LastRun.Queued != 0 || len(v.Recent) != 0 {
			t.Fatalf("expected only an archive entry: %+v", v)
		}
	})
}

// A long first run shows how far it is, stops where it is told to, and takes up
// from there.
func TestProgress(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFixture(t)
		f.gap, f.now = requestGap, time.Now
		f.px.post("following", seq(1, 70)...)
		f.dl.fail = func(id int64) error {
			if id == 40 {
				f.dl.active = maxActiveJobs
			}
			return nil
		}
		v := f.create(following, true)
		f.Start(t.Context())
		defer f.Shutdown()

		time.Sleep(requestGap / 2)
		if p := f.List()[0].Progress; p == nil || *p != (Progress{Total: 30}) {
			t.Fatalf("while listing: %+v", p)
		}
		time.Sleep(3 * requestGap)
		synctest.Wait()
		stopped := Progress{Total: 70, Done: 40, Listed: true}
		if v := f.List()[0]; v.State != StateRunning || *v.Progress != stopped || v.Recent[0].IllustID != 40 {
			t.Fatalf("while queueing: %+v, %+v", v.Progress, v)
		}

		set := func(on bool) {
			t.Helper()
			got, err := f.Update(v.ID, nil, &on)
			if err != nil {
				t.Fatal(err)
			}
			if !on && got.State != StateIdle {
				t.Fatalf("pausing answers %s", got.State)
			}
			synctest.Wait()
		}
		set(false)
		if v := f.List()[0]; v.State != StateIdle || *v.Progress != stopped {
			t.Fatalf("paused: %+v, %+v", v.Progress, v)
		}
		f.want(f.dl.take(), seq(1, 40)...)

		f.dl.mu.Lock()
		f.dl.active, f.dl.fail = 0, nil
		f.dl.mu.Unlock()
		set(true)
		if p := f.List()[0].Progress; p == nil || *p != stopped {
			t.Fatalf("listing again hides where it was: %+v", p)
		}
		time.Sleep(3 * requestGap)
		synctest.Wait()
		f.want(f.dl.take(), seq(41, 70)...)
		if v := f.List()[0]; v.Progress != nil || v.LastRun == nil || v.LastRun.Queued != 30 {
			t.Fatalf("finished: %+v", v)
		}
	})
}

// Runs keep to the interval from the first one's start, however late in the
// minute each begins. One that outlasts it is followed by a single run.
func TestIntervalsCountFromTheStart(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFixture(t)
		// A clock a hair slow, so each check comes just short of the interval.
		boot := time.Now()
		f.now = func() time.Time { return time.Now().Add(-time.Since(boot) / 1e6) }
		every := Trigger{Every: "30m"}
		v := f.create(following, false)
		if _, err := f.Update(v.ID, &every, nil); err != nil {
			t.Fatal(err)
		}
		begin := time.Now()
		var mu sync.Mutex
		var starts []time.Duration
		busy := time.Duration(0)
		f.px.fail = func(int) error {
			mu.Lock()
			defer mu.Unlock()
			starts = append(starts, time.Since(begin))
			time.Sleep(time.Second + busy)
			busy = 0
			return nil
		}
		f.Start(t.Context())
		defer f.Shutdown()

		// Look between runs, never at the moment one starts.
		time.Sleep(12*time.Hour + 10*time.Minute)
		synctest.Wait()
		mu.Lock()
		if n := len(starts); n != 25 {
			t.Fatalf("%d runs in 12 hours: %v", n, starts)
		}

		starts, busy = nil, 100*time.Minute
		mu.Unlock()
		time.Sleep(2*time.Hour + 55*time.Minute)
		synctest.Wait()
		mu.Lock()
		defer mu.Unlock()
		// 12:30 until 14:10, once right after it, and then on the half hour again.
		if len(starts) != 3 || starts[1]-starts[0] > 102*time.Minute || starts[2]-starts[1] < 29*time.Minute {
			t.Fatalf("runs around a long one: %v", starts)
		}
	})
}

func TestInterruptions(t *testing.T) {
	off := false
	for name, stop := range map[string]func(f *fixture, id string){
		"disable":  func(f *fixture, id string) { _, _ = f.Update(id, nil, &off) },
		"delete":   func(f *fixture, id string) { _ = f.Delete(id) },
		"shutdown": func(f *fixture, _ string) { f.Shutdown() },
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				f := newFixture(t)
				f.px.post("following", 1)
				f.dl.active = maxActiveJobs
				v := f.create(following, true)
				f.Start(t.Context())
				synctest.Wait()
				stop(f, v.ID)
				synctest.Wait()
				for _, v := range f.List() {
					if v.State == StateRunning || v.LastRun != nil {
						t.Fatalf("still running or recorded: %+v", v)
					}
				}
				f.want(f.dl.take())
				f.Shutdown()
			})
		})
	}
}
