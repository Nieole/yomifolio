package api

import (
	"context"
	"net/http"
	"strconv"
	"testing"

	"yomifolio/internal/database"
	"yomifolio/internal/organize"
)

func smartViewPath(filterID int64, rest string) string {
	return "/api/collection-views/smart/" + strconv.FormatInt(filterID, 10) + rest
}

// insertSmartFilter saves a smart filter of library libraryID tagged Action, sorted by name.
func insertSmartFilter(t *testing.T, store database.Store, libraryID int64, name string) int64 {
	t.Helper()
	res, err := store.(*database.SqlStore).DB().ExecContext(context.Background(), `
		INSERT INTO smart_filters (library_id, name, active_tag, sort_by_field, sort_dir, page_size)
		VALUES (?, ?, ?, ?, ?, ?)
	`, libraryID, name, "Action", "name", "asc", 30)
	if err != nil {
		t.Fatalf("insert smart filter failed: %v", err)
	}
	id, _ := res.LastInsertId()
	return id
}

// tagSeries tags every series with tag, creating it.
func tagSeries(t *testing.T, store database.Store, tag string, series ...database.Series) {
	t.Helper()
	row, err := store.UpsertTag(context.Background(), tag)
	if err != nil {
		t.Fatalf("UpsertTag failed: %v", err)
	}
	for _, s := range series {
		if err := store.LinkSeriesTag(context.Background(), database.LinkSeriesTagParams{SeriesID: s.ID, TagID: row.ID}); err != nil {
			t.Fatalf("LinkSeriesTag failed: %v", err)
		}
	}
}

func TestCollectionViewsIncludeStaticAndSmartCollections(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	lib, seriesA, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	_, seriesB, _ := seedBookFixture(t, c.store, rootDir, "Library B", "Series Beta", "Beta 01.cbz", 10)

	collectionID := seedManualCollection(t, c, "Manual Picks")
	if _, err := c.store.(*database.SqlStore).DB().ExecContext(context.Background(), `INSERT INTO collection_series (collection_id, series_id) VALUES (?, ?)`, collectionID, seriesA.ID); err != nil {
		t.Fatalf("insert collection_series failed: %v", err)
	}
	tagSeries(t, c.store, "Action", seriesA, seriesB)
	insertSmartFilter(t, c.store, lib.ID, "Action in A")

	var views []CollectionView
	admin.call(http.MethodGet, "/api/collection-views", nil, http.StatusOK, &views)
	if len(views) != 2 {
		t.Fatalf("expected 2 collection views, got %+v", views)
	}
	byKind := map[organize.CollectionViewKind]CollectionView{}
	for _, view := range views {
		byKind[view.Kind] = view
	}
	if manual := byKind[organize.CollectionViewCollection]; manual.Name != "Manual Picks" || manual.SeriesCount != 1 || manual.SourceType != "manual" {
		t.Fatalf("unexpected static collection view: %+v", manual)
	}
	if smart := byKind[organize.CollectionViewSmart]; smart.Name != "Action in A" || smart.SeriesCount != 1 || smart.SourceType != "smart_filter" || smart.LibraryID == nil || *smart.LibraryID != lib.ID {
		t.Fatalf("unexpected smart shelf view: %+v", smart)
	}
}

func TestSmartCollectionSeriesUsesSavedFilter(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	lib, seriesA, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	_, seriesB, _ := seedBookFixture(t, c.store, rootDir, "Library B", "Series Beta", "Beta 01.cbz", 10)
	tagSeries(t, c.store, "Action", seriesA, seriesB)
	filterID := insertSmartFilter(t, c.store, lib.ID, "Action in A")

	var payload SmartCollectionSeriesResponse
	admin.call(http.MethodGet, smartViewPath(filterID, "/series"), nil, http.StatusOK, &payload)
	if payload.Total != 1 || len(payload.Items) != 1 || payload.Items[0].ID != seriesA.ID || payload.Items[0].Name != "Series Alpha" {
		t.Fatalf("expected only library A action series, got %+v", payload)
	}
	if payload.Filter.ID != filterID || payload.Kind != organize.CollectionViewSmart || payload.ViewID != "smart:"+strconv.FormatInt(filterID, 10) || payload.ViewName != "Action in A" {
		t.Fatalf("unexpected smart shelf payload metadata: %+v", payload)
	}

	// Members are shelf items, not query rows: nullable fields answer null, not {String, Valid}.
	var raw struct {
		Items []map[string]any `json:"items"`
	}
	admin.call(http.MethodGet, smartViewPath(filterID, "/series"), nil, http.StatusOK, &raw)
	member := raw.Items[0]
	for _, field := range []string{"title", "cover_path", "last_read_at"} {
		if value, present := member[field]; !present || value != nil {
			t.Errorf("member %s = %#v, want null", field, value)
		}
	}
	for _, field := range []string{"actual_book_count", "tags_string", "read_count"} {
		if _, present := member[field]; present {
			t.Errorf("member carries the query column %s: %#v", field, member)
		}
	}
}

