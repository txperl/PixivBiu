// Package schedule runs scheduled tasks. A task is a source of works plus how
// often to look at it; each run hands the works that are new since the last
// one to the download manager.
//
// Two records keep that exact without any resume logic. A task's marks say how
// far down its lists it has already been, and move only when a run finishes.
// The archive, shared by all tasks, holds every work a task has queued. An
// interrupted run therefore lists the same range again and skips what it had
// already queued.
package schedule

import (
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/txperl/pixivgo"
)

var (
	ErrNotFound  = errors.New("schedule: task not found")
	ErrDuplicate = errors.New("schedule: a task for this source already exists")
	ErrBusy      = errors.New("schedule: task is already queued or running")
)

// InvalidError reports a rejected input field. Message is safe to display.
type InvalidError struct{ Field, Message string }

func (e *InvalidError) Error() string { return "schedule: " + e.Field + ": " + e.Message }

type SourceType string

const (
	SourceFollowing SourceType = "following"
	SourceBookmarks SourceType = "bookmarks"
	SourceUser      SourceType = "user"
	SourceRanking   SourceType = "ranking"
)

// Source says where a task finds works. Only the fields of its type are set,
// so two tasks have the same source exactly when their keys are equal.
type Source struct {
	Type     SourceType          `json:"type"`
	Restrict pixivgo.Restrict    `json:"restrict,omitempty"` // following, bookmarks
	UserID   int64               `json:"user_id,omitempty"`  // user
	Mode     pixivgo.RankingMode `json:"mode,omitempty"`     // ranking
	Limit    int                 `json:"limit,omitempty"`    // ranking: the top N

	// Kept from creation so the list can show the artist without a request.
	UserName   string `json:"user_name,omitempty"`
	UserAvatar string `json:"user_avatar,omitempty"`
}

// key identifies the source, ignoring how it is displayed.
func (s Source) key() Source {
	s.UserName, s.UserAvatar = "", ""
	return s
}

var rankingModes = []pixivgo.RankingMode{
	pixivgo.ModeDay, pixivgo.ModeWeek, pixivgo.ModeMonth, pixivgo.ModeDayMale, pixivgo.ModeDayFemale,
	pixivgo.ModeWeekOriginal, pixivgo.ModeWeekRookie, pixivgo.ModeDayManga, pixivgo.ModeDayR18,
	pixivgo.ModeDayMaleR18, pixivgo.ModeDayFemaleR18, pixivgo.ModeWeekR18, pixivgo.ModeWeekR18G,
}

// normalize validates s and drops the fields its type doesn't use.
func (s Source) normalize() (Source, error) {
	switch s.Type {
	case SourceFollowing, SourceBookmarks:
		if s.Restrict != pixivgo.RestrictPublic && s.Restrict != pixivgo.RestrictPrivate {
			return s, &InvalidError{"restrict", "Choose public or private."}
		}
		return Source{Type: s.Type, Restrict: s.Restrict}, nil
	case SourceUser:
		if s.UserID <= 0 {
			return s, &InvalidError{"user_id", "Choose an artist."}
		}
		return Source{Type: s.Type, UserID: s.UserID}, nil
	case SourceRanking:
		if !slices.Contains(rankingModes, s.Mode) {
			return s, &InvalidError{"mode", "Unknown ranking."}
		}
		if s.Limit < 1 || s.Limit > 500 {
			return s, &InvalidError{"limit", "Must be between 1 and 500."}
		}
		return Source{Type: s.Type, Mode: s.Mode, Limit: s.Limit}, nil
	}
	return s, &InvalidError{"type", "Unknown source."}
}

const (
	everyDay = "day"

	// Each run asks Pixiv for at least a page, so there is a floor.
	minInterval = 15 * time.Minute
	maxInterval = 7 * 24 * time.Hour
)

// Trigger says how often a task runs: at an interval, or every day at a local
// time.
type Trigger struct {
	Every string `json:"every"`        // "day", or minutes or hours: "30m", "6h"
	At    string `json:"at,omitempty"` // "HH:MM", with Every == "day"
}

