package api

import (
	"context"
	"fmt"
	"math"
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application/identification"
	"yomifolio/internal/metadata"
)

// mountIdentification serves the owner's identification routes. The whole prefix is
// administrator-only, reads included, because conclusions name credentials and accounts. Every
// answer is the authoritative state after the call, so the page renders what the server holds.
func (c *administrationHTTP) mountIdentification(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(noStore)
		refusals := identificationRefusals
		jsonRoute(r, http.MethodGet, "/identification/series/{seriesId}", http.StatusOK, refusals, c.getSeriesIdentification)
		jsonRoute(r, http.MethodPut, "/identification/series/{seriesId}/owner-review", http.StatusOK, refusals, c.setSeriesOwnerReview)
		jsonRoute(r, http.MethodDelete, "/identification/series/{seriesId}/owner-review", http.StatusOK, refusals, c.withdrawSeriesOwnerReview)
		jsonBodyRoute(r, http.MethodPost, "/identification/prefetch", http.StatusAccepted, refusals, c.startIdentificationPrefetch, optionalBody)
		jsonBodyRoute(r, http.MethodPost, "/identification/series/{seriesId}/research", http.StatusAccepted, refusals, c.researchSeries)
		jsonRoute(r, http.MethodGet, "/identification/pending", http.StatusOK, refusals, c.listAwaitingIdentification)
		jsonBodyRoute(r, http.MethodPost, "/identification/series/{seriesId}/identify", http.StatusOK, refusals, c.pickSeriesCandidates)
		jsonBodyRoute(r, http.MethodPost, "/identification/series/{seriesId}/exclusions", http.StatusOK, refusals, c.excludeSeriesCandidate)
		jsonRoute(r, http.MethodPost, "/identification/series/{seriesId}/not-found", http.StatusOK, refusals, c.concludeSeriesNotFound)
		jsonRoute(r, http.MethodPost, "/identification/series/{seriesId}/notes/{noteId}/close", http.StatusOK, refusals, c.closeSeriesNote)
		jsonRoute(r, http.MethodPost, "/identification/series/{seriesId}/keep-identification", http.StatusOK, refusals, c.keepSeriesIdentification)
		jsonBodyRoute(r, http.MethodPut, "/identification/series/{seriesId}/conclusions/{source}", http.StatusOK, refusals, c.identifySeriesAsOwner, bodyLimit(64<<10))
		jsonRoute(r, http.MethodDelete, "/identification/series/{seriesId}/conclusions/{source}", http.StatusOK, refusals, c.withdrawSeriesIdentification)
	})
}

// IdentificationPrefetchRequest names the one library to prefetch; an empty body prefetches every
// library.
type IdentificationPrefetchRequest struct {
	LibraryID int64 `json:"library_id,omitempty"`
}

// IdentificationResearchRequest is the owner's own search term for one series.
type IdentificationResearchRequest struct {
	Query  string `json:"query"`
	WaitMS *int   `json:"wait_ms,omitempty"`
}

// CandidatePickRequest names the evidence candidates the owner identifies a series with.
type CandidatePickRequest struct {
	CandidateIDs []string `json:"candidate_ids"`
}

// CandidateExclusionRequest names the evidence candidate the owner rules out.
type CandidateExclusionRequest struct {
	CandidateID string `json:"candidate_id"`
}

// OwnerIdentificationRequest carries the search result the owner picked from a manual search.
type OwnerIdentificationRequest struct {
	Result *metadata.SeriesMetadata `json:"result"`
}

// withdrawSeriesIdentification withdraws the owner's or an agent's identification of the series
// with one source.
func (c *administrationHTTP) withdrawSeriesIdentification(r *http.Request) (identification.OwnerWithdrawal, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return identification.OwnerWithdrawal{}, err
	}
	return c.identification.WithdrawAsOwner(r.Context(), actingUser(r), seriesID, chi.URLParam(r, "source"))
}

// identifySeriesAsOwner records the owner's pick from a manual search of one source as the owner's
// identification of the series with that entry.
func (c *administrationHTTP) identifySeriesAsOwner(r *http.Request, in OwnerIdentificationRequest) (identification.OwnerIdentification, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return identification.OwnerIdentification{}, err
	}
	if in.Result == nil {
		return identification.OwnerIdentification{}, fmt.Errorf("%w: no result", errInvalidBody)
	}
	return c.identification.IdentifyAsOwner(r.Context(), actingUser(r), identification.OwnerIdentifyInput{SeriesID: seriesID, Source: chi.URLParam(r, "source"), Result: *in.Result})
}

// keepSeriesIdentification records the owner's answer that a questioned identification is right.
func (c *administrationHTTP) keepSeriesIdentification(r *http.Request) (identification.SeriesIdentification, error) {
	return c.serveIdentification(r, c.identification.KeepIdentification)
}

