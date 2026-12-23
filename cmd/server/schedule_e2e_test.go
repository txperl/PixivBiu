package main

import (
	"bufio"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/txperl/PixivBiu/internal/api"
	"github.com/txperl/PixivBiu/internal/download"
)

// settled waits until the only task has finished more runs than before, and
// every download it caused has ended.
func (f *downloadE2E) settled(after time.Time) (api.Schedule, []api.DownloadJob) {
	f.t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		var tasks api.ScheduleList
		f.request("GET", "/schedules", nil, 200, &tasks)
		var jobs api.DownloadJobList
		f.request("GET", "/downloads", nil, 200, &jobs)
		done := len(tasks.Schedules) == 1 && tasks.Schedules[0].State == api.ScheduleStateIdle &&
			tasks.Schedules[0].LastRun != nil && tasks.Schedules[0].LastRun.At.After(after)
		for _, job := range jobs.Jobs {
			done = done && download.Status(job.Status).IsTerminal()
		}
		if done {
			return tasks.Schedules[0], jobs.Jobs
		}
		time.Sleep(10 * time.Millisecond)
	}
	f.t.Fatal("scheduled run did not finish")
	return api.Schedule{}, nil
}

func TestScheduleBookmarkBaselineHTTP(t *testing.T) {
	f := newDownloadE2E(t)
	f.start("")
	body := map[string]any{
		"source":  map[string]any{"type": "bookmarks", "restrict": "public"},
		"trigger": map[string]any{"every": "1h"},
	}
	f.listErr.Store(true)
	f.request("POST", "/schedules", body, 403, nil)
	var list api.ScheduleList
	f.request("GET", "/schedules", nil, 200, &list)
	if len(list.Schedules) != 0 {
		t.Fatal("saved a bookmark task without a starting page")
	}
	f.listErr.Store(false)
	var task api.Schedule
	f.request("POST", "/schedules", body, 201, &task)
	if task.LastRun == nil || task.LastRun.Queued != 0 {
		t.Fatal("missing bookmark baseline at creation")
	}
	f.listMu.Lock()
	f.feed = append([]int{50}, f.feed...)
	f.listMu.Unlock()
	f.stop()
	f.start("")
	f.request("POST", "/schedules/"+task.Id+"/run", nil, 202, nil)
	_, jobs := f.settled(task.LastRun.At)
	if len(jobs) != 1 || jobs[0].IllustId != 50 || jobs[0].Status != "completed" {
		t.Fatalf("expected only the newly bookmarked work: %+v", jobs)
	}
}

func TestScheduleHTTP(t *testing.T) {
	f := newDownloadE2E(t)
	f.start("")

	resp, err := (&http.Client{Timeout: 15 * time.Second}).Get(f.server.URL + "/api/v1/events?topics=schedule")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = resp.Body.Close() })

	body := map[string]any{
		"source": map[string]any{"type": "following", "restrict": "public"}, "trigger": map[string]any{"every": "day", "at": "03:00"},
	}
	f.request("POST", "/schedules", map[string]any{"source": body["source"], "trigger": map[string]any{"every": "day"}}, 400, nil)
	var created api.Schedule
	f.request("POST", "/schedules", body, 201, &created)
	f.request("POST", "/schedules", body, 409, nil)

	lines := bufio.NewScanner(resp.Body)
	for lines.Scan() && !strings.Contains(lines.Text(), "schedule.changed") {
	}
	if lines.Err() != nil || !strings.Contains(lines.Text(), "schedule.changed") {
		t.Fatalf("no schedule.changed event: %v", lines.Err())
	}

	// The first run only marks where new works begin.
	task, jobs := f.settled(time.Time{})
	if len(jobs) != 0 || task.LastRun.Queued != 0 || task.LastRun.Error != nil {
		t.Fatalf("first run downloaded: %+v, %d jobs", task.LastRun, len(jobs))
	}

	run := func() (api.Schedule, []api.DownloadJob) {
		t.Helper()
		before := task.LastRun.At
		f.request("POST", "/schedules/"+created.Id+"/run", nil, 202, nil)
		return f.settled(before)
	}
	post := func(ids ...int) {
		f.listMu.Lock()
		f.feed = append(ids, f.feed...)
		f.listMu.Unlock()
	}

	post(201)
	task, jobs = run()
	if len(jobs) != 1 || jobs[0].IllustId != 201 || jobs[0].Status != "completed" || task.LastRun.Queued != 1 || len(task.Recent) != 1 {
		t.Fatalf("new work not downloaded: %+v, %+v", task, jobs)
	}
	if _, err := os.Stat(jobs[0].Tasks[0].FilePath); err != nil {
		t.Fatal(err)
	}

	// Neither a cleared history nor a restart brings it back.
	f.request("DELETE", "/downloads?status=completed", nil, 200, nil)
	f.stop()
	f.start("")
	if task, jobs = run(); len(jobs) != 0 || task.LastRun.Queued != 0 {
		t.Fatalf("downloaded again: %+v", jobs)
	}

	// A failed run is reported without upstream text, and loses nothing.
	post(202)
	f.listErr.Store(true)
	if task, _ = run(); task.LastRun.Error == nil || *task.LastRun.Error != api.ScheduleRunErrorRateLimited {
		t.Fatalf("unexpected result: %+v", task.LastRun)
	}
	f.listErr.Store(false)
	if _, jobs = run(); len(jobs) != 1 || jobs[0].IllustId != 202 {
		t.Fatalf("work lost after a failed run: %+v", jobs)
	}

	task = api.Schedule{} // absent fields would keep their old values
	f.request("PATCH", "/schedules/"+created.Id, map[string]any{"enabled": false, "trigger": map[string]any{"every": "6h"}}, 200, &task)
	if task.Enabled || task.NextRunAt != nil || task.Trigger.Every != "6h" || task.Trigger.At != nil {
		t.Fatalf("update not applied: %+v", task)
	}
	f.request("DELETE", "/schedules/"+created.Id, nil, 204, nil)
	f.request("DELETE", "/schedules/"+created.Id, nil, 404, nil)

	// The remaining sources go through the same run; the archive holds 201 and 202.
	for _, src := range []map[string]any{
		{"type": "ranking", "mode": "day", "limit": 50},
		{"type": "user", "user_id": 501},
		{"type": "bookmarks", "restrict": "private"},
	} {
		f.request("POST", "/schedules", map[string]any{"source": src, "trigger": map[string]any{"every": "1h"}, "include_existing": true}, 201, &created)
		task, _ = f.settled(time.Time{})
		want := 0
		if src["type"] == "ranking" {
			want = 3 // 101, 102 and 103; the later sources find them archived
		}
		if task.LastRun.Error != nil || task.LastRun.Queued != want {
			t.Fatalf("%v: %+v", src, task.LastRun)
		}
		if src["type"] == "user" && (task.Source.UserName == nil || *task.Source.UserName != "作者・Author 501") {
			t.Fatalf("artist name missing: %+v", task.Source)
		}
		f.request("DELETE", "/schedules/"+created.Id, nil, 204, nil)
	}
}