func (t Trigger) normalize() (Trigger, error) {
	if t.Every != everyDay {
		d, err := time.ParseDuration(t.Every)
		if err != nil || d%time.Minute != 0 {
			return t, &InvalidError{"every", "Unknown frequency."}
		}
		if d < minInterval || d > maxInterval {
			return t, &InvalidError{"every", "Must be between 15 minutes and 7 days."}
		}
		if d%time.Hour == 0 {
			return Trigger{Every: fmt.Sprintf("%dh", d/time.Hour)}, nil
		}
		return Trigger{Every: fmt.Sprintf("%dm", d/time.Minute)}, nil
	}
	at, err := time.Parse("15:04", t.At)
	if err != nil {
		return t, &InvalidError{"at", "Expected HH:MM."}
	}
	return Trigger{Every: everyDay, At: at.Format("15:04")}, nil
}

// after returns the first time the trigger fires after last, in loc.
func (t Trigger) after(last time.Time, loc *time.Location) time.Time {
	if t.Every != everyDay {
		d, _ := time.ParseDuration(t.Every)
		return last.Add(d)
	}
	at, _ := time.Parse("15:04", t.At)
	l := last.In(loc)
	next := time.Date(l.Year(), l.Month(), l.Day(), at.Hour(), at.Minute(), 0, 0, loc)
	if !next.After(last) {
		next = time.Date(l.Year(), l.Month(), l.Day()+1, at.Hour(), at.Minute(), 0, 0, loc)
	}
	return next
}

// Reason says why a run failed, for the UI to localize.
type Reason string

const (
	ReasonRateLimited Reason = "rate_limited"
	ReasonNetwork     Reason = "network"
	ReasonPixiv       Reason = "pixiv"
	ReasonInternal    Reason = "internal"
)

// Run is the outcome of a finished run.
type Run struct {
	At     time.Time `json:"at"` // when it started
	Queued int       `json:"queued"`
	Error  Reason    `json:"error,omitempty"`
}

// Work is a queued work, kept for display.
type Work struct {
	IllustID   int64  `json:"illust_id"`
	Title      string `json:"title"`
	PreviewURL string `json:"preview_url,omitempty"`
}

// recentLimit is how many queued works a task keeps for display.
const recentLimit = 12

type Task struct {
	ID        string    `json:"id"`
	AccountID int64     `json:"account_id"` // the Pixiv account it belongs to
	Source    Source    `json:"source"`
	Trigger   Trigger   `json:"trigger"`
	Enabled   bool      `json:"enabled"`
	CreatedAt time.Time `json:"created_at"`

	// IncludeExisting makes the first run take the whole list instead of only
	// setting the marks. It has no effect afterwards.
	IncludeExisting bool `json:"include_existing,omitempty"`
	// Marks holds the position in each of the source's lists; nil until the
	// first run finishes.
	Marks map[string]Mark `json:"marks,omitempty"`

	LastRun  *Run   `json:"last_run,omitempty"`
	Failures int    `json:"failures,omitempty"` // in a row
	Recent   []Work `json:"recent,omitempty"`   // newest first
}

// firstRetry is the delay after a first failure; it doubles with each one.
const firstRetry = 15 * time.Minute

// next returns when the task should run. It is derived rather than stored, so
// runs missed while the app was closed collapse into one, and changing the
// trigger or the time zone needs no migration. The zero time means now.
func (t *Task) next(loc *time.Location) time.Time {
	if t.LastRun == nil {
		return time.Time{}
	}
	// Intervals count from the start of a run, to the minute: a run starts up
	// to a tick late, and that must not add up.
	last := t.LastRun.At.Truncate(time.Minute)
	next := t.Trigger.after(last, loc)
	if t.Failures > 0 {
		retry := last.Add(firstRetry << min(t.Failures-1, 6))
		if retry.Before(next) {
			return retry
		}
	}
	return next
}

func (t *Task) clone() Task {
	c := *t
	c.Recent = slices.Clone(t.Recent)
	if t.LastRun != nil {
		r := *t.LastRun
		c.LastRun = &r
	}
	// Marks are replaced as a whole, never edited in place.
	return c
}

type State string

const (
	StateIdle    State = "idle"
	StateQueued  State = "queued"
	StateRunning State = "running"
)

// Progress is how far a run has come. Total is what it found so far, and is
// final once Listed.
type Progress struct {
	Total  int
	Done   int
	Listed bool
}

// View is a task as the API shows it.
type View struct {
	Task
	State     State
	NextRunAt *time.Time // nil while disabled
	Progress  *Progress  // nil unless a run is under way, or was interrupted
}
