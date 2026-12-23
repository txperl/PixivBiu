package schedule

import (
	"testing"
	"time"

	"github.com/txperl/pixivgo"
)

func TestTriggerAfter(t *testing.T) {
	ny, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Skip("no time zone data")
	}
	at := func(s string, loc *time.Location) time.Time {
		v, err := time.ParseInLocation("2006-01-02 15:04", s, loc)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	for name, tc := range map[string]struct {
		trig       Trigger
		loc        *time.Location
		last, want string
	}{
		"interval":       {Trigger{Every: "6h"}, time.UTC, "2026-12-22 20:00", "2026-12-23 02:00"},
		"later today":    {Trigger{"day", "12:30"}, time.UTC, "2026-12-22 03:00", "2026-12-22 12:30"},
		"tomorrow":       {Trigger{"day", "03:00"}, time.UTC, "2026-12-22 03:00", "2026-12-23 03:00"},
		"month end":      {Trigger{"day", "03:00"}, time.UTC, "2026-12-31 15:00", "2027-01-01 03:00"},
		"spring forward": {Trigger{"day", "09:00"}, ny, "2026-03-07 09:00", "2026-03-08 09:00"},
		"fall back":      {Trigger{"day", "09:00"}, ny, "2026-10-31 09:00", "2026-11-01 09:00"},
		// 02:30 doesn't exist that day; it still runs once, an hour off.
		"skipped wall time": {Trigger{"day", "02:30"}, ny, "2026-03-07 02:30", "2026-03-08 01:30"},
		"after skipped":     {Trigger{"day", "02:30"}, ny, "2026-03-08 01:30", "2026-03-09 02:30"},
	} {
		if got := tc.trig.after(at(tc.last, tc.loc), tc.loc); !got.Equal(at(tc.want, tc.loc)) {
			t.Errorf("%s: got %v, want %s", name, got, tc.want)
		}
	}
}

func TestNext_RetriesSoonerButNotPastTheRegularTime(t *testing.T) {
	last := time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC)
	for failures, want := range map[int]time.Duration{
		0: 6 * time.Hour, 1: 15 * time.Minute, 2: 30 * time.Minute, 3: time.Hour, 5: 4 * time.Hour, 6: 6 * time.Hour, 60: 6 * time.Hour,
	} {
		task := Task{Trigger: Trigger{Every: "6h"}, LastRun: &Run{At: last}, Failures: failures}
		if got := task.next(time.UTC).Sub(last); got != want {
			t.Errorf("%d failures: next after %v, want %v", failures, got, want)
		}
	}
}

func TestNormalize(t *testing.T) {
	src, err := Source{Type: SourceUser, UserID: 7, Restrict: "public", Mode: "day", UserName: "x"}.normalize()
	if err != nil || src != (Source{Type: SourceUser, UserID: 7}) {
		t.Errorf("unused fields kept: %+v, %v", src, err)
	}
	for _, bad := range []Source{
		{}, {Type: "search"}, {Type: SourceFollowing}, {Type: SourceBookmarks, Restrict: "all"}, {Type: SourceUser},
		{Type: SourceRanking, Mode: "nope", Limit: 50}, {Type: SourceRanking, Mode: pixivgo.ModeDay},
	} {
		if _, err := bad.normalize(); err == nil {
			t.Errorf("accepted source %+v", bad)
		}
	}
	if trig, err := (Trigger{"1h", "03:00"}).normalize(); err != nil || trig != (Trigger{Every: "1h"}) {
		t.Errorf("got %+v, %v", trig, err)
	}
	for every, want := range map[string]string{"15m": "15m", "60m": "1h", "90m": "90m", "168h": "168h"} {
		if trig, err := (Trigger{Every: every}).normalize(); err != nil || trig.Every != want {
			t.Errorf("%s: got %+v, %v", every, trig, err)
		}
	}
	for _, bad := range []Trigger{{}, {Every: "14m"}, {Every: "169h"}, {Every: "-1h"}, {Every: "90s"}, {Every: "20m30s"}, {Every: "often"}, {Every: "day"}, {"day", "24:00"}, {"day", "soon"}} {
		if _, err := bad.normalize(); err == nil {
			t.Errorf("accepted trigger %+v", bad)
		}
	}
}
