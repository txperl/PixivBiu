package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/txperl/pixivgo"

	"github.com/txperl/PixivBiu/internal/imgcache"
	"github.com/txperl/PixivBiu/internal/pixiv"
)

var (
	errUnknownStamp = errors.New("unknown comment stamp")
	errCommentInput = errors.New("invalid comment input")
)

func validCommentID(id int64) bool { return id > 0 && int64(int(id)) == id }
func validCommentOffset(offset *int64) bool {
	return offset == nil || *offset == 0 || validCommentID(*offset)
}

func (h *APIHandler) ListIllustComments(w http.ResponseWriter, r *http.Request, id IllustIdPath, p ListIllustCommentsParams) {
	h.commentPage(w, r, id, nil, p.Offset)
}

func (h *APIHandler) ListCommentReplies(w http.ResponseWriter, r *http.Request, id CommentIdPath, p ListCommentRepliesParams) {
	h.commentPage(w, r, 0, &id, p.Offset)
}

func (h *APIHandler) commentPage(w http.ResponseWriter, r *http.Request, illust int64, parent, offset *int64) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	if !validCommentOffset(offset) || parent == nil && !validCommentID(illust) || parent != nil && !validCommentID(*parent) {
		WriteError(w, r, errCommentInput)
		return
	}
	page, err := h.svc.Comments(r.Context(), pixiv.CommentSource{IllustID: int(illust), ParentID: i64OptToIntOpt(parent), Offset: i64OptToIntOpt(offset)})
	if err != nil {
		WriteError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if page.CommentAccessControl.Closed() {
		writeJSON(w, http.StatusOK, CommentPage{Comments: []Comment{}, Closed: true})
		return
	}
	out := CommentPage{Comments: page.Comments, TotalComments: page.TotalComments}
	if a := page.CommentAccessControl; a != nil {
		out.CanComment = a.CanComment
	}
	if next := pixiv.NextOffset(page.NextURL); next != nil && validCommentID(*next) && (offset == nil || *next > *offset) {
		out.NextOffset = next
	}
	for _, row := range out.Comments {
		if row.Stamp != nil {
			h.rememberStamp(*row.Stamp)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *APIHandler) ListCommentStamps(w http.ResponseWriter, r *http.Request) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	result, err := pixiv.Call(r.Context(), h.svc, func(c *pixivgo.Client) (*pixivgo.CommentStampsResponse, error) {
		return c.CommentStamps(r.Context())
	})
	if err != nil {
		WriteError(w, r, err)
		return
	}
	stamps := make([]CommentStamp, 0, len(result.Stamps))
	for _, stamp := range result.Stamps {
		if h.rememberStamp(stamp) {
			stamps = append(stamps, stamp)
		}
	}
	writeJSON(w, http.StatusOK, stamps)
}

// Only URLs returned by Pixiv are candidates. Historical stamps can still be
// displayed even if they are no longer in the picker.
func (h *APIHandler) rememberStamp(stamp CommentStamp) bool {
	id := int64(stamp.StampID)
	if !imgcache.ValidStampURL(id, stamp.StampURL) {
		return false
	}
	h.stampURLs.Store(id, stamp.StampURL)
	return true
}

func (h *APIHandler) GetCommentStampImage(w http.ResponseWriter, r *http.Request, id int64) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	if !validCommentID(id) {
		WriteError(w, r, errCommentInput)
		return
	}
	raw, ok := h.stampURLs.Load(id)
	if !ok {
		WriteError(w, r, errUnknownStamp)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	h.serveImage(w, r, raw.(string))
}

func (h *APIHandler) GetCommentEmojiImage(w http.ResponseWriter, r *http.Request, id int64) {
	if err := h.requireAuth(); err != nil {
		WriteError(w, r, err)
		return
	}
	raw, ok := imgcache.CommentEmojiURL(id)
	if !ok {
		WriteError(w, r, errCommentInput)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	h.serveImage(w, r, raw)
}

func (h *APIHandler) requireCommentWrite(w http.ResponseWriter, r *http.Request) error {
	if err := h.requireAuth(); err != nil {
		return err
	}
	if err := requireAppRequest(r); err != nil {
		return err
	}
	// A token refresh and ownership check may precede the write. Allow
	// the receipt to reach the browser even past the normal 15s deadline.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(90 * time.Second))
	return nil
}

func (h *APIHandler) AddIllustComment(w http.ResponseWriter, r *http.Request, id IllustIdPath) {
	if err := h.requireCommentWrite(w, r); err != nil {
		WriteError(w, r, err)
		return
	}
	var in CommentInput
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&in) != nil || dec.Decode(new(any)) != io.EOF || !validCommentID(id) || !validCommentID(in.AccountId) ||
		in.ParentCommentId != nil && !validCommentID(*in.ParentCommentId) || (in.Comment == nil) == (in.StampId == nil) ||
		in.StampId != nil && !validCommentID(*in.StampId) {
		WriteError(w, r, errCommentInput)
		return
	}
	params := pixivgo.IllustCommentAddParams{IllustID: int(id), ParentCommentID: i64OptToIntOpt(in.ParentCommentId), StampID: i64OptToIntOpt(in.StampId)}
	if in.Comment != nil {
		params.Comment = strings.TrimSpace(*in.Comment)
		if params.Comment == "" || utf8.RuneCountInString(params.Comment) > 140 {
			WriteError(w, r, errCommentInput)
			return
		}
	}
	commentID, err := h.svc.AddComment(r.Context(), in.AccountId, params)
	if err != nil {
		WriteError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, CommentReceipt{CommentId: int64(commentID)})
}

func (h *APIHandler) DeleteIllustComment(w http.ResponseWriter, r *http.Request, id CommentIdPath, p DeleteIllustCommentParams) {
	if err := h.requireCommentWrite(w, r); err != nil {
		WriteError(w, r, err)
		return
	}
	if !validCommentID(id) || !validCommentID(p.IllustId) || !validCommentID(p.AccountId) || !validCommentOffset(p.Offset) || p.ParentCommentId != nil && !validCommentID(*p.ParentCommentId) {
		WriteError(w, r, errCommentInput)
		return
	}
	src := pixiv.CommentSource{IllustID: int(p.IllustId), ParentID: i64OptToIntOpt(p.ParentCommentId), Offset: i64OptToIntOpt(p.Offset)}
	if err := h.svc.DeleteComment(r.Context(), p.AccountId, int(id), src); err != nil {
		WriteError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
