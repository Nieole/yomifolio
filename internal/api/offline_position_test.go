package api

import (
	"context"
	"net/http"
	"testing"
	"time"
)

// TestOfflineTransportsShareOccurrenceAndActivityMatrix: the offline queue replays through the bulk
// sync route, or book by book through the single report route when that fails; both apply the same
// occurrence rules and leave the same position and activity.
func TestOfflineTransportsShareOccurrenceAndActivityMatrix(t *testing.T) {
	pinLocalZone(t, "CST", 8*3600)
	for _, transport := range []string{"bulk", "fallback"} {
		t.Run(transport, func(t *testing.T) {
			c, store, _, rootDir := newTestController(t)
			_, _, book := seedBookFixture(t, store, rootDir, "Library", "Series", "book.cbz", 20)
			session, user := readerAt(t, newRouteServer(t, c), store, "reader")
			reports := []struct {
				page    int64
				at, id  string
				applied bool
			}{
				{10, "2026-10-19T23:30:00Z", "A", true},
				{4, "2026-10-20T23:30:00Z", "B", true},
				{4, "2026-10-21T23:30:00Z", "C", true},
				{4, "2026-10-23T23:30:00Z", "C", false},
				{18, "2026-10-18T23:30:00Z", "stale", false},
				{4, "2026-10-21T23:30:00Z", "", false},
			}
			for _, report := range reports {
				item := map[string]any{"page": report.page, "updated_at": report.at, "fact_id": report.id}
				if transport == "bulk" {
					item["book_id"] = book.ID
					var response struct {
						Updated int `json:"updated"`
					}
					session.call(http.MethodPost, "/api/books/bulk-progress/sync", map[string]any{"items": []any{item}}, http.StatusOK, &response)
					if (response.Updated == 1) != report.applied {
						t.Fatalf("report=%+v updated=%d", report, response.Updated)
					}
				} else if got := reportOutcome(t, session, book.ID, item); (got == "updated") != report.applied {
					t.Fatalf("report=%+v outcome=%q", report, got)
				}
			}
			at := time.Date(2026, 10, 21, 23, 30, 0, 0, time.UTC)
			if got := positionOf(t, store, user, book.ID); got.LastReadPage.Int64 != 4 || !got.LastReadAt.Time.Equal(at) {
				t.Fatalf("progress=%+v at=%v", got.LastReadPage, got.LastReadAt)
			}
			days, err := store.GetActivityHeatmap(context.Background(), "2026-10-01")
			if err != nil || len(days) != 3 {
				t.Fatalf("activity days=%+v err=%v", days, err)
			}
			wantDays := []string{"2026-10-20", "2026-10-21", "2026-10-22"}
			for i, day := range days {
				if day.Date != wantDays[i] {
					t.Fatalf("days=%+v", days)
				}
			}
			stats, err := store.GetUserPeriodStats(context.Background(), user.ID, 2026, 10)
			if err != nil || stats.Pages != 18 || stats.ActiveDays != 3 {
				t.Fatalf("stats=%+v err=%v", stats, err)
			}
		})
	}
}