// closeSeriesNote records that the owner has seen one note of the series.
func (c *administrationHTTP) closeSeriesNote(r *http.Request) (identification.SeriesIdentification, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return identification.SeriesIdentification{}, err
	}
	noteID, err := parseID(r, "noteId")
	if err != nil {
		return identification.SeriesIdentification{}, err
	}
	return c.identification.CloseNote(r.Context(), actingUser(r), seriesID, noteID)
}

// concludeSeriesNotFound records the owner's verdict that the sources have no entry for a waiting
// series.
func (c *administrationHTTP) concludeSeriesNotFound(r *http.Request) (identification.SeriesIdentification, error) {
	return c.serveIdentification(r, c.identification.ConcludeNotFound)
}

// excludeSeriesCandidate records the owner ruling out one candidate of a waiting series' evidence.
func (c *administrationHTTP) excludeSeriesCandidate(r *http.Request, in CandidateExclusionRequest) (identification.SeriesIdentification, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return identification.SeriesIdentification{}, err
	}
	return c.identification.ExcludeCandidate(r.Context(), actingUser(r), seriesID, in.CandidateID)
}

// pickSeriesCandidates records the owner's identification of a waiting series with candidates of
// its evidence, with the receipt.
func (c *administrationHTTP) pickSeriesCandidates(r *http.Request, in CandidatePickRequest) (identification.OwnerIdentified, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return identification.OwnerIdentified{}, err
	}
	return c.identification.PickCandidates(r.Context(), actingUser(r), seriesID, in.CandidateIDs)
}

// listAwaitingIdentification pages the owner's awaiting list (?category=&offset=&limit=): limit 0 to
// identification.MaxAwaitingPage, where 0 answers the counts only.
func (c *administrationHTTP) listAwaitingIdentification(r *http.Request) (identification.AwaitingPage, error) {
	libraryID, err := reviewLibraryFilter(r)
	if err != nil {
		return identification.AwaitingPage{}, err
	}
	offset, err := parseQueryInt(r, "offset", 0, 0, math.MaxInt32)
	if err != nil {
		return identification.AwaitingPage{}, err
	}
	limit, err := parseQueryInt(r, "limit", identification.DefaultAwaitingPage, 0, identification.MaxAwaitingPage)
	if err != nil {
		return identification.AwaitingPage{}, err
	}
	category := r.URL.Query().Get("category")
	if len(category) > identification.MaxAwaitingCategory {
		return identification.AwaitingPage{}, fmt.Errorf("%w: category of %d bytes", errInvalidQuery, len(category))
	}
	return c.identification.Awaiting(r.Context(), actingUser(r), identification.AwaitingQuery{LibraryID: libraryID, Category: category, Offset: offset, Limit: limit})
}

// researchSeries searches one series again with the owner's term; a search still running after the
// wait goes on as its run.
func (c *administrationHTTP) researchSeries(r *http.Request, in IdentificationResearchRequest) (identification.ResearchResult, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return identification.ResearchResult{}, err
	}
	return c.identification.ResearchAsOwner(r.Context(), actingUser(r), identification.ResearchInput{SeriesID: seriesID, Query: in.Query, WaitMS: in.WaitMS})
}

// startIdentificationPrefetch launches the evidence prefetch over one library or over every library.
func (c *administrationHTTP) startIdentificationPrefetch(r *http.Request, in IdentificationPrefetchRequest) (identification.PrefetchLaunch, error) {
	if in.LibraryID < 0 {
		return identification.PrefetchLaunch{}, fmt.Errorf("%w: library_id %d", errInvalidID, in.LibraryID)
	}
	return c.identification.StartPrefetch(r.Context(), actingUser(r), in.LibraryID)
}

func (c *administrationHTTP) getSeriesIdentification(r *http.Request) (identification.SeriesIdentification, error) {
	return c.serveIdentification(r, c.identification.Series)
}
func (c *administrationHTTP) setSeriesOwnerReview(r *http.Request) (identification.SeriesIdentification, error) {
	return c.serveIdentification(r, c.identification.SetOwnerReviewed)
}
func (c *administrationHTTP) withdrawSeriesOwnerReview(r *http.Request) (identification.SeriesIdentification, error) {
	return c.serveIdentification(r, c.identification.WithdrawOwnerReviewed)
}

// serveIdentification answers a route whose use case takes only the acting account and the series.
func (c *administrationHTTP) serveIdentification(r *http.Request, call func(context.Context, int64, int64) (identification.SeriesIdentification, error)) (identification.SeriesIdentification, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return identification.SeriesIdentification{}, err
	}
	return call(r.Context(), actingUser(r), seriesID)
}

// actingUser is the ID of the account authGate signed the request in as.
func actingUser(r *http.Request) int64 {
	user, _ := userFromContext(r.Context())
	return user.ID
}
