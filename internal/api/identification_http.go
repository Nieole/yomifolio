package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/identification"
)

func (c *administrationHTTP) getSeriesIdentification(w http.ResponseWriter, r *http.Request) {
	c.respondIdentification(w, r, func(id int64) (identification.SeriesIdentification, error) {
		return c.identification.Get(r.Context(), id)
	})
}
func (c *administrationHTTP) markOwnerReviewed(w http.ResponseWriter, r *http.Request) {
	c.respondIdentification(w, r, func(id int64) (identification.SeriesIdentification, error) {
		return c.identification.SetOwnerReviewed(r.Context(), id, true)
	})
}
func (c *administrationHTTP) withdrawOwnerReviewed(w http.ResponseWriter, r *http.Request) {
	c.respondIdentification(w, r, func(id int64) (identification.SeriesIdentification, error) {
		return c.identification.SetOwnerReviewed(r.Context(), id, false)
	})
}

// getSeriesEvidence reads the stored evidence packet; a series without one is 404.
func (c *administrationHTTP) getSeriesEvidence(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id, err := strconv.ParseInt(chi.URLParam(r, "seriesId"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid series id")
		return
	}
	if c.identification == nil {
		http.NotFound(w, r)
		return
	}
	packet, err := c.identification.Evidence(r.Context(), id)
	switch {
	case errors.Is(err, identification.ErrNotFound):
		jsonError(w, http.StatusNotFound, "Evidence packet not found")
	case err != nil:
		jsonError(w, http.StatusInternalServerError, "Identification unavailable")
	default:
		jsonResponse(w, http.StatusOK, packet)
	}
}

// startSeriesResearch starts a custom search of one series as a run; the run is read and
// cancelled through the task center.
func (c *administrationHTTP) startSeriesResearch(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id, err := strconv.ParseInt(chi.URLParam(r, "seriesId"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid series id")
		return
	}
	if c.identification == nil {
		http.NotFound(w, r)
		return
	}
	var in struct {
		Query string `json:"query"`
	}
	if err = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	out, err := c.identification.StartResearch(r.Context(), id, in.Query)
	switch {
	case errors.Is(err, delegated.ErrInvalid):
		jsonError(w, http.StatusBadRequest, "Search term must be 1-100 characters with a letter or digit and no control characters")
	case errors.Is(err, identification.ErrNotFound):
		jsonError(w, http.StatusNotFound, "Series not found")
	case err != nil:
		jsonError(w, http.StatusInternalServerError, "Identification unavailable")
	default:
		jsonResponse(w, http.StatusAccepted, out)
	}
}

func (c *administrationHTTP) respondIdentification(w http.ResponseWriter, r *http.Request, run func(int64) (identification.SeriesIdentification, error)) {
	w.Header().Set("Cache-Control", "no-store")
	id, err := strconv.ParseInt(chi.URLParam(r, "seriesId"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid series id")
		return
	}
	if c.identification == nil {
		http.NotFound(w, r)
		return
	}
	out, err := run(id)
	switch {
	case errors.Is(err, identification.ErrNotFound):
		jsonError(w, http.StatusNotFound, "Series not found")
	case err != nil:
		jsonError(w, http.StatusInternalServerError, "Identification unavailable")
	default:
		jsonResponse(w, http.StatusOK, out)
	}
}

// pendingReason is the reason recorded with an identification the owner picked on the pending page.
const pendingReason = "picked by the owner on the pending page"

// listPendingIdentification lists one page of the owner's pending series.
func (c *administrationHTTP) listPendingIdentification(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if c.identification == nil {
		http.NotFound(w, r)
		return
	}
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	size, _ := strconv.Atoi(q.Get("page_size"))
	out, err := c.identification.Pending(r.Context(), identification.PendingQuery{Category: q.Get("category"), Page: page, PageSize: size})
	switch {
	case errors.Is(err, delegated.ErrInvalid):
		jsonError(w, http.StatusBadRequest, "Unknown category")
	case err != nil:
		jsonError(w, http.StatusInternalServerError, "Identification unavailable")
	default:
		jsonResponse(w, http.StatusOK, out)
	}
}

func (c *administrationHTTP) confirmPendingCandidate(w http.ResponseWriter, r *http.Request) {
	c.pendingCandidateAction(w, r, func(id int64, ref identification.CandidateRef) error {
		user, ok := userFromContext(r.Context())
		if !ok {
			return errors.New("no signed-in user")
		}
		return c.identification.ConfirmByHuman(r.Context(), delegated.Subject{UserID: user.ID}, id, ref, pendingReason)
	})
}
func (c *administrationHTTP) excludePendingCandidate(w http.ResponseWriter, r *http.Request) {
	c.pendingCandidateAction(w, r, func(id int64, ref identification.CandidateRef) error {
		return c.identification.ExcludeCandidate(r.Context(), id, ref)
	})
}
func (c *administrationHTTP) judgePendingNotFound(w http.ResponseWriter, r *http.Request) {
	c.pendingAction(w, r, func(id int64) error { return c.identification.JudgeNotFound(r.Context(), id) })
}

// closeIdentificationNote closes a note and answers with its series' pending outcome.
func (c *administrationHTTP) closeIdentificationNote(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id, err := strconv.ParseInt(chi.URLParam(r, "reportId"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid report id")
		return
	}
	if c.identification == nil {
		http.NotFound(w, r)
		return
	}
	series, err := c.identification.CloseNote(r.Context(), id)
	if errors.Is(err, identification.ErrReportNotFound) {
		jsonError(w, http.StatusNotFound, "Report not found")
		return
	}
	c.respondPending(w, r, series, err)
}

func (c *administrationHTTP) pendingCandidateAction(w http.ResponseWriter, r *http.Request, run func(int64, identification.CandidateRef) error) {
	var ref identification.CandidateRef
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&ref); err != nil || ref.Source == "" || ref.EntryID == "" {
		w.Header().Set("Cache-Control", "no-store")
		jsonError(w, http.StatusBadRequest, "A candidate needs source and entry_id")
		return
	}
	c.pendingAction(w, r, func(id int64) error { return run(id, ref) })
}

func (c *administrationHTTP) pendingAction(w http.ResponseWriter, r *http.Request, run func(int64) error) {
	w.Header().Set("Cache-Control", "no-store")
	id, err := strconv.ParseInt(chi.URLParam(r, "seriesId"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid series id")
		return
	}
	if c.identification == nil {
		http.NotFound(w, r)
		return
	}
	c.respondPending(w, r, id, run(id))
}

// respondPending answers an owner action with the series' authoritative pending outcome; a
// conflict carries the same outcome beside the error so the page can show the current state.
func (c *administrationHTTP) respondPending(w http.ResponseWriter, r *http.Request, seriesID int64, actionErr error) {
	switch {
	case errors.Is(actionErr, identification.ErrNotFound):
		jsonError(w, http.StatusNotFound, "Series not found")
		return
	case actionErr != nil && !errors.Is(actionErr, identification.ErrConflict):
		jsonError(w, http.StatusInternalServerError, "Identification unavailable")
		return
	}
	out, err := c.identification.PendingOutcomeOf(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Identification unavailable")
		return
	}
	if actionErr != nil {
		jsonResponse(w, http.StatusConflict, PendingConflict{Error: actionErr.Error(), PendingOutcome: out})
		return
	}
	jsonResponse(w, http.StatusOK, out)
}

// PendingConflict is the 409 answer to an owner action: why it was refused and the current outcome.
type PendingConflict struct {
	Error string `json:"error"`
	identification.PendingOutcome
}
