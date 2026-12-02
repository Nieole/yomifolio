package api

import (
	"fmt"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application"
	"yomifolio/internal/database"
	"yomifolio/internal/organize"
)

// mountRelations serves relation edits and the franchise reads outside /api/series. Reads are open to
// every signed-in reader; authGate keeps the writes to administrators.
func (c *organizationHTTP) mountRelations(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/franchise-state", http.StatusOK, relationRefusals, c.getFranchiseState)
	jsonRoute(r, http.MethodGet, "/libraries/{libraryId}/franchise", http.StatusOK, relationRefusals, c.getLibraryFranchiseGraph)
	jsonBodyRoute(r, http.MethodPut, "/relations/{relationId}", http.StatusOK, relationRefusals, c.updateSeriesRelation)
	jsonRoute(r, http.MethodDelete, "/relations/{relationId}", http.StatusOK, relationRefusals, c.deleteSeriesRelation)
	jsonRoute(r, http.MethodPost, "/system/rebuild-franchises", http.StatusOK, relationRefusals, c.rebuildFranchiseCollections)
}

// mountSeriesRelations serves one series' relations and franchise inside the shared /api/series
// subrouter.
func (c *organizationHTTP) mountSeriesRelations(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/{seriesId}/relations", http.StatusOK, relationRefusals, c.getSeriesRelations)
	jsonBodyRoute(r, http.MethodPost, "/{seriesId}/relations", http.StatusCreated, relationRefusals, c.createSeriesRelation)
	jsonRoute(r, http.MethodGet, "/{seriesId}/franchise", http.StatusOK, relationRefusals, c.getSeriesFranchise)
}

// SeriesRelation is one relation as one series sees it: the other series, and the kind read from
// this side (a relation stored from the other side is answered with its inverse kind).
type SeriesRelation = organize.SeriesRelation

// FranchiseRelation is one edge of a franchise graph, stored direction and kind, with both ends'
// names and cover thumbnails ("" without a cover).
type FranchiseRelation struct {
	ID               int64  `json:"id"`
	SourceSeriesID   int64  `json:"source_series_id"`
	TargetSeriesID   int64  `json:"target_series_id"`
	RelationType     string `json:"relation_type"`
	SourceSeriesName string `json:"source_series_name"`
	TargetSeriesName string `json:"target_series_name"`
	SourceCoverPath  string `json:"source_cover_path"`
	TargetCoverPath  string `json:"target_cover_path"`
}

// SeriesRelationOutcome says what creating a relation did.
type SeriesRelationOutcome string

const (
	// SeriesRelationCreated is a new relation.
	SeriesRelationCreated SeriesRelationOutcome = "created"
	// SeriesRelationExists is a pair related already, in either direction; nothing was written.
	SeriesRelationExists SeriesRelationOutcome = "exists"
)

// SeriesRelationCreation is what creating a relation did, with the relation's ID either way.
type SeriesRelationCreation struct {
	Outcome SeriesRelationOutcome `json:"outcome"`
	ID      int64                 `json:"id"`
}

// SeriesRelationRef names the relation an edit or a delete acted on.
type SeriesRelationRef struct {
	ID int64 `json:"id"`
}

// CreateRelationRequest relates the path's series to a target; an empty kind is a sequel.
type CreateRelationRequest struct {
	TargetSeriesID int64  `json:"target_series_id"`
	RelationType   string `json:"relation_type"`
}

// UpdateRelationRequest sets a relation's kind.
type UpdateRelationRequest struct {
	RelationType string `json:"relation_type"`
}

// maxLibraryFranchiseRelations caps a library's graph: past it the payload grows huge and the page's
// force layout freezes its main thread. The page caps nodes lower still for readability.
const maxLibraryFranchiseRelations = 4000

func (c *organizationHTTP) getSeriesRelations(r *http.Request) ([]SeriesRelation, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return nil, err
	}
	return c.relations.List(r.Context(), seriesID)
}

