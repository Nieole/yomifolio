package api

import (
	"testing"
	"time"
)

func TestHistoryByReaderAndOccurrence(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, s, a := seedBookFixture(t, store, root, "North", "Prism", "01.cbz", 10)
	b := seedBookInSeries(t, store, s, lib.ID, "02.cbz", 10)
	_, _, d := seedBookFixture(t, store, root, "South", "Prism", "03.cbz", 10)
	server := newRouteServer(t, c)
	alice, _ := readerAt(t, server, store, "alice")
	bob, _ := readerAt(t, server, store, "bob")
	const at = "2026-10-20T12:00:00Z"
	alice.call("POST", "/api/books/bulk-progress", map[string]any{"book_ids": []int64{b.ID, d.ID}, "is_read": true, "occurred_at": at}, 200, nil)
	alice.call("POST", progressPath(a.ID), map[string]any{"page": 4, "updated_at": "2026-10-20T11:00:00Z"}, 200, nil)
	type book struct {
		ID     int64
		Read   *time.Time
		Marked *time.Time
	}
	type series struct {
		Library   string
		Books     []book
		Completed bool
	}
	type result struct {
		Total int
		Items []series
	}
	get := func(who *routeSession, q string) result {
		var got result
		who.call("GET", "/api/history?"+q, nil, 200, &got)
		return got
	}
	if got := get(bob, ""); got.Total != 0 || got.Items == nil {
		t.Fatalf("other account: %+v", got)
	}
	first := get(alice, "limit=1")
	if first.Total != 2 || len(first.Items) != 1 || first.Items[0].Library != "North" || first.Items[0].Completed {
		t.Fatalf("tie: %+v", first)
	}
	books := first.Items[0].Books
	if len(books) != 2 || books[0].ID != b.ID || books[0].Read != nil || books[0].Marked == nil || books[0].Marked.UTC().Format(time.RFC3339) != at || books[1].ID != a.ID || books[1].Read == nil || books[1].Read.UTC().Hour() != 11 {
		t.Fatalf("events: %+v", books)
	}
	if got := get(alice, "limit=1&page=2"); len(got.Items) != 1 || got.Items[0].Library != "South" {
		t.Fatalf("second: %+v", got)
	}
	if got := get(alice, "q=03&status=completed"); got.Total != 1 || !got.Items[0].Completed {
		t.Fatalf("search: %+v", got)
	}
	alice.call("POST", progressPath(d.ID), map[string]any{"page": 2, "updated_at": "2026-10-21T10:00:00Z"}, 200, nil)
	if got := get(alice, "status=reading&q=prism"); got.Total != 2 || got.Items[0].Library != "South" || got.Items[0].Books[0].Marked == nil || got.Items[0].Books[0].Read == nil {
		t.Fatalf("reread: %+v", got)
	}
}