func TestSmartCollectionSeriesUsesAdvancedRules(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	store := c.store
	lib, unreadMatch, _ := seedBookFixture(t, store, rootDir, "Library A", "Unread Match", "Unread 01.cbz", 10)
	_, readingSeries, readingBook := seedBookFixture(t, store, rootDir, "Library A2", "Reading Match", "Reading 01.cbz", 100)
	_, completedSeries, completedBook := seedBookFixture(t, store, rootDir, "Library A3", "Completed Match", "Completed 01.cbz", 100)

	db := store.(*database.SqlStore).DB()
	for _, stmt := range []struct {
		query string
		args  []any
	}{
		{`UPDATE series SET library_id = ?, rating = 8.2, created_at = datetime('now', '-5 days') WHERE id = ?`, []any{lib.ID, unreadMatch.ID}},
		{`UPDATE series SET library_id = ?, rating = 8.5, created_at = datetime('now', '-5 days') WHERE id = ?`, []any{lib.ID, readingSeries.ID}},
		{`UPDATE books SET library_id = ? WHERE series_id IN (?, ?)`, []any{lib.ID, readingSeries.ID, completedSeries.ID}},
		{`UPDATE series SET library_id = ?, rating = 9.1, created_at = datetime('now', '-60 days') WHERE id = ?`, []any{lib.ID, completedSeries.ID}},
	} {
		if _, err := db.ExecContext(context.Background(), stmt.query, stmt.args...); err != nil {
			t.Fatalf("%s: %v", stmt.query, err)
		}
	}
	// The curator reads one series partway and finishes another; the shelf reads their progress.
	admin.call(http.MethodPost, progressPath(readingBook.ID), map[string]any{"page": 40}, http.StatusOK, nil)
	admin.call(http.MethodPost, progressPath(completedBook.ID), map[string]any{"page": 100}, http.StatusOK, nil)
	res, err := db.ExecContext(context.Background(), `
		INSERT INTO smart_filters (
			library_id, name, read_state, min_rating, max_rating, min_progress, max_progress, added_within_days, sort_by_field, sort_dir, page_size
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, lib.ID, "Fresh unread high rating", "unread", 8.0, 9.0, 0, 10, 30, "rating", "desc", 30)
	if err != nil {
		t.Fatalf("insert advanced smart filter failed: %v", err)
	}
	filterID, _ := res.LastInsertId()

	var payload SmartCollectionSeriesResponse
	admin.call(http.MethodGet, smartViewPath(filterID, "/series"), nil, http.StatusOK, &payload)
	if payload.Total != 1 || len(payload.Items) != 1 || payload.Items[0].ID != unreadMatch.ID {
		t.Fatalf("expected only unread fresh high-rating series, got %+v", payload)
	}
	if payload.Filter.ReadState == nil || *payload.Filter.ReadState != "unread" || payload.Filter.MinRating == nil || *payload.Filter.MinRating != 8.0 {
		t.Fatalf("expected advanced filter metadata, got %+v", payload.Filter)
	}
}

func TestSnapshotSmartCollectionCreatesStaticCollection(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	lib, seriesA, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	_, seriesB, _ := seedBookFixture(t, c.store, rootDir, "Library B", "Series Beta", "Beta 01.cbz", 10)
	tagSeries(t, c.store, "Action", seriesA, seriesB)
	filterID := insertSmartFilter(t, c.store, lib.ID, "Action in A")

	var created SmartCollectionSnapshot
	admin.call(http.MethodPost, smartViewPath(filterID, "/snapshot"), map[string]any{"name": "Frozen Action", "description": "snapshot"}, http.StatusCreated, &created)
	if created.ID <= 0 || created.Name != "Frozen Action" || created.SeriesCount != 1 || created.Total != 1 || created.Truncated {
		t.Fatalf("created=%+v", created)
	}

	var collections []CollectionSummary
	admin.call(http.MethodGet, "/api/collections/", nil, http.StatusOK, &collections)
	if len(collections) != 1 || collections[0].ID != created.ID || collections[0].SourceType != "smart_snapshot" || collections[0].SeriesCount != 1 {
		t.Fatalf("unexpected snapshot collection: %+v", collections)
	}
}

func TestSnapshotWithoutBodyFallsBackToTheShelfName(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	lib, series, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	tagSeries(t, c.store, "Action", series)
	filterID := insertSmartFilter(t, c.store, lib.ID, "Action in A")

	var created SmartCollectionSnapshot
	admin.call(http.MethodPost, smartViewPath(filterID, "/snapshot"), nil, http.StatusCreated, &created)
	if created.Name != "Action in A" || created.SeriesCount != 1 {
		t.Fatalf("created=%+v", created)
	}
}

func TestSmartCollectionSnapshotPreviewReportsSafetySignals(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	lib, seriesA, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	_, seriesB, _ := seedBookFixture(t, c.store, rootDir, "Library B", "Series Beta", "Beta 01.cbz", 10)
	_, seriesC, _ := seedBookFixture(t, c.store, rootDir, "Library C", "Series Gamma", "Gamma 01.cbz", 8)
	for _, series := range []database.Series{seriesA, seriesB, seriesC} {
		if _, err := c.store.(*database.SqlStore).DB().ExecContext(context.Background(), `UPDATE series SET library_id = ? WHERE id = ?`, lib.ID, series.ID); err != nil {
			t.Fatalf("update library failed: %v", err)
		}
	}
	tagSeries(t, c.store, "Action", seriesA, seriesB, seriesC)
	seedManualCollection(t, c, "Frozen Action")
	filterID := insertSmartFilter(t, c.store, lib.ID, "Action in A")

	var payload SmartCollectionSnapshotPreview
	admin.call(http.MethodGet, smartViewPath(filterID, "/snapshot-preview?name=Frozen%20Action&preview_limit=2&limit=2"), nil, http.StatusOK, &payload)
	if payload.FilterID != filterID || payload.Name != "Frozen Action" || !payload.NameConflict {
		t.Fatalf("unexpected preview identity/conflict: %+v", payload)
	}
	if payload.Total != 3 || payload.PreviewLimit != 2 || payload.SnapshotLimit != 2 || payload.SnapshotCount != 2 || !payload.Truncated {
		t.Fatalf("unexpected preview counts: %+v", payload)
	}
	if len(payload.Items) != 2 || payload.Items[0].Name != "Series Alpha" || payload.Filter.ID != filterID {
		t.Fatalf("unexpected preview items/filter: %+v", payload)
	}
}

func TestSmartCollectionRefusals(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	lib, series, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	tagSeries(t, c.store, "Action", series)
	filterID := insertSmartFilter(t, c.store, lib.ID, "Action in A")
	nowhere := "Nowhere"
	empty, err := organize.NewSmartCollections(c.store).Save(context.Background(), lib.ID, organize.SaveSmartFilter{Name: "Nothing", ActiveTag: &nowhere})
	if err != nil {
		t.Fatal(err)
	}
	seedManualCollection(t, c, "Taken")
	unnamed := insertSmartFilter(t, c.store, lib.ID, "   ")

	const (
		notFoundZH = "智能书架不存在，可能已被删除。"
		notFoundEN = "The smart shelf does not exist; it may have been deleted."
		queryZH    = "参数无效：查询参数的取值不对。"
		queryEN    = "Invalid parameter: a query parameter has an invalid value."
	)
	for _, tc := range []struct {
		name, method, path string
		body               any
		status             int
		code, zh, en       string
	}{
		{"members of a missing shelf", http.MethodGet, smartViewPath(999999, "/series"), nil, http.StatusNotFound, "smart_filter_not_found", notFoundZH, notFoundEN},
		{"preview of a missing shelf", http.MethodGet, smartViewPath(999999, "/snapshot-preview"), nil, http.StatusNotFound, "smart_filter_not_found", notFoundZH, notFoundEN},
		{"snapshot of a missing shelf", http.MethodPost, smartViewPath(999999, "/snapshot"), map[string]any{"name": "x"}, http.StatusNotFound, "smart_filter_not_found", notFoundZH, notFoundEN},
		{"snapshot of an empty shelf", http.MethodPost, smartViewPath(empty.ID, "/snapshot"), map[string]any{"name": "Empty"}, http.StatusConflict, "smart_snapshot_empty", "这个智能书架现在一个系列都没有，没有可固化的成员。", "This smart shelf holds no series right now, so there is nothing to snapshot."},
		{"snapshot without a name of a shelf without one", http.MethodPost, smartViewPath(unnamed, "/snapshot"), map[string]any{}, http.StatusBadRequest, "collection_name_required", "合集的名称不能为空。", "The collection name cannot be empty."},
		{"snapshot onto a taken name", http.MethodPost, smartViewPath(filterID, "/snapshot"), map[string]any{"name": " taken "}, http.StatusConflict, "collection_name_taken", "已有同名的合集，请换一个名字。", "A collection with this name already exists; choose another name."},
		{"shelf ids are validated", http.MethodGet, "/api/collection-views/smart/bad/series", nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"snapshot bodies are validated", http.MethodPost, smartViewPath(filterID, "/snapshot"), "{", http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
		{"a limit is a number", http.MethodGet, smartViewPath(filterID, "/series?limit=all"), nil, http.StatusBadRequest, "invalid_query", queryZH, queryEN},
		{"a limit is positive", http.MethodGet, smartViewPath(filterID, "/series?limit=0"), nil, http.StatusBadRequest, "invalid_query", queryZH, queryEN},
		{"an offset is not negative", http.MethodGet, smartViewPath(filterID, "/series?offset=-1"), nil, http.StatusBadRequest, "invalid_query", queryZH, queryEN},
		{"a preview limit is positive", http.MethodGet, smartViewPath(filterID, "/snapshot-preview?preview_limit=0"), nil, http.StatusBadRequest, "invalid_query", queryZH, queryEN},
		{"a snapshot limit is a number", http.MethodGet, smartViewPath(filterID, "/snapshot-preview?limit=x"), nil, http.StatusBadRequest, "invalid_query", queryZH, queryEN},
	} {
		t.Run(tc.name, func(t *testing.T) {
			answer := admin.refused(tc.method, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("%q / %q", answer.ZH, answer.EN)
			}
		})
	}
}

func TestSmartShelfReadersShareRulesButKeepTheirOwnMatches(t *testing.T) {
	c, admin, root := collectionRoutes(t)
	reader := smartShelfReader(t, c)
	lib, series, _ := seedBookFixture(t, c.store, root, "Library", "Prism", "01.cbz", 12)
	if _, err := c.store.(*database.SqlStore).DB().ExecContext(context.Background(), "UPDATE series SET book_count = 1, total_pages = 12 WHERE id = ?", series.ID); err != nil {
		t.Fatal(err)
	}
	var shelf SmartFilter
	rule := map[string]any{"name": "Unread", "readState": "unread"}
	admin.call(http.MethodPost, smartFiltersPath(lib.ID), rule, http.StatusCreated, &shelf)
	var snapshot SmartCollectionSnapshot
	admin.call(http.MethodPost, smartViewPath(shelf.ID, "/snapshot"), map[string]any{"name": "Frozen"}, http.StatusCreated, &snapshot)
	manual := seedManualCollection(t, c, "Manual")
	admin.call(http.MethodPost, collectionPath(manual, "/series"), map[string]any{"series_ids": []int64{series.ID}}, http.StatusCreated, nil)
	admin.call(http.MethodPost, "/api/series/bulk-progress", map[string]any{"series_ids": []int64{series.ID}, "is_read": true}, http.StatusOK, nil)
	reader.call(http.MethodPost, smartFiltersPath(lib.ID), rule, http.StatusForbidden, nil)
	reader.call(http.MethodPut, smartFilterPath(shelf.ID), rule, http.StatusForbidden, nil)
	reader.call(http.MethodDelete, smartFilterPath(shelf.ID), nil, http.StatusForbidden, nil)
	check := func(session *routeSession, want int) {
		t.Helper()
		var views []CollectionView
		session.call(http.MethodGet, "/api/collection-views", nil, http.StatusOK, &views)
		page := fetchSmartCollectionPage(t, session, shelf.ID, "")
		for _, view := range views {
			if view.Kind == "smart" && view.NumericID == shelf.ID {
				if view.SeriesCount != want || page.Total != want || len(page.Items) != want {
					t.Fatalf("shelf count=%d total=%d items=%d want %d", view.SeriesCount, page.Total, len(page.Items), want)
				}
				return
			}
		}
		t.Fatal("missing shelf")
	}
	check(admin, 0)
	check(reader, 1)
	admin.call(http.MethodPut, smartFilterPath(shelf.ID), map[string]any{"name": "Finished", "readState": "completed"}, http.StatusOK, nil)
	check(admin, 1)
	check(reader, 0)
	admin.call(http.MethodDelete, smartFilterPath(shelf.ID), nil, http.StatusOK, nil)
	for _, id := range []int64{manual, snapshot.ID} {
		var members []map[string]any
		reader.call(http.MethodGet, collectionPath(id, "/series"), nil, http.StatusOK, &members)
		if len(members) != 1 || members[0]["series_id"] != float64(series.ID) {
			t.Fatalf("collection %d members=%v", id, members)
		}
	}
}
