package api

import (
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

// mountCollections serves the hand-made collections. Browsing is open to every signed-in reader;
// authGate keeps the edits to administrators.
func (c *organizationHTTP) mountCollections(r chi.Router) {
	r.Route("/collections", func(r chi.Router) {
		refusals := collectionRefusals
		jsonRoute(r, http.MethodGet, "/", http.StatusOK, refusals, c.listCollections)
		jsonBodyRoute(r, http.MethodPost, "/", http.StatusCreated, refusals, c.createCollection)
		jsonBodyRoute(r, http.MethodPut, "/{collectionId}", http.StatusOK, refusals, c.updateCollection)
		jsonRoute(r, http.MethodDelete, "/{collectionId}", http.StatusOK, refusals, c.deleteCollection)
		jsonRoute(r, http.MethodGet, "/{collectionId}/series", http.StatusOK, refusals, c.getCollectionSeries)
		jsonBodyRoute(r, http.MethodPost, "/{collectionId}/series", http.StatusCreated, refusals, c.addSeriesToCollection)
		jsonBodyRoute(r, http.MethodPost, "/{collectionId}/selection", http.StatusCreated, refusals, c.addSelection, knownFieldsOnly)
		jsonRoute(r, http.MethodDelete, "/{collectionId}/series/{seriesId}", http.StatusOK, refusals, c.removeSeriesFromCollection)
	})
}

// CollectionSummary is a collection a series can be added to, with how many series it holds.
type CollectionSummary struct {
	ID             int64     `json:"id"`
	Name           string    `json:"name"`
	Description    string    `json:"description"`
	CoverUrl       string    `json:"cover_url"`
	SortOrder      int       `json:"sort_order"`
	SeriesCount    int       `json:"series_count"`
	SourceType     string    `json:"source_type"`
	SourceReviewID *int64    `json:"source_review_id,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

// CollectionSeriesItem is one series in a hand-made collection.
type CollectionSeriesItem struct {
	SeriesID   int64  `json:"series_id"`
	SeriesName string `json:"series_name"`
	// CoverPath is the series cover under /api/thumbnails/, null when the series has none.
	CoverPath *string   `json:"cover_path"`
	BookCount int64     `json:"book_count"`
	AddedAt   time.Time `json:"added_at"`
}

// CreateCollectionRequest names a collection and describes it; both are trimmed, and the name must
// remain.
type CreateCollectionRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

// AddSeriesToCollectionRequest lists 1 to 1000 series to add to a collection.
type AddSeriesToCollectionRequest struct {
	SeriesIDs []int64 `json:"series_ids"`
}

// CreatedCollection is the collection a creation made, with its name as stored (trimmed).
type CreatedCollection struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// CollectionRef names the collection a rename or a deletion acted on.
type CollectionRef struct {
	ID int64 `json:"id"`
}

// CollectionMembersAdded counts the series an addition put into the collection; series it already
// held, or named twice, are not counted.
type CollectionMembersAdded struct {
	Added int `json:"added"`
}

// CollectionMemberRef names the series a removal took out of its collection.
type CollectionMemberRef struct {
	CollectionID int64 `json:"collection_id"`
	SeriesID     int64 `json:"series_id"`
}

// listCollections answers the collections a series can be added to. Franchises are not among them:
// see ListCollectionsWithSeriesCount.
func (c *organizationHTTP) listCollections(r *http.Request) ([]CollectionSummary, error) {
	rows, err := c.collections.List(r.Context())
	if err != nil {
		return nil, err
	}
	items := make([]CollectionSummary, 0, len(rows))
	for _, row := range rows {
		items = append(items, CollectionSummary{
			ID:             row.ID,
			Name:           row.Name,
			Description:    row.Description.String,
			CoverUrl:       row.CoverUrl.String,
			SortOrder:      int(row.SortOrder),
			SeriesCount:    int(row.SeriesCount),
			SourceType:     row.SourceType,
			SourceReviewID: nullableInt(row.SourceReviewID),
			CreatedAt:      row.CreatedAt.Time,
			UpdatedAt:      row.UpdatedAt.Time,
		})
	}
	return items, nil
}

// createCollection creates a hand-made collection. The name is trimmed before it is checked and
// stored, as renames and snapshots do, so "   " is refused and " Sci-Fi" collides with
// "Sci-Fi".
func (c *organizationHTTP) createCollection(r *http.Request, in CreateCollectionRequest) (CreatedCollection, error) {
	id, err := c.collections.Create(r.Context(), in.Name, in.Description)
	return CreatedCollection{ID: id, Name: strings.TrimSpace(in.Name)}, err
}

func (c *organizationHTTP) updateCollection(r *http.Request, in CreateCollectionRequest) (CollectionRef, error) {
	id, err := parseID(r, "collectionId")
	if err != nil {
		return CollectionRef{}, err
	}
	return CollectionRef{ID: id}, c.collections.Update(r.Context(), id, in.Name, in.Description)
}

func (c *organizationHTTP) deleteCollection(r *http.Request) (CollectionRef, error) {
	id, err := parseID(r, "collectionId")
	if err != nil {
		return CollectionRef{}, err
	}
	return CollectionRef{ID: id}, c.collections.Delete(r.Context(), id)
}

func (c *organizationHTTP) getCollectionSeries(r *http.Request) ([]CollectionSeriesItem, error) {
	id, err := parseID(r, "collectionId")
	if err != nil {
		return nil, err
	}
	rows, err := c.collections.Members(r.Context(), id)
	if err != nil {
		return nil, err
	}
	items := make([]CollectionSeriesItem, 0, len(rows))
	for _, row := range rows {
		items = append(items, CollectionSeriesItem{
			SeriesID:   row.SeriesID,
			SeriesName: row.SeriesName,
			CoverPath:  nonEmptyString(row.CoverPath),
			BookCount:  row.BookCount,
			AddedAt:    row.AddedAt.Time,
		})
	}
	return items, nil
}

func (c *organizationHTTP) addSeriesToCollection(r *http.Request, in AddSeriesToCollectionRequest) (CollectionMembersAdded, error) {
	id, err := parseID(r, "collectionId")
	if err != nil {
		return CollectionMembersAdded{}, err
	}
	added, err := c.collections.AddMembers(r.Context(), id, in.SeriesIDs)
	return CollectionMembersAdded{Added: added}, err
}

func (c *organizationHTTP) removeSeriesFromCollection(r *http.Request) (CollectionMemberRef, error) {
	id, err := parseID(r, "collectionId")
	if err != nil {
		return CollectionMemberRef{}, err
	}
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return CollectionMemberRef{}, err
	}
	return CollectionMemberRef{CollectionID: id, SeriesID: seriesID}, c.collections.RemoveMember(r.Context(), id, seriesID)
}

// CollectionSelectionResult counts distinct targets after the membership transaction commits.
type CollectionSelectionResult struct {
	Added       int `json:"added"`
	Existing    int `json:"existing"`
	Unavailable int `json:"unavailable"`
}

type CollectionSelectionRequest struct {
	SeriesIDs []int64 `json:"series_ids"`
}

func (c *organizationHTTP) addSelection(r *http.Request, in CollectionSelectionRequest) (CollectionSelectionResult, error) {
	id, err := parseID(r, "collectionId")
	if err != nil {
		return CollectionSelectionResult{}, err
	}
	lib, err := requiredQueryInt(r, "libraryId", 0, math.MaxInt64)
	if err != nil {
		return CollectionSelectionResult{}, err
	}
	added, existing, unavailable, err := c.collections.AddSelection(r.Context(), id, lib, in.SeriesIDs)
	return CollectionSelectionResult{Added: added, Existing: existing, Unavailable: unavailable}, err
}
