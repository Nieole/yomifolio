package api

import (
	"fmt"
	"net/http"
	"path/filepath"
	"slices"
	"testing"

	"yomifolio/internal/database"
)

func TestStaffPicksPreserveSharedShelves(t *testing.T) {
	c, admin, root := collectionRoutes(t)
	mkTestUser(t, c.store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	library, ids := seedFranchiseSeries(t, c.store, 2)
	manual := seedManualCollection(t, c, "Manual")
	smart := insertSmartFilter(t, c.store, library, "Action picks first")
	db := c.store.(*database.SqlStore).DB()
	for _, stmt := range []struct {
		query string
		args  []any
	}{
		{"UPDATE series SET is_favorite=1 WHERE id=?", []any{ids[1]}},
		{"INSERT INTO collection_series(collection_id,series_id) VALUES (?,?)", []any{manual, ids[0]}},
		{"UPDATE smart_filters SET sort_by_field='favorite',sort_dir='desc',active_tag='' WHERE id=?", []any{smart}},
	} {
		if _, err := db.Exec(stmt.query, stmt.args...); err != nil {
			t.Fatal(err)
		}
	}
	check := func(want int64) {
		t.Helper()
		var shelf SmartCollectionSeriesResponse
		reader.call(http.MethodGet, smartViewPath(smart, "/series"), nil, http.StatusOK, &shelf)
		if len(shelf.Items) != 2 || shelf.Items[0].ID != want || !shelf.Items[0].IsFavorite || shelf.Items[1].IsFavorite {
			t.Fatalf("saved shelf: %+v", shelf)
		}
		var members []CollectionSeriesItem
		reader.call(http.MethodGet, collectionPath(manual, "/series"), nil, http.StatusOK, &members)
		if len(members) != 1 || members[0].SeriesID != ids[0] {
			t.Fatalf("manual members: %+v", members)
		}
		var picks SeriesPage
		reader.call(http.MethodGet, "/api/series/search?libraryId=0&staffPicks=true&limit=1", nil, http.StatusOK, &picks)
		if picks.Total != 1 || len(picks.Items) != 1 || picks.Items[0].ID != want {
			t.Fatalf("staff picks: %+v", picks)
		}
	}
	check(ids[1])
	for range 2 {
		if err := database.Migrate(filepath.Join(root, "test.db")); err != nil {
			t.Fatal(err)
		}
		check(ids[1])
	}
	change := func(id int64, on bool) any { return map[string]any{"series_ids": []int64{id}, "is_favorite": on} }
	const update = "/api/series/bulk-update"
	reader.call(http.MethodPost, update, change(ids[1], false), http.StatusForbidden, nil)
	check(ids[1])
	admin.call(http.MethodPost, update, change(ids[1], false), http.StatusOK, nil)
	admin.call(http.MethodPost, update, change(ids[0], true), http.StatusOK, nil)
	check(ids[0])
}

func TestConfirmedStaffPicks(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, s, _ := seedBookFixture(t, store, root, "North", "Good", "01.cbz", 10)
	_, other, _ := seedBookFixture(t, store, root, "South", "Other", "01.cbz", 10)
	bad, err := store.CreateSeries(t.Context(), database.CreateSeriesParams{LibraryID: lib.ID, Name: "Bad", Path: filepath.Join(lib.Path, "Bad")})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB().Exec("CREATE TRIGGER reject_pick BEFORE UPDATE OF is_favorite ON series WHEN OLD.name='Bad' BEGIN SELECT RAISE(ABORT,'blocked'); END"); err != nil {
		t.Fatal(err)
	}
	mkTestUser(t, store, "curator", database.RoleAdmin)
	server := newRouteServer(t, c)
	reader, _ := readerAt(t, server, store, "reader")
	body := map[string]any{"series_ids": []int64{s.ID, bad.ID, other.ID, 999}, "library_id": lib.ID, "is_favorite": true}
	const path = "/api/series/bulk-update"
	reader.call("POST", path, body, 403, nil)
	var got struct {
		Updated   int
		Selection struct{ Succeeded, Failed, Skipped []int64 }
	}
	server.signIn("curator").call("POST", path, body, 200, &got)
	if got.Updated != 1 || !slices.Equal(got.Selection.Succeeded, []int64{s.ID}) || !slices.Equal(got.Selection.Failed, []int64{bad.ID}) || !slices.Equal(got.Selection.Skipped, []int64{other.ID, 999}) {
		t.Fatalf("selection %+v", got)
	}
	for _, id := range []int64{s.ID, bad.ID, other.ID} {
		row, err := store.GetSeries(t.Context(), id)
		if err != nil || row.IsFavorite != (id == s.ID) {
			t.Fatal(row, err)
		}
	}
}

func TestConfirmedSeriesMarks(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, s, b := seedBookFixture(t, store, root, "North", "Good", "01.cbz", 10)
	_, other, _ := seedBookFixture(t, store, root, "South", "Other", "01.cbz", 10)
	bad, err := store.CreateSeries(t.Context(), database.CreateSeriesParams{LibraryID: lib.ID, Name: "Bad", Path: filepath.Join(lib.Path, "Bad")})
	if err != nil {
		t.Fatal(err)
	}
	rejected := seedBookInSeries(t, store, bad, lib.ID, "blocked.cbz", 10)
	if _, err := store.DB().Exec(fmt.Sprintf("CREATE TRIGGER reject_mark BEFORE INSERT ON user_book_progress WHEN NEW.book_id=%d BEGIN SELECT RAISE(ABORT,'blocked'); END", rejected.ID)); err != nil {
		t.Fatal(err)
	}
	reader, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	body := map[string]any{"series_ids": []int64{s.ID, bad.ID, other.ID, 999}, "library_id": lib.ID, "is_read": true, "operation_id": "confirmed"}
	var got struct {
		Committed []int64 `json:"committed_book_ids"`
		Selection struct{ Succeeded, Failed, Skipped []int64 }
	}
	reader.call("POST", "/api/series/bulk-progress", body, 200, &got)
	if !slices.Equal(got.Committed, []int64{b.ID}) || !slices.Equal(got.Selection.Succeeded, []int64{s.ID}) || !slices.Equal(got.Selection.Failed, []int64{bad.ID}) || !slices.Equal(got.Selection.Skipped, []int64{other.ID, 999}) {
		t.Fatalf("selection %+v", got)
	}
}
