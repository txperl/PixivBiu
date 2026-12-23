package schedule

import (
	"context"
	"crypto/rand"
	"errors"
	"log/slog"
	"maps"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/txperl/pixivgo"

	"github.com/txperl/PixivBiu/internal/download"
	"github.com/txperl/PixivBiu/internal/inbox"
	"github.com/txperl/PixivBiu/internal/pixiv"
)

// TopicSchedule and TypeChanged name the one event tasks publish. It carries
// no data: clients refetch the list.
const (
	TopicSchedule = "schedule"
	TypeChanged   = "changed"
)

const (
	// tickInterval is how often the wall clock is checked. Comparing wall time
	// on a short tick, rather than arming one long timer, stays right across
	// system sleep, which pauses the monotonic clock.
	tickInterval = time.Minute
	// requestGap spaces out a run's Pixiv requests.
	requestGap = time.Second
	// maxActiveJobs is how full the download queue may be before a run waits.
	maxActiveJobs    = 50
	capacityInterval = 2 * time.Second
	// progressInterval is how often a run at most tells clients how far it is.
	progressInterval = time.Second
)

// Downloads is what the scheduler needs from the download manager.
type Downloads interface {
	Has(illustID int64) bool
	SubmitIllust(ctx context.Context, info pixivgo.IllustrationInfo) (*download.Job, error)
	Counts() (active, done int)
}

// Manager owns the tasks. One goroutine runs them one at a time, so a task
// never overlaps itself and runs don't send Pixiv parallel requests. Only
// Create asks Pixiv alongside them.
type Manager struct {
	pixiv  Pixiv
	dl     Downloads
	pub    inbox.Publisher
	store  *Store
	logger *slog.Logger

	// Replaced in tests.
	now func() time.Time
	loc *time.Location
	gap time.Duration

	mu        sync.Mutex
	tasks     []*Task // in creation order
	archive   map[int64]struct{}
	requested map[string]struct{} // "run now", not started yet
	runningID string
	cancelRun context.CancelFunc
	// progress of the current run and of interrupted ones, by task id. It is
	// not saved: a run that is taken up again finds its place in the archive.
	progress   map[string]Progress
	progressAt time.Time // when clients were last told

	wake chan struct{}
	stop context.CancelFunc
	wg   sync.WaitGroup
}

// NewManager loads the saved tasks. It runs nothing until Start.
func NewManager(px Pixiv, dl Downloads, pub inbox.Publisher, store *Store, logger *slog.Logger) (*Manager, error) {
	snap, err := store.Load()
	if err != nil {
		return nil, err
	}
	m := &Manager{
		pixiv: px, dl: dl, pub: pub, store: store, logger: logger,
		now: time.Now, loc: time.Local, gap: requestGap,
		tasks:     snap.Tasks,
		archive:   make(map[int64]struct{}, len(snap.Archive)),
		requested: map[string]struct{}{},
		progress:  map[string]Progress{},
		wake:      make(chan struct{}, 1),
	}
	for _, id := range snap.Archive {
		m.archive[id] = struct{}{}
	}
	return m, nil
}

func (m *Manager) Start(ctx context.Context) {
	ctx, m.stop = context.WithCancel(ctx)
	m.wg.Go(func() {
		ticker := time.NewTicker(tickInterval)
		defer ticker.Stop()
		for {
			m.runDue(ctx)
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			case <-m.wake:
			}
		}
	})
}

// Shutdown interrupts the current run and waits for it. It must come before
// the download manager's Shutdown: a run submits jobs to it.
func (m *Manager) Shutdown() {
	if m.stop != nil {
		m.stop()
	}
	m.wg.Wait()
}

// List returns the signed-in account's tasks, oldest first.
func (m *Manager) List() []View {
	account := m.pixiv.Account()
	m.mu.Lock()
	defer m.mu.Unlock()
	out := []View{}
	for _, t := range m.tasks {
		if t.AccountID == account {
			out = append(out, m.viewLocked(t))
		}
	}
	return out
}

func (m *Manager) viewLocked(t *Task) View {
	v := View{Task: t.clone(), State: StateIdle}
	now := m.now()
	next := t.next(m.loc)
	_, requested := m.requested[t.ID]
	switch {
	case m.runningID == t.ID:
		v.State = StateRunning
	case requested || (t.Enabled && !next.After(now)):
		v.State = StateQueued
	}
	if t.Enabled {
		if next.Before(now) {
			next = now
		}
		v.NextRunAt = &next
	}
	if p, ok := m.progress[t.ID]; ok {
		v.Progress = &p
	}
	return v
}

