package api

import (
	"context"
	"net/http"
	"strconv"
	"testing"

	"yomifolio/internal/database"
)

func TestUnknownReadMarksRemainCompletedWithoutPagesInSeriesResponses(t *testing.T) {
	controller, store, _, _ := newTestController(t)
	_, series, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 0)
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, controller).signIn("reader")
	session.call(http.MethodPost, "/api/books/bulk-progress", map[string]any{
		"book_ids": []int64{book.ID}, "is_read": true, "occurred_at": "2026-10-20T10:00:00Z", "operation_id": "unknown",
	}, http.StatusOK, nil)
	for _, pageCount := range []int64{0, 20} {
		if _, err := store.DB().Exec(`UPDATE books SET page_count=? WHERE id=?`, pageCount, book.ID); err != nil {
			t.Fatal(err)
		}
		if err := store.RefreshSeriesDerivedData(context.Background(), series.ID); err != nil {
			t.Fatal(err)
		}
		var response SeriesContextResponse
		session.call(http.MethodGet, "/api/series/"+strconv.FormatInt(series.ID, 10)+"/context", nil, http.StatusOK, &response)
		if len(response.Books) != 1 || !response.Books[0].IsRead || response.Books[0].LastReadPage != nil || response.Continue.ReadPages != 0 || response.Continue.ReadBooks != 1 {
			t.Fatalf("pageCount=%d response=%+v", pageCount, response)
		}
	}
}