// getSeriesFranchise answers every relation connected to the series, however far.
func (c *organizationHTTP) getSeriesFranchise(r *http.Request) ([]FranchiseRelation, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return nil, err
	}
	rows, err := c.relations.Graph(r.Context(), seriesID)
	if err != nil {
		return nil, err
	}
	out := make([]FranchiseRelation, 0, len(rows))
	for _, row := range rows {
		out = append(out, franchiseRelationOf(row))
	}
	return out, nil
}

// getLibraryFranchiseGraph answers the relations among a library's series, truncated (and logged)
// past maxLibraryFranchiseRelations.
func (c *organizationHTTP) getLibraryFranchiseGraph(r *http.Request) ([]FranchiseRelation, error) {
	libraryID, err := parseID(r, "libraryId")
	if err != nil {
		return nil, err
	}
	rows, err := c.relations.LibraryGraph(r.Context(), libraryID)
	if err != nil {
		return nil, err
	}
	if len(rows) > maxLibraryFranchiseRelations {
		slog.WarnContext(r.Context(), "library franchise graph truncated",
			"library_id", libraryID, "total_relations", len(rows), "cap", maxLibraryFranchiseRelations)
		rows = rows[:maxLibraryFranchiseRelations]
	}
	out := make([]FranchiseRelation, 0, len(rows))
	for _, row := range rows {
		out = append(out, franchiseRelationOf(database.GetConnectedSeriesRelationsRow(row)))
	}
	return out, nil
}

func franchiseRelationOf(row database.GetConnectedSeriesRelationsRow) FranchiseRelation {
	return FranchiseRelation{
		ID: row.ID, SourceSeriesID: row.SourceSeriesID, TargetSeriesID: row.TargetSeriesID, RelationType: row.RelationType,
		SourceSeriesName: row.SourceSeriesName, TargetSeriesName: row.TargetSeriesName,
		SourceCoverPath: row.SourceCoverPath.String, TargetCoverPath: row.TargetCoverPath.String,
	}
}

func (c *organizationHTTP) createSeriesRelation(r *http.Request, in CreateRelationRequest) (SeriesRelationCreation, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesRelationCreation{}, err
	}
	if in.TargetSeriesID <= 0 {
		return SeriesRelationCreation{}, fmt.Errorf("%w: no target_series_id", errInvalidBody)
	}
	result, err := c.relations.Create(r.Context(), seriesID, in.TargetSeriesID, in.RelationType)
	if err != nil {
		return SeriesRelationCreation{}, err
	}
	outcome := SeriesRelationCreated
	if result.Existing {
		outcome = SeriesRelationExists
	}
	return SeriesRelationCreation{Outcome: outcome, ID: result.ID}, nil
}

func (c *organizationHTTP) updateSeriesRelation(r *http.Request, in UpdateRelationRequest) (SeriesRelationRef, error) {
	id, err := parseID(r, "relationId")
	if err != nil {
		return SeriesRelationRef{}, err
	}
	return SeriesRelationRef{ID: id}, c.relations.Update(r.Context(), id, in.RelationType)
}

func (c *organizationHTTP) deleteSeriesRelation(r *http.Request) (SeriesRelationRef, error) {
	id, err := parseID(r, "relationId")
	if err != nil {
		return SeriesRelationRef{}, err
	}
	return SeriesRelationRef{ID: id}, c.relations.Delete(r.Context(), id)
}

func (c *organizationHTTP) getFranchiseState(r *http.Request) (organize.FranchiseState, error) {
	return c.relations.FranchiseState(r.Context())
}

// rebuildFranchiseCollections rebuilds the franchise collections from the relations now, without
// waiting for the retry backoff, and answers the projection's state after it. Every page refreshes
// either way: a failed rebuild is recorded in that state.
func (c *organizationHTTP) rebuildFranchiseCollections(r *http.Request) (organize.FranchiseState, error) {
	err := c.relations.RetryFranchiseRepair(r.Context())
	c.publish(application.Refresh{})
	if err != nil {
		return organize.FranchiseState{}, err
	}
	return c.relations.FranchiseState(r.Context())
}
