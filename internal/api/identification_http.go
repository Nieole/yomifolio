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
