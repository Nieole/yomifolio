package api

import (
	"fmt"
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

// mountSeriesFavorites serves the favorite flag of a shelf selection inside the shared /api/series
// subrouter.
func (c *catalogMaintenanceHTTP) mountSeriesFavorites(r chi.Router) {
	jsonBodyRoute(r, http.MethodPost, "/bulk-update", http.StatusOK, nil, c.bulkUpdateSeries)
}

// BulkUpdateSeriesRequest sets the favorite flag of the series it names; without is_favorite it
// changes nothing.
type BulkUpdateSeriesRequest struct {
	SeriesIDs  []int64 `json:"series_ids"`
	IsFavorite *bool   `json:"is_favorite"`
}

// SeriesFavoriteUpdate counts the series IDs a favorite change was written for.
type SeriesFavoriteUpdate struct {
	Updated int `json:"updated"`
}

// bulkUpdateSeries writes the favorite flag series by series and stops at the first failure, which
// it answers: the shelf reloads either way, so the series written before it show as they are.
func (c *catalogMaintenanceHTTP) bulkUpdateSeries(r *http.Request, in BulkUpdateSeriesRequest) (SeriesFavoriteUpdate, error) {
	if in.IsFavorite == nil {
		return SeriesFavoriteUpdate{}, nil
	}
	for written, id := range in.SeriesIDs {
		if err := c.store.UpdateSeriesFavorite(r.Context(), database.UpdateSeriesFavoriteParams{IsFavorite: *in.IsFavorite, ID: id}); err != nil {
			return SeriesFavoriteUpdate{}, fmt.Errorf("favorite series %d after %d written: %w", id, written, err)
		}
	}
	return SeriesFavoriteUpdate{Updated: len(in.SeriesIDs)}, nil
}