// Create adds a task for the signed-in account. It is due at once, except for
// a task for new bookmarks only: reading its starting page here counts as its
// first run.
func (m *Manager) Create(ctx context.Context, src Source, trig Trigger, includeExisting bool) (View, error) {
	src, err := src.normalize()
	if err != nil {
		return View{}, err
	}
	if trig, err = trig.normalize(); err != nil {
		return View{}, err
	}
	account := m.pixiv.Account()
	if account == 0 {
		return View{}, pixiv.ErrNotAuthenticated
	}
	if m.hasSource(account, src) {
		return View{}, ErrDuplicate
	}
	if src.Type == SourceUser {
		if src.UserName, src.UserAvatar, err = m.pixiv.User(ctx, src.UserID); err != nil {
			return View{}, err
		}
	}
	t := &Task{
		ID:              "sch_" + strings.ToLower(rand.Text()[:16]),
		AccountID:       account,
		Source:          src,
		Trigger:         trig,
		Enabled:         true,
		CreatedAt:       m.now().UTC(),
		IncludeExisting: includeExisting && src.Type != SourceRanking,
	}
	// Pixiv supplies publication dates but no bookmark dates. Get the
	// starting page before acknowledging a new-only bookmark task, even
	// when the worker is busy with another import.
	if src.Type == SourceBookmarks && !includeExisting {
		page, err := m.pixiv.List(ctx, account, src, string(SourceBookmarks), nil)
		if err != nil {
			return View{}, err
		}
		t.Marks = map[string]Mark{string(SourceBookmarks): bookmarkMark(page)}
		t.LastRun = &Run{At: t.CreatedAt}
	}
	if m.pixiv.Account() != account {
		return View{}, pixiv.ErrNotAuthenticated
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	// Upstream lookups left time for a second request.
	if m.hasSourceLocked(account, src) {
		return View{}, ErrDuplicate
	}
	m.tasks = append(m.tasks, t)
	if err := m.saveLocked(); err != nil {
		m.tasks = m.tasks[:len(m.tasks)-1]
		return View{}, err
	}
	m.changed()
	m.wakeUp()
	return m.viewLocked(t), nil
}

func (m *Manager) hasSource(account int64, src Source) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.hasSourceLocked(account, src)
}

func (m *Manager) hasSourceLocked(account int64, src Source) bool {
	return slices.ContainsFunc(m.tasks, func(t *Task) bool {
		return t.AccountID == account && t.Source.key() == src.key()
	})
}

// Update changes when a task runs; nil leaves a value alone. Its source is
// fixed, since the marks only mean something for that source. Disabling a
// task also interrupts its run.
func (m *Manager) Update(id string, trig *Trigger, enabled *bool) (View, error) {
	if trig != nil {
		v, err := trig.normalize()
		if err != nil {
			return View{}, err
		}
		trig = &v
	}
	account := m.pixiv.Account()
	m.mu.Lock()
	defer m.mu.Unlock()
	t := m.findLocked(account, id)
	if t == nil {
		return View{}, ErrNotFound
	}
	prevTrigger, prevEnabled := t.Trigger, t.Enabled
	if trig != nil {
		t.Trigger = *trig
	}
	if enabled != nil {
		t.Enabled = *enabled
	}
	if err := m.saveLocked(); err != nil {
		t.Trigger, t.Enabled = prevTrigger, prevEnabled
		return View{}, err
	}
	if enabled != nil && !*enabled {
		m.interruptLocked(id)
	}
	m.changed()
	m.wakeUp()
	return m.viewLocked(t), nil
}

// Delete removes a task. The works it queued and the archive stay.
func (m *Manager) Delete(id string) error {
	account := m.pixiv.Account()
	m.mu.Lock()
	defer m.mu.Unlock()
	t := m.findLocked(account, id)
	if t == nil {
		return ErrNotFound
	}
	prev := m.tasks
	m.tasks = slices.DeleteFunc(slices.Clone(m.tasks), func(o *Task) bool { return o == t })
	if err := m.saveLocked(); err != nil {
		m.tasks = prev
		return err
	}
	m.interruptLocked(id)
	delete(m.progress, id)
	m.changed()
	return nil
}

