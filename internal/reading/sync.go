package reading

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
)

// SyncStatus is how one report of a sync ended.
type SyncStatus string

const (
	// SyncUpdated is a report that became the reader's position.
	SyncUpdated SyncStatus = "updated"
	// SyncSkippedStale is a report the server's newer position keeps out.
	SyncSkippedStale SyncStatus = "skipped_stale"
	// SyncSkippedUnchanged is a replay or the same position again.
	SyncSkippedUnchanged SyncStatus = "skipped_unchanged"
	// SyncNotFound is a report on a book that does not exist.
	SyncNotFound SyncStatus = "not_found"
	// SyncInvalid is a report without a book, or one that could not be recorded; the client keeps it.
	SyncInvalid SyncStatus = "invalid"
)

// SyncResult retains one input's outcome without aborting independent later inputs.
type SyncResult struct {
	BookID   int64
	Status   SyncStatus
	Page     int64
	Warnings []error
}

// SyncPositions applies the same position use case in input order, retaining partial success.
func (s *Service) SyncPositions(ctx context.Context, positions []Position) []SyncResult {
	results := make([]SyncResult, 0, len(positions))
	for _, position := range positions {
		item := SyncResult{BookID: position.BookID}
		if position.BookID <= 0 {
			item.Status = SyncInvalid
		} else {
			result, err := s.RecordPosition(ctx, position)
			item.Page, item.Warnings = result.Page, result.Warnings
			switch {
			case errors.Is(err, sql.ErrNoRows):
				item.Status = SyncNotFound
			case err != nil:
				slog.ErrorContext(ctx, "Reading position sync failed", "user_id", position.UserID, "book_id", position.BookID, "error", err)
				item.Status = SyncInvalid
			case result.Applied:
				item.Status = SyncUpdated
			case result.Stale:
				item.Status = SyncSkippedStale
			default:
				item.Status = SyncSkippedUnchanged
			}
		}
		results = append(results, item)
	}
	return results
}
