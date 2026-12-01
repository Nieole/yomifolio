package api

import (
	"errors"
	"log/slog"
	"net/http"
	"time"

	"yomifolio/internal/reading"
)

type BulkUpdateBookProgressRequest struct {
	BookIDs     []int64    `json:"book_ids"`
	IsRead      bool       `json:"is_read"`
	OccurredAt  *time.Time `json:"occurred_at,omitempty"`
	OperationID string     `json:"operation_id,omitempty"`
}

type BulkUpdateSeriesProgressRequest struct {
	SeriesIDs   []int64    `json:"series_ids"`
	IsRead      bool       `json:"is_read"`
	OccurredAt  *time.Time `json:"occurred_at,omitempty"`
	OperationID string     `json:"operation_id,omitempty"`
}

// ReadMarkResult answers a read-state mark: the books it wrote (a replay or an empty selection
// writes none), and how many reading activity records failed beside them.
type ReadMarkResult struct {
	Updated          int     `json:"updated"`
	CommittedBookIDs []int64 `json:"committed_book_ids"`
	Warnings         int     `json:"warnings"`
}

// ReadMarksIncomplete is the detail of a mark that failed after committing some of its books.
type ReadMarksIncomplete struct {
	CommittedBookIDs []int64 `json:"committed_book_ids"`
}

// readMarksIncompleteError is a mark that failed after committing committed (possibly none).
type readMarksIncompleteError struct {
	committed []int64
	err       error
}

func (e *readMarksIncompleteError) Error() string { return "read marks incomplete: " + e.err.Error() }
func (e *readMarksIncompleteError) Unwrap() error { return e.err }

func (c *ReaderHTTP) bulkUpdateBookProgress(r *http.Request, req BulkUpdateBookProgressRequest) (ReadMarkResult, error) {
	result, err := c.positions.MarkBooks(r.Context(), reading.MarkBooksInput{UserID: c.currentUserID(r), BookIDs: req.BookIDs, IsRead: req.IsRead, OccurredAt: req.OccurredAt, OperationID: req.OperationID})
	return markResultOf(r, result, err)
}

func (c *ReaderHTTP) bulkUpdateSeriesProgress(r *http.Request, req BulkUpdateSeriesProgressRequest) (ReadMarkResult, error) {
	result, err := c.positions.MarkSeries(r.Context(), reading.MarkSeriesInput{UserID: c.currentUserID(r), SeriesIDs: req.SeriesIDs, IsRead: req.IsRead, OccurredAt: req.OccurredAt, OperationID: req.OperationID})
	return markResultOf(r, result, err)
}

// markResultOf answers a mark use case's result. A failure past the limit check may have committed
// earlier batches, so it is refused with the books that were.
func markResultOf(r *http.Request, result reading.MarkResult, err error) (ReadMarkResult, error) {
	switch {
	case err == nil:
		return ReadMarkResult{Updated: len(result.CommittedBookIDs), CommittedBookIDs: result.CommittedBookIDs, Warnings: len(result.Warnings)}, nil
	case errors.Is(err, reading.ErrMarkLimit):
		return ReadMarkResult{}, err
	default:
		slog.ErrorContext(r.Context(), "Bulk progress update incomplete", "committed", len(result.CommittedBookIDs), "error", err)
		return ReadMarkResult{}, &readMarksIncompleteError{committed: result.CommittedBookIDs, err: err}
	}
}
