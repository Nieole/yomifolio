package api

import (
	"database/sql"
	"errors"
	"net/http"
	"time"

	"yomifolio/internal/reading"
)

func (c *ReaderHTTP) getNextBook(w http.ResponseWriter, r *http.Request) {
	c.getAdjacentBook(w, r, true)
}
func (c *ReaderHTTP) getPrevBook(w http.ResponseWriter, r *http.Request) {
	c.getAdjacentBook(w, r, false)
}

func (c *ReaderHTTP) getAdjacentBook(w http.ResponseWriter, r *http.Request, next bool) {
	id, err := parseID(r, "bookId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid book ID")
		return
	}
	message := "No previous book"
	if next {
		message = "No next book"
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	book, err := c.books.AdjacentView(r.Context(), subject, id, next)
	if err != nil {
		jsonError(w, http.StatusNotFound, message)
		return
	}
	jsonResponse(w, http.StatusOK, readerBookResponse(book))
}

type UpdateProgressRequest struct {
	Page      int64      `json:"page"`
	UpdatedAt *time.Time `json:"updated_at,omitempty"`
	FactID    string     `json:"fact_id,omitempty"`
}

// ProgressOutcome says whether a browser progress report moved the reader's position.
type ProgressOutcome string

const (
	// ProgressUpdated is a report that became the reader's position.
	ProgressUpdated ProgressOutcome = "updated"
	// ProgressUnchanged is a report the position kept out: a replay, a stale report or the same page again.
	ProgressUnchanged ProgressOutcome = "unchanged"
)

// ProgressReportResult is what a browser progress report answers. Mihon's progress route answers its
// own protocol's shape and is not built from this view.
type ProgressReportResult struct {
	Outcome ProgressOutcome `json:"outcome"`
}

func (c *ReaderHTTP) updateBookProgress(r *http.Request, req UpdateProgressRequest) (ProgressReportResult, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return ProgressReportResult{}, err
	}
	result, err := c.positions.RecordPosition(r.Context(), reading.Position{UserID: c.currentUserID(r), BookID: bookID, Page: req.Page, OccurredAt: req.UpdatedAt, FactID: req.FactID})
	if errors.Is(err, sql.ErrNoRows) {
		return ProgressReportResult{}, errBookNotFound
	}
	if err != nil {
		return ProgressReportResult{}, err
	}
	if result.Applied {
		return ProgressReportResult{Outcome: ProgressUpdated}, nil
	}
	return ProgressReportResult{Outcome: ProgressUnchanged}, nil
}

// ReadingTimeRequest reports seconds of active reading in a book.
type ReadingTimeRequest struct {
	Seconds int64 `json:"seconds"`
}

// ReadingTimeRecorded answers a reading time report.
type ReadingTimeRecorded struct {
	Status string `json:"status"`
}

// addBookReadingTime adds the reported seconds to the reader's time in the book. The reader sends it
// with navigator.sendBeacon, which cannot carry the CSRF header, so the route is CSRF exempt
// (isCsrfExempt) and still needs the session cookie.
func (c *ReaderHTTP) addBookReadingTime(r *http.Request, req ReadingTimeRequest) (ReadingTimeRecorded, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return ReadingTimeRecorded{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return ReadingTimeRecorded{}, err
	}
	if err := c.positions.RecordTime(r.Context(), reading.TimeReport{Subject: subject, BookID: bookID, Seconds: req.Seconds}); err != nil {
		return ReadingTimeRecorded{}, err
	}
	return ReadingTimeRecorded{Status: "ok"}, nil
}

type BulkSyncProgressItem struct {
	BookID    int64      `json:"book_id"`
	Page      int64      `json:"page"`
	UpdatedAt *time.Time `json:"updated_at,omitempty"`
	FactID    string     `json:"fact_id,omitempty"`
}

type BulkSyncProgressRequest struct {
	Items []BulkSyncProgressItem `json:"items"`
}

// BulkSyncProgressResultItem is how one report of an offline sync ended.
type BulkSyncProgressResultItem struct {
	BookID int64              `json:"book_id"`
	Status reading.SyncStatus `json:"status"`
	Page   int64              `json:"page,omitempty"`
}

// BulkSyncProgressResult answers an offline sync: how many reports moved a position, and how each
// report ended, in the order they were sent.
type BulkSyncProgressResult struct {
	Updated int                          `json:"updated"`
	Results []BulkSyncProgressResultItem `json:"results"`
}

// bulkSyncBookProgress translates the ordered offline reports into the reading use case.
func (c *ReaderHTTP) bulkSyncBookProgress(r *http.Request, req BulkSyncProgressRequest) (BulkSyncProgressResult, error) {
	positions := make([]reading.Position, 0, len(req.Items))
	for _, item := range req.Items {
		positions = append(positions, reading.Position{UserID: c.currentUserID(r), BookID: item.BookID, Page: item.Page, OccurredAt: item.UpdatedAt, FactID: item.FactID})
	}
	synced := c.positions.SyncPositions(r.Context(), positions)
	result := BulkSyncProgressResult{Results: make([]BulkSyncProgressResultItem, 0, len(synced))}
	for _, item := range synced {
		if item.Status == reading.SyncUpdated {
			result.Updated++
		}
		result.Results = append(result.Results, BulkSyncProgressResultItem{BookID: item.BookID, Status: item.Status, Page: item.Page})
	}
	return result, nil
}
