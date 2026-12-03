package api

import (
	"net/http"
	"testing"
)

func TestBulkMarkUnreadRejectsDelayedOnlineReplay(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 20)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")
	session.call(http.MethodPost, "/api/books/bulk-progress", map[string]any{
		"book_ids": []int64{book.ID}, "is_read": false, "occurred_at": "2026-10-20T12:00:00Z", "operation_id": "clear-reader",
	}, http.StatusOK, nil)
	if got := reportOutcome(t, session, book.ID, `{"page":15,"updated_at":"2026-10-20T11:00:00Z"}`); got != "unchanged" {
		t.Fatalf("a report older than the clear answered %q", got)
	}
	if got := positionOf(t, store, user, book.ID); got.LastReadPage.Valid || got.LastReadAt.Valid {
		t.Fatalf("cleared position=%+v", got)
	}
}
