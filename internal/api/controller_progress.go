package api

import (
	"database/sql"
	"encoding/json"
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

// ReadingTimeRequest 是阅读时长增量上报体（活跃阅读秒数）。
type ReadingTimeRequest struct {
	Seconds int64 `json:"seconds"`
}

// addBookReadingTime 累加当前用户在某书的活跃阅读秒数。经 navigator.sendBeacon 上报（CSRF 豁免，见 isCsrfExempt），
// 仍要求有效会话；未登录（首启/单用户）静默接受不落库。
func (c *ReaderHTTP) addBookReadingTime(w http.ResponseWriter, r *http.Request) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid book ID")
		return
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	var req ReadingTimeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if err := c.positions.RecordTime(r.Context(), reading.TimeReport{Subject: subject, BookID: bookID, Seconds: req.Seconds}); err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to record reading time")
		return
	}
	jsonResponse(w, http.StatusOK, map[string]string{"status": "ok"})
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

type UpsertReadingBookmarkRequest struct {
	Page int64  `json:"page"`
	Note string `json:"note"`
}

func (c *ReaderHTTP) listReadingBookmarks(w http.ResponseWriter, r *http.Request) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid book ID")
		return
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	items, err := c.bookmarks.List(r.Context(), subject, bookID)
	if err != nil {
		if errors.Is(err, reading.ErrBookmarkBookUnavailable) {
			jsonError(w, http.StatusNotFound, "Book not found")
		} else {
			jsonError(w, http.StatusInternalServerError, "Failed to load reading bookmarks")
		}
		return
	}
	jsonResponse(w, http.StatusOK, items)
}

func (c *ReaderHTTP) upsertReadingBookmark(w http.ResponseWriter, r *http.Request) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid book ID")
		return
	}

	var req UpsertReadingBookmarkRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}

	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	item, err := c.bookmarks.Save(r.Context(), reading.BookmarkInput{
		Subject: subject,
		BookID:  bookID,
		Page:    req.Page,
		Note:    req.Note,
	})
	if err != nil {
		if errors.Is(err, reading.ErrBookmarkBookUnavailable) {
			jsonError(w, http.StatusNotFound, "Book not found")
		} else {
			jsonError(w, http.StatusInternalServerError, "Failed to save reading bookmark")
		}
		return
	}
	jsonResponse(w, http.StatusOK, item)
}

func (c *ReaderHTTP) deleteReadingBookmark(w http.ResponseWriter, r *http.Request) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid book ID")
		return
	}
	bookmarkID, err := parseID(r, "bookmarkId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid bookmark ID")
		return
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	err = c.bookmarks.Delete(r.Context(), subject, bookID, bookmarkID)
	if err != nil {
		if errors.Is(err, reading.ErrBookmarkNotFound) {
			jsonError(w, http.StatusNotFound, "Bookmark not found")
		} else {
			jsonError(w, http.StatusInternalServerError, "Failed to delete reading bookmark")
		}
		return
	}
	jsonResponse(w, http.StatusOK, map[string]string{"status": "Bookmark deleted"})
}
