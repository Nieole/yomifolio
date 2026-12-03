package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application"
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
// it answers: the shelf reloads either way, so the series written before it show as they are. The
// catalogue of every library it wrote to is refreshed, failure or not.
func (c *catalogMaintenanceHTTP) bulkUpdateSeries(r *http.Request, in BulkUpdateSeriesRequest) (SeriesFavoriteUpdate, error) {
	if in.IsFavorite == nil {
		return SeriesFavoriteUpdate{}, nil
	}
	for written, id := range in.SeriesIDs {
		if err := c.store.UpdateSeriesFavorite(r.Context(), database.UpdateSeriesFavoriteParams{IsFavorite: *in.IsFavorite, ID: id}); err != nil {
			c.refreshSeriesLibraries(r.Context(), in.SeriesIDs[:written])
			return SeriesFavoriteUpdate{}, fmt.Errorf("favorite series %d after %d written: %w", id, written, err)
		}
	}
	c.refreshSeriesLibraries(r.Context(), in.SeriesIDs)
	return SeriesFavoriteUpdate{Updated: len(in.SeriesIDs)}, nil
}

// refreshSeriesLibraries refreshes the catalogue of every library holding one of the series. A series
// that does not exist was not written and is left out; one whose library cannot be read widens the
// refresh to the whole catalogue.
func (c *catalogMaintenanceHTTP) refreshSeriesLibraries(ctx context.Context, seriesIDs []int64) {
	libraries := make([]int64, 0, len(seriesIDs))
	for _, id := range seriesIDs {
		series, err := c.store.GetSeries(ctx, id)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			continue
		case err != nil:
			slog.WarnContext(ctx, "Failed to read the library of a written series; refreshing the whole catalogue", "series_id", id, "error", err)
			c.publish(application.Refresh{Areas: catalogueChanged})
			return
		}
		libraries = append(libraries, series.LibraryID)
	}
	refreshLibraries(c.publish, libraries, catalogueChanged)
}
