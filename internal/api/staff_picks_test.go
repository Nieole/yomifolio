package api

import (
	"net/http"
	"path/filepath"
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
