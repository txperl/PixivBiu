package api

import (
	"net/http"

	"github.com/txperl/pixivgo"

	"github.com/txperl/PixivBiu/internal/schedule"
)

func (h *APIHandler) ListSchedules(w http.ResponseWriter, r *http.Request) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	views := h.sched.List()
	out := make([]Schedule, 0, len(views))
	for _, v := range views {
		out = append(out, projectSchedule(v))
	}
	writeJSON(w, http.StatusOK, ScheduleList{Schedules: out})
}

func (h *APIHandler) CreateSchedule(w http.ResponseWriter, r *http.Request) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	var body CreateScheduleRequest
	if err := decodeJSON(r, &body); err != nil {
		WriteError(w, r, err)
		return
	}
	src := schedule.Source{
		Type:     schedule.SourceType(body.Source.Type),
		Restrict: pixivgo.Restrict(derefEnum(body.Source.Restrict)),
		UserID:   int64Value(body.Source.UserId),
		Mode:     pixivgo.RankingMode(derefEnum(body.Source.Mode)),
	}
	if body.Source.Limit != nil {
		src.Limit = *body.Source.Limit
	}
	existing := body.IncludeExisting != nil && *body.IncludeExisting
	v, err := h.sched.Create(r.Context(), src, triggerOf(body.Trigger), existing)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, projectSchedule(v))
}

func (h *APIHandler) UpdateSchedule(w http.ResponseWriter, r *http.Request, id ScheduleIdPath) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	var body UpdateScheduleRequest
	if err := decodeJSON(r, &body); err != nil {
		WriteError(w, r, err)
		return
	}
	var trig *schedule.Trigger
	if body.Trigger != nil {
		t := triggerOf(*body.Trigger)
		trig = &t
	}
	v, err := h.sched.Update(id, trig, body.Enabled)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, projectSchedule(v))
}

func (h *APIHandler) DeleteSchedule(w http.ResponseWriter, r *http.Request, id ScheduleIdPath) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	if err := h.sched.Delete(id); err != nil {
		WriteError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *APIHandler) RunSchedule(w http.ResponseWriter, r *http.Request, id ScheduleIdPath) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	if err := h.sched.Run(id); err != nil {
		WriteError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusAccepted)
}

func triggerOf(t ScheduleTrigger) schedule.Trigger {
	return schedule.Trigger{Every: t.Every, At: derefEnum(t.At)}
}

func projectSchedule(v schedule.View) Schedule {
	src := v.Source
	out := Schedule{
		Id: v.ID,
		Source: ScheduleSource{
			Type:       ScheduleSourceType(src.Type),
			Restrict:   optional(Restrict(src.Restrict)),
			UserId:     optional(src.UserID),
			Mode:       optional(RankingMode(src.Mode)),
			Limit:      optional(src.Limit),
			UserName:   optional(src.UserName),
			UserAvatar: optional(src.UserAvatar),
		},
		Trigger:   ScheduleTrigger{Every: v.Trigger.Every, At: optional(v.Trigger.At)},
		Enabled:   v.Enabled,
		State:     ScheduleState(v.State),
		NextRunAt: v.NextRunAt,
		Recent:    make([]ScheduleWork, 0, len(v.Recent)),
		CreatedAt: v.CreatedAt,
	}
	if run := v.LastRun; run != nil {
		out.LastRun = &ScheduleRun{At: run.At, Queued: run.Queued, Error: optional(ScheduleRunError(run.Error))}
	}
	if p := v.Progress; p != nil {
		out.Progress = &ScheduleProgress{Total: p.Total, Done: p.Done, Listed: p.Listed}
	}
	for _, work := range v.Recent {
		out.Recent = append(out.Recent, ScheduleWork{
			IllustId: work.IllustID, Title: work.Title, PreviewUrl: optional(work.PreviewURL),
		})
	}
	return out
}

// optional maps a zero value to an absent field.
func optional[T comparable](v T) *T {
	var zero T
	if v == zero {
		return nil
	}
	return &v
}