// Run asks for a run now, also of a disabled task.
func (m *Manager) Run(id string) error {
	account := m.pixiv.Account()
	m.mu.Lock()
	defer m.mu.Unlock()
	t := m.findLocked(account, id)
	if t == nil {
		return ErrNotFound
	}
	if m.viewLocked(t).State != StateIdle {
		return ErrBusy
	}
	m.requested[id] = struct{}{}
	m.changed()
	m.wakeUp()
	return nil
}

func (m *Manager) findLocked(account int64, id string) *Task {
	for _, t := range m.tasks {
		if t.ID == id && t.AccountID == account {
			return t
		}
	}
	return nil
}

// interruptLocked ends the task's run, if any. The task counts as stopped at
// once, although the run may take a moment to notice.
func (m *Manager) interruptLocked(id string) {
	delete(m.requested, id)
	if m.runningID == id {
		m.cancelRun()
		m.runningID, m.cancelRun = "", nil
	}
}

func (m *Manager) saveLocked() error {
	return m.store.Save(snapshot{Tasks: m.tasks, Archive: slices.Sorted(maps.Keys(m.archive))})
}

func (m *Manager) changed() { m.pub.Publish(TopicSchedule, TypeChanged, struct{}{}) }

func (m *Manager) wakeUp() {
	select {
	case m.wake <- struct{}{}:
	default:
	}
}

// runDue runs every due task, the longest overdue first.
func (m *Manager) runDue(ctx context.Context) {
	for ctx.Err() == nil {
		runCtx, cancel := context.WithCancel(ctx)
		t, ok := m.begin(cancel)
		if !ok {
			cancel()
			return
		}
		m.changed()
		m.execute(runCtx, &t)
		cancel()
		m.changed()
	}
}

// begin claims the next due task and returns a copy for the run to read.
func (m *Manager) begin(cancel context.CancelFunc) (Task, bool) {
	account := m.pixiv.Account()
	if account == 0 {
		return Task{}, false
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now()
	var due *Task
	var dueAt time.Time
	for _, t := range m.tasks {
		if t.AccountID != account {
			continue
		}
		at := t.next(m.loc)
		if _, ok := m.requested[t.ID]; ok {
			at = time.Time{}
		} else if !t.Enabled || at.After(now) {
			continue
		}
		if due == nil || at.Before(dueAt) {
			due, dueAt = t, at
		}
	}
	if due == nil {
		return Task{}, false
	}
	delete(m.requested, due.ID)
	m.runningID, m.cancelRun = due.ID, cancel
	m.progressAt = now // the start is an event of its own
	return due.clone(), true
}

// errAccountChanged stops a run whose account signed out or was replaced.
var errAccountChanged = errors.New("schedule: account changed during the run")

func (m *Manager) execute(ctx context.Context, t *Task) {
	started := m.now().UTC().Round(0)
	marks, queued, err := m.runTask(ctx, t)
	interrupted := ctx.Err() != nil || errors.Is(err, errAccountChanged)

	m.mu.Lock()
	defer m.mu.Unlock()
	m.runningID, m.cancelRun = "", nil
	stored := m.findLocked(t.AccountID, t.ID)
	// Where an interrupted run stopped is worth keeping, unless it was still
	// finding out what there is.
	if stored == nil || !interrupted || !m.progress[t.ID].Listed {
		delete(m.progress, t.ID)
	}
	// An interrupted run is no result: the task stays due.
	if stored != nil && !interrupted {
		stored.LastRun = &Run{At: started, Queued: queued}
		if err != nil {
			stored.LastRun.Error = reasonOf(err)
			stored.Failures++
			m.logger.Warn("scheduled task failed", slog.String("task_id", t.ID),
				slog.String("source", string(t.Source.Type)), slog.Any("error", err))
		} else {
			stored.Failures = 0
			if marks != nil {
				stored.Marks = marks
			}
			m.logger.Info("scheduled task finished", slog.String("task_id", t.ID),
				slog.String("source", string(t.Source.Type)), slog.Int("queued", queued))
		}
	}
	if err := m.saveLocked(); err != nil {
		m.logger.Error("schedule persist failed", slog.Any("error", err))
	}
}

// runTask lists the task's new works and queues them. It returns how many it
// queued, even when it fails partway.
func (m *Manager) runTask(ctx context.Context, t *Task) (map[string]Mark, int, error) {
	first := true
	// Only a first run that takes everything can count while it lists: later
	// ones learn from the marks how much of a page is new.
	counts, found := t.Marks == nil && t.IncludeExisting, 0
	works, marks, err := collect(t, func(list string, cursor *int64) (Page, error) {
		if !first {
			if err := sleep(ctx, m.gap); err != nil {
				return Page{}, err
			}
		}
		first = false
		page, err := m.pixiv.List(ctx, t.AccountID, t.Source, list, cursor)
		// Checked after the request: whatever it returned may be another account's.
		if m.pixiv.Account() != t.AccountID {
			return Page{}, errAccountChanged
		}
		if counts && err == nil {
			found += len(page.Illusts)
			m.report(t.ID, Progress{Total: found})
		}
		return page, err
	})
	if err != nil {
		return nil, 0, err
	}

	queued := 0
	for i, il := range works {
		m.report(t.ID, Progress{Total: len(works), Done: i, Listed: true})
		id := int64(il.ID)
		// Deleted and restricted works stay in bookmark lists as placeholders.
		if !il.Visible || m.archived(id) {
			continue
		}
		job, err := m.submit(ctx, t.AccountID, il)
		if errors.Is(err, download.ErrAlreadySubmitted) {
			m.addToArchive(id)
			continue
		}
		if isUnavailable(err) {
			m.logger.Warn("scheduled work skipped", slog.String("task_id", t.ID),
				slog.Int64("illust_id", id), slog.Any("error", err))
			continue
		}
		if err != nil {
			return nil, queued, err
		}
		m.addToArchive(id)
		m.addRecent(t, Work{IllustID: id, Title: job.Title, PreviewURL: job.PreviewURL})
		queued++
		if download.IllustType(il.Type) == download.IllustTypeUgoira {
			// Submitting it asked Pixiv for the frames.
			if err := sleep(ctx, m.gap); err != nil {
				return nil, queued, err
			}
		}
	}
	return marks, queued, nil
}

// report notes how far a run is, and tells clients now and then: a short run
// is over before there is anything to show.
func (m *Manager) report(id string, p Progress) {
	m.mu.Lock()
	defer m.mu.Unlock()
	// A run taken up again lists anew; what it had reached says more.
	if m.runningID != id || (m.progress[id].Listed && !p.Listed) {
		return
	}
	m.progress[id] = p
	if now := m.now(); now.Sub(m.progressAt) >= progressInterval {
		m.progressAt = now
		m.changed()
	}
}

// addRecent shows a queued work on its task. Like the archive, it is saved
// when the run ends.
func (m *Manager) addRecent(t *Task, w Work) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if stored := m.findLocked(t.AccountID, t.ID); stored != nil {
		stored.Recent = slices.Insert(stored.Recent, 0, w)
		stored.Recent = stored.Recent[:min(len(stored.Recent), recentLimit)]
	}
}

