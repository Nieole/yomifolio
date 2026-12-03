package seriesediting

import (
	"context"
	"log/slog"

	"yomifolio/internal/database"
	"yomifolio/internal/seriesmeta"
)

// SelectionTransaction owns one atomic incremental edit across the selected series.
type SelectionTransaction interface {
	seriesmeta.SelectionQueries
	ExistingSeries(context.Context, []int64) ([]database.SelectedSeries, error)
}

// SelectionStore separates atomic metadata changes from best-effort statistics refreshes.
type SelectionStore interface {
	EditSelection(context.Context, func(SelectionTransaction) error) error
	RefreshSeriesStats(context.Context, int64) error
}

// SelectionResult records the committed selection and any later statistics failures.
// Updated retains the public requested count, including duplicate and absent IDs.
type SelectionResult struct {
	Updated   int
	Committed bool
	SeriesIDs []int64
	// LibraryIDs are the libraries holding the committed series, each once, read in the edit's
	// transaction: the caller announces whose catalogue changed.
	LibraryIDs       []int64
	RefreshFailedIDs []int64
}

// SelectionService owns incremental editing and its post-commit projection effects.
type SelectionService struct {
	store      SelectionStore
	invalidate func()
}

// NewSelection accepts only selection storage and the metadata cache invalidation effect.
func NewSelection(store SelectionStore, invalidate func()) *SelectionService {
	return &SelectionService{store: store, invalidate: invalidate}
}

// Edit commits the whole selection or nothing; subsequent refresh failures never undo metadata.
func (s *SelectionService) Edit(ctx context.Context, ids []int64, input seriesmeta.SelectionInput) (SelectionResult, error) {
	result := SelectionResult{SeriesIDs: []int64{}, RefreshFailedIDs: []int64{}}
	if len(ids) == 0 {
		return result, nil
	}
	var edited []database.SelectedSeries
	err := s.store.EditSelection(ctx, func(q SelectionTransaction) error {
		if err := seriesmeta.EditSelection(ctx, q, ids, input); err != nil {
			return err
		}
		var err error
		edited, err = q.ExistingSeries(ctx, ids)
		return err
	})
	if err != nil {
		return result, err
	}
	seenLibrary := make(map[int64]bool)
	for _, series := range edited {
		result.SeriesIDs = append(result.SeriesIDs, series.ID)
		if !seenLibrary[series.LibraryID] {
			seenLibrary[series.LibraryID] = true
			result.LibraryIDs = append(result.LibraryIDs, series.LibraryID)
		}
	}
	result.Committed = true
	result.Updated = len(ids)
	for _, id := range result.SeriesIDs {
		if err := s.store.RefreshSeriesStats(ctx, id); err != nil {
			result.RefreshFailedIDs = append(result.RefreshFailedIDs, id)
			slog.WarnContext(ctx, "refresh series stats after bulk edit failed", "series_id", id, "error", err)
		}
	}
	if s.invalidate != nil {
		s.invalidate()
	}
	return result, nil
}
