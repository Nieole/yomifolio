package organize_test

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"yomifolio/internal/database"
	"yomifolio/internal/organize"
	"yomifolio/internal/reading"
)

func TestOrderedReadingListsOwnMembershipAndAtomicReorder(t *testing.T) {
	store, _ := newCollections(t)
	ctx := context.Background()
	db := store.(*database.SqlStore).DB()
	if _, err := db.Exec(`INSERT INTO libraries(id,name,path) VALUES(1,'Library','library'); INSERT INTO series(id,library_id,name,path) VALUES(1,1,'Alpha','a'),(2,1,'Beta','b')`); err != nil {
		t.Fatal(err)
	}
	lists := organize.NewReadingLists(store)
	list, err := lists.Create(ctx, "  Order  ", " description ")
	if err != nil || list.Name != "Order" || list.Description != "description" {
		t.Fatalf("create=%+v err=%v", list, err)
	}
	a, err := lists.Add(ctx, list.ID, 1, " first ")
	if err != nil {
		t.Fatal(err)
	}
	b, err := lists.Add(ctx, list.ID, 2, "")
	if err != nil {
		t.Fatal(err)
	}
	again, err := lists.Add(ctx, list.ID, 1, "edited")
	if err != nil || again.ID != a.ID || again.SortOrder != a.SortOrder {
		t.Fatalf("duplicate=%+v %v", again, err)
	}
	if err := lists.Reorder(ctx, list.ID, []int64{b.ID, 999}); !errors.Is(err, organize.ErrReadingListItemMissing) {
		t.Fatalf("bad reorder=%v", err)
	}
	items, err := lists.Items(ctx, readerSubject(t, 0), list.ID)
	if err != nil || len(items) != 2 || items[0].ID != a.ID {
		t.Fatalf("rollback=%+v %v", items, err)
	}
	if err := lists.Reorder(ctx, list.ID, []int64{b.ID, a.ID}); err != nil {
		t.Fatal(err)
	}
	items, err = lists.Items(ctx, readerSubject(t, 0), list.ID)
	if err != nil || items[0].ID != b.ID || items[1].Note != "edited" {
		t.Fatalf("order=%+v %v", items, err)
	}
	if err := lists.Remove(ctx, list.ID, b.ID); err != nil {
		t.Fatal(err)
	}
	page, err := lists.Page(ctx, readerSubject(t, 0), list.ID, 1, 0)
	if err != nil || page.Total != 1 || page.Rows[0].ItemID != a.ID {
		t.Fatalf("page=%+v %v", page, err)
	}
	if _, err := lists.Update(ctx, list.ID, "Renamed", "changed"); err != nil {
		t.Fatal(err)
	}
	got, err := lists.Get(ctx, list.ID)
	if err != nil || got.Name != "Renamed" {
		t.Fatalf("get=%+v %v", got, err)
	}
	if err := lists.Delete(ctx, list.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := lists.Get(ctx, list.ID); !errors.Is(err, organize.ErrReadingListMissing) {
		t.Fatalf("delete=%v", err)
	}
}

func TestReadingListProgressFollowsReaderFactsAndNeverCreatesActivity(t *testing.T) {
	store, _ := newCollections(t)
	ctx := context.Background()
	db := store.(*database.SqlStore).DB()
	if _, err := db.Exec(`INSERT INTO libraries(id,name,path) VALUES(1,'Library','library'); INSERT INTO series(id,library_id,name,path) VALUES(1,1,'Series','series'); INSERT INTO books(id,library_id,series_id,name,path,page_count,size,file_modified_at) VALUES(1,1,1,'01','one',10,1,CURRENT_TIMESTAMP),(2,1,1,'02','two',0,1,CURRENT_TIMESTAMP); INSERT INTO users(id,username,password_hash,role) VALUES(1,'one','x','admin'),(2,'two','x','user')`); err != nil {
		t.Fatal(err)
	}
	lists := organize.NewReadingLists(store)
	list, err := lists.Create(ctx, "Order", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = lists.Add(ctx, list.ID, 1, ""); err != nil {
		t.Fatal(err)
	}
	writes := reading.New(store, nil)
	at := time.Date(2026, 10, 20, 10, 0, 0, 0, time.UTC)
	if _, err = writes.MarkSeries(ctx, reading.MarkSeriesInput{SeriesIDs: []int64{1}, IsRead: true, OccurredAt: &at}); err != nil {
		t.Fatal(err)
	}
	assertProgress := func(uid, started, completed, next int64) {
		t.Helper()
		items, err := lists.Items(ctx, readerSubject(t, uid), list.ID)
		if err != nil || len(items) != 1 || items[0].ReadBooks != started || items[0].CompletedBooks != completed || items[0].TotalBooks != 2 || items[0].NextBookID != next {
			t.Fatalf("user=%d items=%+v err=%v", uid, items, err)
		}
		page, err := lists.Page(ctx, readerSubject(t, uid), list.ID, 1, 0)
		if err != nil || page.Total != 1 || len(page.Rows) != 1 || page.Rows[0].NextBookID != next {
			t.Fatalf("user=%d page=%+v err=%v", uid, page, err)
		}
	}
	assertProgress(0, 2, 2, 1)
	assertProgress(1, 0, 0, 1)
	if _, err = writes.MarkSeries(ctx, reading.MarkSeriesInput{UserID: 1, SeriesIDs: []int64{1}, IsRead: true, OccurredAt: &at}); err != nil {
		t.Fatal(err)
	}
	assertProgress(1, 2, 2, 1)
	assertProgress(2, 0, 0, 1)
	subject, err := reading.UserSubject(1)
	if err != nil {
		t.Fatal(err)
	}
	unknown, err := reading.NewQueries(store).BookView(ctx, subject, 2)
	if err != nil || !unknown.State.IsRead || unknown.State.LastReadPage.Valid {
		t.Fatalf("unknown=%+v err=%v", unknown, err)
	}
	later := at.Add(time.Hour)
	if _, err = writes.RecordPosition(ctx, reading.Position{UserID: 1, BookID: 1, Page: 3, OccurredAt: &later}); err != nil {
		t.Fatal(err)
	}
	assertProgress(1, 2, 1, 1)
	later = later.Add(time.Hour)
	if _, err = writes.MarkBooks(ctx, reading.MarkBooksInput{UserID: 1, BookIDs: []int64{1}, IsRead: false, OccurredAt: &later}); err != nil {
		t.Fatal(err)
	}
	before, err := store.GetUserActivityHeatmap(ctx, 1, "+0 hours")
	if err != nil {
		t.Fatal(err)
	}
	assertProgress(1, 1, 1, 1)
	after, err := store.GetUserActivityHeatmap(ctx, 1, "+0 hours")
	if err != nil || !reflect.DeepEqual(before, after) {
		t.Fatalf("read activity before=%+v after=%+v err=%v", before, after, err)
	}
	// Deleting a catalogued member leaves a readable empty list with stable list identity.
	if err := store.DeleteSeries(ctx, 1); err != nil {
		t.Fatal(err)
	}
	page, err := lists.Page(ctx, readerSubject(t, 1), list.ID, 10, 0)
	if err != nil || page.List.ID != list.ID || page.Total != 0 || len(page.Rows) != 0 {
		t.Fatalf("deleted member=%+v err=%v", page, err)
	}
}

func TestReadingListTargetsFollowCanonicalSeriesBookOrderAcrossModes(t *testing.T) {
	store, _ := newCollections(t)
	ctx := context.Background()
	db := store.(*database.SqlStore).DB()
	if _, err := db.Exec(`
INSERT INTO libraries(id,name,path) VALUES(1,'Library','library');
INSERT INTO series(id,library_id,name,path) VALUES(1,1,'Series','series'),(2,1,'Empty','empty');
INSERT INTO books(id,library_id,series_id,name,path,volume,sort_number,page_count,size,file_modified_at) VALUES
(1,1,1,'第160局 5决.cbz','160','第1卷',160,10,1,'2026-01-01 01:00:00'),
(2,1,1,'第5局 惨败.cbz','5','第1卷',5,10,1,'2026-01-01 03:00:00'),
(3,1,1,'第4局 愚弄.cbz','4','第1卷',4,10,1,'2026-01-01 02:00:00'),
(4,1,1,'aaa 第999局.cbz','alpha','第1卷',999,10,1,'2026-01-01 04:00:00'),
(5,1,1,'附录.cbz','extra','第1卷',NULL,10,1,'2026-01-01 05:00:00'),
(6,1,1,'第1局.cbz','v2-1','第2卷',1,10,1,'2025-12-01 00:00:00')`); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, 1); err != nil {
		t.Fatal(err)
	}
	lists := organize.NewReadingLists(store)
	list, err := lists.Create(ctx, "Order", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, sid := range []int64{1, 2} {
		if _, err := lists.Add(ctx, list.ID, sid, ""); err != nil {
			t.Fatal(err)
		}
	}
	assertTarget := func(label string, want int64) {
		t.Helper()
		items, err := lists.Items(ctx, readerSubject(t, 0), list.ID)
		if err != nil || len(items) != 2 || items[0].NextBookID != want || items[1].NextBookID != 0 {
			t.Fatalf("%s: items=%+v err=%v want target=%d and empty=0", label, items, err, want)
		}
		page, err := lists.Page(ctx, readerSubject(t, 0), list.ID, 10, 0)
		if err != nil || len(page.Rows) != 2 || page.Rows[0].NextBookID != want || page.Rows[1].NextBookID != 0 {
			t.Fatalf("%s: page=%+v err=%v want target=%d and empty=0", label, page, err, want)
		}
	}

	// auto: Vol 1 (4 -> 5 -> 160 -> 999 -> unnumbered 附录), then Vol 2 (1), then fallback to first (4).
	assertTarget("auto initial", 3)
	writes := reading.New(store, nil)
	for _, step := range []struct {
		ids  []int64
		want int64
	}{
		{[]int64{3}, 2},
		{[]int64{2}, 1},
		{[]int64{1}, 4},
		{[]int64{4}, 5},
		{[]int64{5}, 6},
		{[]int64{6}, 3},
	} {
		if _, err := writes.MarkBooks(ctx, reading.MarkBooksInput{BookIDs: step.ids, IsRead: true}); err != nil {
			t.Fatal(err)
		}
		assertTarget("auto progression", step.want)
	}

	// Reset read state to verify mode switches immediately redirect next_book_id.
	if _, err := writes.MarkSeries(ctx, reading.MarkSeriesInput{SeriesIDs: []int64{1}, IsRead: false}); err != nil {
		t.Fatal(err)
	}

	// natural: "aaa 第999局.cbz" (id=4) sorts first in Vol 1.
	if _, err := db.Exec(`UPDATE series SET book_sort_mode = 'natural' WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, 1); err != nil {
		t.Fatal(err)
	}
	assertTarget("natural", 4)

	// modified_at: oldest mtime inside Vol 1 is id=1 (Vol 2 stays after Vol 1 despite older mtime).
	if _, err := db.Exec(`UPDATE series SET book_sort_mode = 'modified_at' WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, 1); err != nil {
		t.Fatal(err)
	}
	assertTarget("modified_at", 1)

	// manual: id=2 pinned first; marking id=2 read moves to next canonical book (id=3);
	// marking all read falls back to canonical first (id=2).
	if _, err := db.Exec(`UPDATE series SET book_sort_mode = 'manual' WHERE id = 1; UPDATE books SET manual_order = 10 WHERE id = 2`); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, 1); err != nil {
		t.Fatal(err)
	}
	assertTarget("manual initial", 2)
	if _, err := writes.MarkBooks(ctx, reading.MarkBooksInput{BookIDs: []int64{2}, IsRead: true}); err != nil {
		t.Fatal(err)
	}
	assertTarget("manual second", 3)
	if _, err := writes.MarkSeries(ctx, reading.MarkSeriesInput{SeriesIDs: []int64{1}, IsRead: true}); err != nil {
		t.Fatal(err)
	}
	assertTarget("manual all-completed fallback", 2)
}