func (m *Manager) archived(id int64) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	_, ok := m.archive[id]
	return ok
}

// addToArchive is saved when the run ends. A crash before that is covered by
// the download history, which has the job by now (see Downloads.Has).
func (m *Manager) addToArchive(id int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.archive[id] = struct{}{}
}

// Recheck history after every wait. The download manager makes the final
// check at insertion, including after any upstream detail or frame request.
func (m *Manager) submit(ctx context.Context, account int64, il pixivgo.IllustrationInfo) (*download.Job, error) {
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if m.pixiv.Account() != account {
			return nil, errAccountChanged
		}
		if m.dl.Has(int64(il.ID)) {
			return nil, download.ErrAlreadySubmitted
		}
		if active, _ := m.dl.Counts(); active < maxActiveJobs {
			return m.dl.SubmitIllust(ctx, il)
		}
		if err := sleep(ctx, capacityInterval); err != nil {
			return nil, err
		}
	}
}

func sleep(ctx context.Context, d time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}

// isUnavailable reports an error that is about one work, not about the run.
func isUnavailable(err error) bool {
	if errors.Is(err, download.ErrInvalidIllust) {
		return true
	}
	pe, ok := errors.AsType[*pixivgo.PixivError](err)
	return ok && pe.StatusCode == http.StatusNotFound
}

func reasonOf(err error) Reason {
	if pe, ok := errors.AsType[*pixivgo.PixivError](err); ok && pe.StatusCode != 0 {
		// The App API reports its rate limit as a 403 with this message.
		if pe.StatusCode == http.StatusTooManyRequests || strings.Contains(strings.ToLower(pe.Body), "rate limit") {
			return ReasonRateLimited
		}
		return ReasonPixiv
	}
	if _, ok := errors.AsType[net.Error](err); ok {
		return ReasonNetwork
	}
	return ReasonInternal
}
