package download

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/txperl/pixivgo"
)

func strPtr(s string) *string { return &s }

func TestHas_IgnoresFailedAndCancelled(t *testing.T) {
	m := newTestManager(t)
	for i, st := range []Status{StatusQueued, StatusRunning, StatusCompleted, StatusFailed, StatusCancelled} {
		id := fmt.Sprintf("job_%d", i)
		m.jobs[id] = &Job{ID: id, IllustID: int64(i + 1), Status: st}
	}
	for id, want := range map[int64]bool{1: true, 2: true, 3: true, 4: false, 5: false, 6: false} {
		if got := m.Has(id); got != want {
			t.Errorf("Has(%d) = %v, want %v", id, got, want)
		}
	}
}

func TestHasOriginals(t *testing.T) {
	page := func(u *string) pixivgo.MetaPage {
		var p pixivgo.MetaPage
		p.ImageUrls.Original = u
		return p
	}
	for name, tc := range map[string]struct {
		info pixivgo.IllustrationInfo
		want bool
	}{
		"single": {pixivgo.IllustrationInfo{Type: "illust", PageCount: 1,
			MetaSinglePage: pixivgo.MetaSinglePage{OriginalImageURL: strPtr("u")}}, true},
		"single without original": {pixivgo.IllustrationInfo{Type: "illust", PageCount: 1}, false},
		"multi": {pixivgo.IllustrationInfo{Type: "manga", PageCount: 2,
			MetaPages: []pixivgo.MetaPage{page(strPtr("a")), page(strPtr("b"))}}, true},
		"multi missing pages": {pixivgo.IllustrationInfo{Type: "manga", PageCount: 2,
			MetaPages: []pixivgo.MetaPage{page(strPtr("a"))}}, false},
		"multi missing original": {pixivgo.IllustrationInfo{Type: "manga", PageCount: 2,
			MetaPages: []pixivgo.MetaPage{page(strPtr("a")), page(nil)}}, false},
		"ugoira": {pixivgo.IllustrationInfo{Type: "ugoira", PageCount: 1}, true},
	} {
		if got := hasOriginals(tc.info); got != tc.want {
			t.Errorf("%s: got %v, want %v", name, got, tc.want)
		}
	}
}

// The manager in this test has no Pixiv service: reaching the detail request
// would panic, so passing proves the list entry alone was enough.
func TestSubmitIllust_UsesListEntry(t *testing.T) {
	m := newTestManager(t)
	ctx, cancel := context.WithCancel(context.Background())
	m.ctx, m.stopFn = ctx, cancel
	t.Cleanup(m.Shutdown)

	job, err := m.SubmitIllust(ctx, pixivgo.IllustrationInfo{
		ID: 42, Type: "illust", Title: "t", PageCount: 1,
		MetaSinglePage: pixivgo.MetaSinglePage{OriginalImageURL: strPtr("https://i.pximg.net/a/42_p0.png")},
	})
	if err != nil {
		t.Fatal(err)
	}
	if job.IllustID != 42 || len(job.Tasks) != 1 || filepath.Base(job.Tasks[0].FilePath) != "42.png" {
		t.Fatalf("unexpected job: %+v", job)
	}
	if !m.Has(42) {
		t.Fatal("submitted work not reported by Has")
	}
}

func TestSubmitIllust_ConcurrentSubmissions(t *testing.T) {
	m := newTestManager(t)
	m.ctx, m.stopFn = context.WithCancel(t.Context())
	t.Cleanup(m.Shutdown)
	info := pixivgo.IllustrationInfo{
		ID: 42, Type: "illust", PageCount: 1,
		MetaSinglePage: pixivgo.MetaSinglePage{OriginalImageURL: strPtr("https://i.pximg.net/a/42_p0.png")},
	}
	results := make(chan error, 8)
	for range cap(results) {
		go func() {
			_, err := m.SubmitIllust(m.ctx, info)
			results <- err
		}()
	}
	submitted := 0
	for range cap(results) {
		if err := <-results; err == nil {
			submitted++
		} else if !errors.Is(err, ErrAlreadySubmitted) {
			t.Errorf("submit: %v", err)
		}
	}
	if submitted != 1 || len(m.List()) != 1 {
		t.Fatalf("submitted %d, jobs %d", submitted, len(m.List()))
	}
}

// BenchmarkPersist measures one full index write; every job state change does
// at least one, so this bounds how large the history can grow comfortably.
func BenchmarkPersist(b *testing.B) {
	for _, n := range []int{1_000, 10_000} {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			jobs := make(map[string]*Job, n)
			now := time.Now().UTC()
			for i := range n {
				id := fmt.Sprintf("job_%016d", i)
				jobs[id] = &Job{
					ID: id, IllustID: int64(100_000_000 + i), IllustType: IllustTypeIllust,
					Title: "a typical artwork title", PreviewURL: "https://i.pximg.net/c/360x360_70/img-master/img/2026/12/01/00/00/00/100000000_p0_square1200.jpg",
					Status: StatusCompleted, CreatedAt: now, UpdatedAt: now,
					Tasks: []*Task{{
						ID: "tsk_" + id, JobID: id, Status: StatusCompleted, SizeBytes: 1 << 20, DownloadedBytes: 1 << 20,
						URL:       "https://i.pximg.net/img-original/img/2026/12/01/00/00/00/100000000_p0.png",
						FilePath:  "/Users/someone/Downloads/PixivBiu/100000000_a typical artwork title.png",
						StartedAt: now, FinishedAt: now, WroteFile: true,
					}},
				}
			}
			m := &Manager{jobs: jobs, store: NewStore(filepath.Join(b.TempDir(), "downloads.json"))}
			for b.Loop() {
				if err := m.persist(); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
