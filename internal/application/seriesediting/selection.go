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
	TrySeriesEdit(context.Context, func() error) (bool, error)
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
	// LibraryIDs are the library of each committed series, alongside SeriesIDs and so repeating
	// a library that holds several, read in the edit's transaction: the caller announces whose
	// catalogue changed.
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
	for _, series := range edited {
		result.SeriesIDs = append(result.SeriesIDs, series.ID)
		result.LibraryIDs = append(result.LibraryIDs, series.LibraryID)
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

type MaintenanceResult struct {
	Targets                                           []database.SelectedSeries
	Saved, Failed, Skipped, RefreshFailed, LibraryIDs []int64
}

// Maintain resolves only supplied IDs. Preview reads the same scope without reserving it.
func (s *SelectionService) Maintain(ctx context.Context, libraryID int64, ids []int64, input seriesmeta.SelectionInput, execute bool) (MaintenanceResult, error) {
	r := MaintenanceResult{Saved: []int64{}, Failed: []int64{}, Skipped: []int64{}, RefreshFailed: []int64{}}
	err := s.store.EditSelection(ctx, func(q SelectionTransaction) error {
		rows, err := q.ExistingSeries(ctx, ids)
		if err != nil {
			return err
		}
		eligible := make(map[int64]database.SelectedSeries, len(rows))
		for _, row := range rows {
			if (libraryID == 0 || libraryID == row.LibraryID) && !input.BlockedByLock(row) {
				eligible[row.ID] = row
			}
		}
		seen := make(map[int64]bool, len(ids))
		for _, id := range ids {
			if seen[id] {
				continue
			}
			seen[id] = true
			target, ok := eligible[id]
			if !ok {
				r.Skipped = append(r.Skipped, id)
				continue
			}
			if !execute {
				r.Targets = append(r.Targets, target)
				continue
			}
			saved, err := q.TrySeriesEdit(ctx, func() error {
				return seriesmeta.EditSelection(ctx, q, []int64{id}, input)
			})
			if err != nil {
				return err
			}
			if !saved {
				r.Failed = append(r.Failed, id)
				continue
			}
			r.Saved = append(r.Saved, id)
			r.LibraryIDs = append(r.LibraryIDs, target.LibraryID)
		}
		return nil
	})
	if err != nil {
		return MaintenanceResult{}, err
	}
	if len(r.Saved) > 0 && s.invalidate != nil {
		s.invalidate()
	}
	for _, id := range r.Saved {
		if err := s.store.RefreshSeriesStats(ctx, id); err != nil {
			r.RefreshFailed = append(r.RefreshFailed, id)
			slog.WarnContext(ctx, "refresh series stats after maintenance failed", "series_id", id, "error", err)
		}
	}
	return r, nil
}
