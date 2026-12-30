package database

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"yomifolio/internal/booksort"
)

func TestRefreshSeriesBookOrderCoversAllModesAndVolumeBoundaries(t *testing.T) {
	ctx := context.Background()
	store := newStoreForTest(t)
	sqlStore := store.(*SqlStore)

	lib, err := store.CreateLibrary(ctx, CreateLibraryParams{
		Name:         "Lib",
		Path:         filepath.Join(t.TempDir(), "lib"),
		ScanMode:     "none",
		ScanInterval: 60,
		ScanFormats:  "cbz",
	})
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	series, err := store.CreateSeries(ctx, CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Order Series",
		Path:        filepath.Join(lib.Path, "Order Series"),
		NameInitial: "O",
	})
	if err != nil {
		t.Fatalf("CreateSeries: %v", err)
	}

	baseTime := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	seedBook := func(volume, name string, modOffset time.Duration) Book {
		t.Helper()
		b, err := store.CreateBook(ctx, CreateBookParams{
			SeriesID:       series.ID,
			LibraryID:      lib.ID,
			Name:           name,
			Path:           filepath.Join(series.Path, volume, name),
			Size:           100,
			FileModifiedAt: baseTime.Add(modOffset),
			Volume:         volume,
			Title:          sql.NullString{String: name, Valid: true},
			SortNumber:     ExtractBookSortNumber(name, sql.NullString{}),
			PageCount:      10,
			CoverPath:      sql.NullString{String: "cover_" + name + ".webp", Valid: true},
		})
		if err != nil {
			t.Fatalf("CreateBook(%s/%s): %v", volume, name, err)
		}
		return b
	}

	// Volume 1: three books whose auto, natural, modified_at, and manual orders all differ.
	v1Ch160 := seedBook("第1卷", "第160局 5决.cbz", 1*time.Hour) // oldest mtime
	v1Ch5 := seedBook("第1卷", "第5局 惨败.cbz", 3*time.Hour)     // newest mtime
	v1Ch4 := seedBook("第1卷", "第4局 愚弄.cbz", 2*time.Hour)     // middle mtime
	// Volume 2: even older mtime, must always stay after Volume 1.
	v2Ch1 := seedBook("第2卷", "第1局.cbz", -10*time.Hour)

	orderedIDs := func() []int64 {
		t.Helper()
		rows, err := sqlStore.DB().QueryContext(ctx,
			`SELECT id, canonical_order FROM books WHERE series_id = ? ORDER BY canonical_order ASC, id ASC`,
			series.ID)
		if err != nil {
			t.Fatalf("query canonical_order: %v", err)
		}
		defer rows.Close()
		var ids []int64
		var wantRank int64 = 1
		for rows.Next() {
			var id, rank int64
			if err := rows.Scan(&id, &rank); err != nil {
				t.Fatalf("scan: %v", err)
			}
			if rank != wantRank {
				t.Fatalf("expected contiguous 1-based canonical_order %d for book %d, got %d", wantRank, id, rank)
			}
			wantRank++
			ids = append(ids, id)
		}
		return ids
	}

	assertIDs := func(label string, want []int64) {
		t.Helper()
		got := orderedIDs()
		if len(got) != len(want) {
			t.Fatalf("%s: got %v, want %v", label, got, want)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Fatalf("%s: got %v, want %v", label, got, want)
			}
		}
	}

	// Default mode = auto: Vol 1 (4 -> 5 -> 160), then Vol 2 (1).
	assertIDs("auto", []int64{v1Ch4.ID, v1Ch5.ID, v1Ch160.ID, v2Ch1.ID})

	// Add a book whose natural-order rank differs from auto: auto places it last in Vol 1 (999),
	// while natural order places it first ("aaa...").
	v1Alpha := seedBook("第1卷", "aaa 第999局.cbz", 4*time.Hour) // auto puts last in Vol 1; natural puts FIRST in Vol 1!
	assertIDs("auto with aaa", []int64{v1Ch4.ID, v1Ch5.ID, v1Ch160.ID, v1Alpha.ID, v2Ch1.ID})

	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'natural' WHERE id = ?`, series.ID); err != nil {
		t.Fatalf("set natural mode: %v", err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, series.ID); err != nil {
		t.Fatalf("RefreshSeriesBookOrder(natural): %v", err)
	}
	assertIDs("natural", []int64{v1Alpha.ID, v1Ch4.ID, v1Ch5.ID, v1Ch160.ID, v2Ch1.ID})

	// Switch to modified_at: oldest to newest inside Vol 1 (160 -> 4 -> 5 -> alpha), Vol 2 still last.
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'modified_at' WHERE id = ?`, series.ID); err != nil {
		t.Fatalf("set modified_at mode: %v", err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, series.ID); err != nil {
		t.Fatalf("RefreshSeriesBookOrder(modified_at): %v", err)
	}
	assertIDs("modified_at", []int64{v1Ch160.ID, v1Ch4.ID, v1Ch5.ID, v1Alpha.ID, v2Ch1.ID})

	// Switch to manual: assign manual_order to v1Ch5 (10) and v1Alpha (20); leave v1Ch4 and v1Ch160 NULL.
	// Unassigned books must trail at end of Vol 1 sorted by auto (4 -> 160), before Vol 2.
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'manual' WHERE id = ?`, series.ID); err != nil {
		t.Fatalf("set manual mode: %v", err)
	}
	for _, upd := range []struct {
		id    int64
		order int64
	}{
		{v1Ch5.ID, 10},
		{v1Alpha.ID, 20},
		{v2Ch1.ID, 10},
	} {
		if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE books SET manual_order = ? WHERE id = ?`, upd.order, upd.id); err != nil {
			t.Fatalf("set manual_order for %d: %v", upd.id, err)
		}
	}
	if err := store.RefreshSeriesDerivedData(ctx, series.ID); err != nil {
		t.Fatalf("RefreshSeriesDerivedData(manual): %v", err)
	}
	assertIDs("manual", []int64{v1Ch5.ID, v1Alpha.ID, v1Ch4.ID, v1Ch160.ID, v2Ch1.ID})

	// Verify UpsertBookByPath and UpsertBookByPathKeepingPagesAndCover preserve manual_order.
	if _, err := sqlStore.Queries.UpsertBookByPath(ctx, UpsertBookByPathParams{
		SeriesID:       series.ID,
		LibraryID:      lib.ID,
		Name:           v1Ch5.Name,
		Path:           v1Ch5.Path,
		Size:           200,
		FileModifiedAt: baseTime.Add(5 * time.Hour),
		Volume:         v1Ch5.Volume,
		Title:          v1Ch5.Title,
		SortNumber:     sql.NullFloat64{Float64: 5, Valid: true},
		PageCount:      12,
		CoverPath:      v1Ch5.CoverPath,
	}); err != nil {
		t.Fatalf("UpsertBookByPath: %v", err)
	}
	if _, err := sqlStore.Queries.UpsertBookByPathKeepingPagesAndCover(ctx, UpsertBookByPathKeepingPagesAndCoverParams{
		SeriesID:       series.ID,
		LibraryID:      lib.ID,
		Name:           v1Alpha.Name,
		Path:           v1Alpha.Path,
		Size:           200,
		FileModifiedAt: baseTime.Add(6 * time.Hour),
		Volume:         v1Alpha.Volume,
		Title:          v1Alpha.Title,
		SortNumber:     sql.NullFloat64{Float64: 999, Valid: true},
		PageCount:      0,
		CoverPath:      sql.NullString{},
	}); err != nil {
		t.Fatalf("UpsertBookByPathKeepingPagesAndCover: %v", err)
	}

	got5, err := store.GetBook(ctx, v1Ch5.ID)
	if err != nil {
		t.Fatalf("GetBook(v1Ch5): %v", err)
	}
	gotAlpha, err := store.GetBook(ctx, v1Alpha.ID)
	if err != nil {
		t.Fatalf("GetBook(v1Alpha): %v", err)
	}
	if !got5.ManualOrder.Valid || got5.ManualOrder.Int64 != 10 {
		t.Fatalf("UpsertBookByPath overwrote manual_order: got %+v, want 10", got5.ManualOrder)
	}
	if !gotAlpha.ManualOrder.Valid || gotAlpha.ManualOrder.Int64 != 20 {
		t.Fatalf("UpsertBookByPathKeepingPagesAndCover overwrote manual_order: got %+v, want 20", gotAlpha.ManualOrder)
	}
}

func TestCanonicalOrderDrivesAllSQLCoversAndBookLists(t *testing.T) {
	ctx := context.Background()
	store := newStoreForTest(t)
	sqlStore := store.(*SqlStore)

	lib, err := store.CreateLibrary(ctx, CreateLibraryParams{
		Name:         "CoverLib",
		Path:         filepath.Join(t.TempDir(), "coverlib"),
		ScanMode:     "none",
		ScanInterval: 60,
		ScanFormats:  "cbz",
	})
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	series, err := store.CreateSeries(ctx, CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Canonical Cover Series",
		Path:        filepath.Join(lib.Path, "Canonical Cover Series"),
		NameInitial: "C",
	})
	if err != nil {
		t.Fatalf("CreateSeries: %v", err)
	}
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET summary = 'Has summary for AI candidates' WHERE id = ?`, series.ID); err != nil {
		t.Fatalf("set summary: %v", err)
	}

	// Add a second favorite series sharing a tag so GetRecommendations returns our unread series.
	favSeries, err := store.CreateSeries(ctx, CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Fav Seed",
		Path:        filepath.Join(lib.Path, "Fav Seed"),
		NameInitial: "F",
	})
	if err != nil {
		t.Fatalf("CreateSeries fav: %v", err)
	}
	if err := store.UpdateSeriesFavorite(ctx, UpdateSeriesFavoriteParams{IsFavorite: true, ID: favSeries.ID}); err != nil {
		t.Fatalf("UpdateSeriesFavorite: %v", err)
	}
	tag, err := store.UpsertTag(ctx, "Mystery")
	if err != nil {
		t.Fatalf("UpsertTag: %v", err)
	}
	for _, sid := range []int64{series.ID, favSeries.ID} {
		if err := store.LinkSeriesTag(ctx, LinkSeriesTagParams{SeriesID: sid, TagID: tag.ID}); err != nil {
			t.Fatalf("LinkSeriesTag(%d): %v", sid, err)
		}
	}

	// Reading list, collection, pending metadata review, and user for cover subqueries.
	rl, err := store.CreateReadingList(ctx, CreateReadingListParams{Name: "RL", Description: ""})
	if err != nil {
		t.Fatalf("CreateReadingList: %v", err)
	}
	if _, err := store.AddReadingListItem(ctx, AddReadingListItemParams{ReadingListID: rl.ID, SeriesID: series.ID, Note: ""}); err != nil {
		t.Fatalf("AddReadingListItem: %v", err)
	}
	colID, err := store.CreateSimpleCollection(ctx, CreateSimpleCollectionParams{Name: "Col", Description: sql.NullString{String: "", Valid: true}})
	if err != nil {
		t.Fatalf("CreateSimpleCollection: %v", err)
	}
	if _, err := sqlStore.DB().ExecContext(ctx, `INSERT INTO collection_series (collection_id, series_id, sort_order) VALUES (?, ?, 1)`, colID, series.ID); err != nil {
		t.Fatalf("insert collection_series: %v", err)
	}
	if _, err := sqlStore.DB().ExecContext(ctx, `INSERT INTO metadata_reviews (series_id, provider, status) VALUES (?, 'bangumi', 'pending')`, series.ID); err != nil {
		t.Fatalf("insert metadata_review: %v", err)
	}
	if _, err := sqlStore.DB().ExecContext(ctx, `INSERT INTO users (id, username, password_hash, role) VALUES (7, 'reader', 'x', 'user')`); err != nil {
		t.Fatalf("insert user: %v", err)
	}

	baseTime := time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC)
	seedBook := func(name string, modOffset time.Duration, cover string) Book {
		t.Helper()
		b, err := store.CreateBook(ctx, CreateBookParams{
			SeriesID:       series.ID,
			LibraryID:      lib.ID,
			Name:           name,
			Path:           filepath.Join(series.Path, name),
			Size:           100,
			FileModifiedAt: baseTime.Add(modOffset),
			Title:          sql.NullString{String: name, Valid: true},
			SortNumber:     ExtractBookSortNumber(name, sql.NullString{}),
			PageCount:      10,
			CoverPath:      sql.NullString{String: cover, Valid: cover != ""},
		})
		if err != nil {
			t.Fatalf("CreateBook(%s): %v", name, err)
		}
		return b
	}

	// Each mode puts a different book first:
	// - auto:        bCh4 (4 < 5 < 160 < 999)
	// - natural:     bAlpha ("aaa 第999局" sorts before "第...")
	// - modified_at: bCh160 (oldest mtime)
	// - manual:      bCh5 (manual_order=10)
	bCh160 := seedBook("第160局 5决.cbz", 1*time.Hour, "cover_160.webp")
	bCh5 := seedBook("第5局 惨败.cbz", 3*time.Hour, "cover_5.webp")
	bCh4 := seedBook("第4局 愚弄.cbz", 2*time.Hour, "cover_4.webp")
	bAlpha := seedBook("aaa 第999局.cbz", 4*time.Hour, "cover_alpha.webp")

	checkAll := func(label string, wantOrder []Book) {
		t.Helper()
		wantFirst := wantOrder[0]
		wantSecond := wantOrder[1]
		wantCover := wantFirst.CoverPath.String

		// RefreshSeriesCover & series_stats
		if err := store.RefreshSeriesCover(ctx, series.ID); err != nil {
			t.Fatalf("%s: RefreshSeriesCover: %v", label, err)
		}
		var statsCover string
		var statsBookID int64
		if err := sqlStore.DB().QueryRowContext(ctx, `SELECT cover_path, cover_book_id FROM series_stats WHERE series_id = ?`, series.ID).Scan(&statsCover, &statsBookID); err != nil {
			t.Fatalf("%s: query series_stats: %v", label, err)
		}
		if statsCover != wantCover || statsBookID != wantFirst.ID {
			t.Errorf("%s: series_stats = (%q, %d), want (%q, %d)", label, statsCover, statsBookID, wantCover, wantFirst.ID)
		}

		// ListBooksBySeries
		listed, err := store.ListBooksBySeries(ctx, series.ID)
		if err != nil {
			t.Fatalf("%s: ListBooksBySeries: %v", label, err)
		}
		if len(listed) != len(wantOrder) {
			t.Fatalf("%s: ListBooksBySeries len=%d, want %d", label, len(listed), len(wantOrder))
		}
		for i, wb := range wantOrder {
			if listed[i].ID != wb.ID {
				t.Errorf("%s: ListBooksBySeries[%d] = %d, want %d", label, i, listed[i].ID, wb.ID)
			}
		}

		// ListExternalTransferBooksBySeries
		transferRows, err := store.ListExternalTransferBooksBySeries(ctx, []int64{series.ID})
		if err != nil {
			t.Fatalf("%s: ListExternalTransferBooksBySeries: %v", label, err)
		}
		if len(transferRows) != len(wantOrder) || transferRows[0].ID != wantFirst.ID || transferRows[1].ID != wantSecond.ID {
			t.Errorf("%s: ListExternalTransferBooksBySeries = %+v, want first=%d second=%d", label, transferRows, wantFirst.ID, wantSecond.ID)
		}

		// GetNextBookInSeries
		nextBook, err := store.GetNextBookInSeries(ctx, wantFirst.ID)
		if err != nil {
			t.Fatalf("%s: GetNextBookInSeries: %v", label, err)
		}
		if nextBook.ID != wantSecond.ID {
			t.Errorf("%s: GetNextBookInSeries(%d) = %d, want %d", label, wantFirst.ID, nextBook.ID, wantSecond.ID)
		}

		// GetEnrichmentCoverBook
		enrichCover, err := store.GetEnrichmentCoverBook(ctx, series.ID)
		if err != nil {
			t.Fatalf("%s: GetEnrichmentCoverBook: %v", label, err)
		}
		if enrichCover.ID != wantFirst.ID {
			t.Errorf("%s: GetEnrichmentCoverBook = %d, want %d", label, enrichCover.ID, wantFirst.ID)
		}

		// GetSeriesByLibrary
		libRows, err := store.GetSeriesByLibrary(ctx, lib.ID)
		if err != nil {
			t.Fatalf("%s: GetSeriesByLibrary: %v", label, err)
		}
		var foundLibCover string
		for _, r := range libRows {
			if r.ID == series.ID {
				foundLibCover = r.CoverPath.String
			}
		}
		if foundLibCover != wantCover {
			t.Errorf("%s: GetSeriesByLibrary cover = %q, want %q", label, foundLibCover, wantCover)
		}

		// Mihon series queries
		mihonDetail, err := store.GetMihonSeries(ctx, series.ID)
		if err != nil {
			t.Fatalf("%s: GetMihonSeries: %v", label, err)
		}
		if mihonDetail.CoverBookID != wantFirst.ID {
			t.Errorf("%s: GetMihonSeries cover_book_id = %d, want %d", label, mihonDetail.CoverBookID, wantFirst.ID)
		}
		mihonList, err := store.ListMihonSeries(ctx, ListMihonSeriesParams{LibraryID: lib.ID, Query: "Canonical", Limit: 10, Offset: 0})
		if err != nil || len(mihonList) != 1 || mihonList[0].CoverBookID != wantFirst.ID {
			t.Errorf("%s: ListMihonSeries = %+v err=%v, want cover_book_id=%d", label, mihonList, err, wantFirst.ID)
		}
		mihonUpd, err := store.ListMihonSeriesByUpdated(ctx, ListMihonSeriesByUpdatedParams{LibraryID: lib.ID, Query: "Canonical", Limit: 10, Offset: 0})
		if err != nil || len(mihonUpd) != 1 || mihonUpd[0].CoverBookID != wantFirst.ID {
			t.Errorf("%s: ListMihonSeriesByUpdated = %+v err=%v, want cover_book_id=%d", label, mihonUpd, err, wantFirst.ID)
		}
		mihonBooks, err := store.ListMihonSeriesByBooks(ctx, ListMihonSeriesByBooksParams{LibraryID: lib.ID, Query: "Canonical", Limit: 10, Offset: 0})
		if err != nil || len(mihonBooks) != 1 || mihonBooks[0].CoverBookID != wantFirst.ID {
			t.Errorf("%s: ListMihonSeriesByBooks = %+v err=%v, want cover_book_id=%d", label, mihonBooks, err, wantFirst.ID)
		}

		// Pending metadata review inbox
		inbox, err := store.ListPendingMetadataReviewInbox(ctx, ListPendingMetadataReviewInboxParams{LibraryID: lib.ID, Limit: 10, Offset: 0})
		if err != nil || len(inbox) != 1 || inbox[0].CoverBookID != wantFirst.ID {
			t.Errorf("%s: ListPendingMetadataReviewInbox = %+v err=%v, want cover_book_id=%d", label, inbox, err, wantFirst.ID)
		}

		// Reading lists (items & page)
		rlItems, err := store.ListReadingListItems(ctx, rl.ID)
		if err != nil || len(rlItems) != 1 || rlItems[0].CoverPath != wantCover {
			t.Errorf("%s: ListReadingListItems = %+v err=%v, want cover=%q", label, rlItems, err, wantCover)
		}
		rlPage, err := store.ListReadingListSeriesPage(ctx, ListReadingListSeriesPageParams{ReadingListID: rl.ID, Limit: 10, Offset: 0})
		if err != nil || len(rlPage) != 1 || rlPage[0].CoverPath != wantCover || rlPage[0].CoverBookID != wantFirst.ID {
			t.Errorf("%s: ListReadingListSeriesPage = %+v err=%v, want cover=(%q,%d)", label, rlPage, err, wantCover, wantFirst.ID)
		}

		// Collections (list & paged)
		colSeries, err := store.ListCollectionSeries(ctx, colID)
		if err != nil || len(colSeries) != 1 || colSeries[0].CoverPath.String != wantCover {
			t.Errorf("%s: ListCollectionSeries = %+v err=%v, want cover=%q", label, colSeries, err, wantCover)
		}
		colPaged, err := store.ListStaticCollectionSeriesPaged(ctx, ListStaticCollectionSeriesPagedParams{CollectionID: colID, LimitCount: 10, OffsetValue: 0})
		if err != nil || len(colPaged) != 1 || colPaged[0].CoverPath != wantCover {
			t.Errorf("%s: ListStaticCollectionSeriesPaged = %+v err=%v, want cover=%q", label, colPaged, err, wantCover)
		}

		// Recommendations & AI candidates (unread series)
		recs, err := store.GetRecommendations(ctx, 10)
		if err != nil {
			t.Fatalf("%s: GetRecommendations: %v", label, err)
		}
		var foundRecCover string
		for _, r := range recs {
			if r.ID == series.ID {
				foundRecCover = r.CoverPath.String
			}
		}
		if foundRecCover != wantCover {
			t.Errorf("%s: GetRecommendations cover = %q (rows=%+v), want %q", label, foundRecCover, recs, wantCover)
		}
		aiCands, err := sqlStore.SampleCandidateSeriesForAI(ctx, 7, 10)
		if err != nil || len(aiCands) != 1 || aiCands[0].CoverPath.String != wantCover {
			t.Errorf("%s: SampleCandidateSeriesForAI = %+v err=%v, want cover=%q", label, aiCands, err, wantCover)
		}
	}

	// 1) auto
	checkAll("auto", []Book{bCh4, bCh5, bCh160, bAlpha})

	// 2) natural
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'natural' WHERE id = ?`, series.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, series.ID); err != nil {
		t.Fatal(err)
	}
	checkAll("natural", []Book{bAlpha, bCh4, bCh5, bCh160})

	// 3) modified_at
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'modified_at' WHERE id = ?`, series.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, series.ID); err != nil {
		t.Fatal(err)
	}
	checkAll("modified_at", []Book{bCh160, bCh4, bCh5, bAlpha})

	// 4) manual (bCh5 first)
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'manual' WHERE id = ?`, series.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE books SET manual_order = 10 WHERE id = ?`, bCh5.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, series.ID); err != nil {
		t.Fatal(err)
	}
	checkAll("manual", []Book{bCh5, bCh4, bCh160, bAlpha})

	// 5) Recent read series (global & per-user) under manual mode
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE books SET last_read_page = 1, last_read_at = CURRENT_TIMESTAMP WHERE id = ?`, bCh4.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := sqlStore.DB().ExecContext(ctx, `INSERT INTO user_book_progress (user_id, book_id, last_read_page, last_read_at, is_read) VALUES (7, ?, 1, CURRENT_TIMESTAMP, 0)`, bCh4.ID); err != nil {
		t.Fatal(err)
	}
	recentGlobal, err := store.GetRecentReadSeries(ctx, GetRecentReadSeriesParams{LibraryID: lib.ID, LibraryID_2: lib.ID, Limit: 10})
	if err != nil || len(recentGlobal) != 1 || recentGlobal[0].CoverPath.String != "cover_5.webp" {
		t.Errorf("GetRecentReadSeries = %+v err=%v, want cover_5.webp", recentGlobal, err)
	}
	recentUser, err := sqlStore.GetUserRecentReadSeries(ctx, 7, lib.ID, 10)
	if err != nil || len(recentUser) != 1 || recentUser[0].CoverPath.String != "cover_5.webp" {
		t.Errorf("GetUserRecentReadSeries = %+v err=%v, want cover_5.webp", recentUser, err)
	}
}

func TestUpdateSeriesBookSortModeTransitionsSnapshotsAndPreservesManualOrder(t *testing.T) {
	ctx := context.Background()
	store := newStoreForTest(t)

	lib, err := store.CreateLibrary(ctx, CreateLibraryParams{
		Name:         "Lib",
		Path:         filepath.Join(t.TempDir(), "lib"),
		ScanMode:     "none",
		ScanInterval: 60,
		ScanFormats:  "cbz",
	})
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	series, err := store.CreateSeries(ctx, CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Mode Series",
		Path:        filepath.Join(lib.Path, "Mode Series"),
		NameInitial: "M",
	})
	if err != nil {
		t.Fatalf("CreateSeries: %v", err)
	}

	base := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	mkBook := func(volume, name string, modOffset time.Duration, cover string) Book {
		t.Helper()
		b, err := store.CreateBook(ctx, CreateBookParams{
			SeriesID:       series.ID,
			LibraryID:      lib.ID,
			Volume:         volume,
			Name:           name,
			Path:           filepath.Join(series.Path, volume, name),
			Size:           100,
			FileModifiedAt: base.Add(modOffset),
			SortNumber:     ExtractBookSortNumber(name, sql.NullString{}),
			PageCount:      10,
			CoverPath:      sql.NullString{String: cover, Valid: cover != ""},
		})
		if err != nil {
			t.Fatalf("CreateBook(%s/%s): %v", volume, name, err)
		}
		return b
	}

	// Volume 1:
	// - auto:       v1Ch4 (4) -> v1Alpha (99)
	// - natural:    v1Alpha ("aaa...") -> v1Ch4 ("第4局...")
	// - modified_at: v1Alpha (oldest) -> v1Ch4
	v1Ch4 := mkBook("第1卷", "第4局.cbz", 2*time.Hour, "v1_ch4.webp")
	v1Alpha := mkBook("第1卷", "aaa 第99局.cbz", 1*time.Hour, "v1_alpha.webp")
	// Standalone:
	// - auto:       sCh1 (1) -> sAlpha (88)
	// - natural:    sAlpha ("aaa...") -> sCh1 ("第1话...")
	// - modified_at: sCh1 (oldest) -> sAlpha
	sCh1 := mkBook("", "第1话.cbz", 3*time.Hour, "s_ch1.webp")
	sAlpha := mkBook("", "aaa 第88话.cbz", 4*time.Hour, "s_alpha.webp")

	// Missing series returns sql.ErrNoRows.
	if _, err := store.UpdateSeriesBookSortMode(ctx, 999999, booksort.ModeNatural); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("missing series err = %v, want sql.ErrNoRows", err)
	}
	// Invalid mode is rejected.
	if _, err := store.UpdateSeriesBookSortMode(ctx, series.ID, booksort.Mode("invalid")); err == nil {
		t.Fatalf("invalid mode succeeded, want error")
	}

	// 1) Switch auto -> natural: updates book_sort_mode, canonical_order, and series_stats cover.
	updated, err := store.UpdateSeriesBookSortMode(ctx, series.ID, booksort.ModeNatural)
	if err != nil {
		t.Fatalf("UpdateSeriesBookSortMode(natural): %v", err)
	}
	if updated.BookSortMode != string(booksort.ModeNatural) {
		t.Fatalf("updated.BookSortMode = %q, want natural", updated.BookSortMode)
	}
	books, err := store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	wantNatural := []int64{v1Alpha.ID, v1Ch4.ID, sAlpha.ID, sCh1.ID}
	for i, wantID := range wantNatural {
		if books[i].ID != wantID {
			t.Fatalf("natural order[%d] = %d (%s), want %d", i, books[i].ID, books[i].Name, wantID)
		}
		if books[i].ManualOrder.Valid {
			t.Fatalf("natural mode should leave manual_order NULL on book %d, got %v", books[i].ID, books[i].ManualOrder)
		}
	}
	statsCover, err := store.GetEnrichmentCoverBook(ctx, series.ID)
	if err != nil || statsCover.ID != v1Alpha.ID {
		t.Fatalf("natural cover book = %+v err=%v, want %d", statsCover, err, v1Alpha.ID)
	}

	// 2) Switch natural -> manual when no manual_order exists: snapshots current effective (natural)
	// order into manual_order with step 10, 20, ... per volume.
	updated, err = store.UpdateSeriesBookSortMode(ctx, series.ID, booksort.ModeManual)
	if err != nil {
		t.Fatalf("UpdateSeriesBookSortMode(manual): %v", err)
	}
	if updated.BookSortMode != string(booksort.ModeManual) {
		t.Fatalf("updated.BookSortMode = %q, want manual", updated.BookSortMode)
	}
	books, err = store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	wantSnapshot := []struct {
		id          int64
		manualOrder int64
	}{
		{v1Alpha.ID, 10},
		{v1Ch4.ID, 20},
		{sAlpha.ID, 10},
		{sCh1.ID, 20},
	}
	for i, want := range wantSnapshot {
		if books[i].ID != want.id {
			t.Fatalf("manual snapshot order[%d] = %d, want %d", i, books[i].ID, want.id)
		}
		if !books[i].ManualOrder.Valid || books[i].ManualOrder.Int64 != want.manualOrder {
			t.Fatalf("book %d manual_order = %+v, want %d", books[i].ID, books[i].ManualOrder, want.manualOrder)
		}
	}

	// 3) Switch manual -> auto: canonical_order switches to auto, while existing manual_order is preserved.
	if _, err := store.UpdateSeriesBookSortMode(ctx, series.ID, booksort.ModeAuto); err != nil {
		t.Fatalf("UpdateSeriesBookSortMode(auto): %v", err)
	}
	books, err = store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	wantAuto := []struct {
		id          int64
		manualOrder int64
	}{
		{v1Ch4.ID, 20},
		{v1Alpha.ID, 10},
		{sCh1.ID, 20},
		{sAlpha.ID, 10},
	}
	for i, want := range wantAuto {
		if books[i].ID != want.id {
			t.Fatalf("auto order[%d] = %d, want %d", i, books[i].ID, want.id)
		}
		if !books[i].ManualOrder.Valid || books[i].ManualOrder.Int64 != want.manualOrder {
			t.Fatalf("switching manual->auto cleared/changed book %d manual_order = %+v, want %d",
				books[i].ID, books[i].ManualOrder, want.manualOrder)
		}
	}

	// 4) Switch auto -> manual again: existing manual_order is NOT overwritten by auto snapshot!
	if _, err := store.UpdateSeriesBookSortMode(ctx, series.ID, booksort.ModeManual); err != nil {
		t.Fatalf("UpdateSeriesBookSortMode(manual again): %v", err)
	}
	books, err = store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	for i, want := range wantSnapshot {
		if books[i].ID != want.id || !books[i].ManualOrder.Valid || books[i].ManualOrder.Int64 != want.manualOrder {
			t.Fatalf("restored manual[%d] = (id=%d manual=%+v), want (id=%d manual=%d)",
				i, books[i].ID, books[i].ManualOrder, want.id, want.manualOrder)
		}
	}
}

func TestSaveAndResetSeriesManualBookOrder(t *testing.T) {
	ctx := context.Background()
	store := newStoreForTest(t)

	lib, err := store.CreateLibrary(ctx, CreateLibraryParams{
		Name:         "ManualLib",
		Path:         filepath.Join(t.TempDir(), "manuallib"),
		ScanMode:     "none",
		ScanInterval: 60,
		ScanFormats:  "cbz",
	})
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	series, err := store.CreateSeries(ctx, CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Manual Series",
		Path:        filepath.Join(lib.Path, "Manual Series"),
		NameInitial: "M",
	})
	if err != nil {
		t.Fatalf("CreateSeries: %v", err)
	}
	otherSeries, err := store.CreateSeries(ctx, CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Other Series",
		Path:        filepath.Join(lib.Path, "Other Series"),
		NameInitial: "O",
	})
	if err != nil {
		t.Fatalf("CreateSeries other: %v", err)
	}

	base := time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)
	mkBook := func(s Series, volume, name string, modOffset time.Duration, cover string) Book {
		t.Helper()
		b, err := store.CreateBook(ctx, CreateBookParams{
			SeriesID:       s.ID,
			LibraryID:      lib.ID,
			Volume:         volume,
			Name:           name,
			Path:           filepath.Join(s.Path, volume, name),
			Size:           100,
			FileModifiedAt: base.Add(modOffset),
			SortNumber:     ExtractBookSortNumber(name, sql.NullString{}),
			PageCount:      10,
			CoverPath:      sql.NullString{String: cover, Valid: cover != ""},
		})
		if err != nil {
			t.Fatalf("CreateBook(%s/%s): %v", volume, name, err)
		}
		return b
	}

	// Volume 1 (including a book with leading/trailing spaces in volume name to check trim match)
	v1b1 := mkBook(series, "第1卷", "第1话.cbz", 1*time.Hour, "v1_1.webp")
	v1b2 := mkBook(series, " 第1卷 ", "第2话.cbz", 2*time.Hour, "v1_2.webp")
	v1b3 := mkBook(series, "第1卷", "第3话.cbz", 3*time.Hour, "v1_3.webp")
	// Concurrent newly scanned books in Volume 1 (not included in submitted book_ids)
	v1New20 := mkBook(series, "第1卷", "第20话.cbz", 4*time.Hour, "v1_20.webp")
	v1New10 := mkBook(series, "第1卷", "第10话.cbz", 5*time.Hour, "v1_10.webp")
	// Standalone books
	s1 := mkBook(series, "", "番外1.cbz", 6*time.Hour, "s_1.webp")
	s2 := mkBook(series, "", "番外2.cbz", 7*time.Hour, "s_2.webp")
	// Foreign book in another series
	foreign := mkBook(otherSeries, "第1卷", "第1话.cbz", 8*time.Hour, "other_1.webp")

	// Validation errors
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第1卷", nil); !errors.Is(err, ErrManualOrderBooksRequired) {
		t.Fatalf("empty book_ids err = %v, want ErrManualOrderBooksRequired", err)
	}
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第1卷", []int64{v1b1.ID, v1b1.ID}); !errors.Is(err, ErrManualOrderDuplicateBook) {
		t.Fatalf("duplicate book_ids err = %v, want ErrManualOrderDuplicateBook", err)
	}
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第1卷", []int64{v1b1.ID, foreign.ID}); !errors.Is(err, ErrManualOrderBookForeign) {
		t.Fatalf("foreign book err = %v, want ErrManualOrderBookForeign", err)
	}
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第1卷", []int64{v1b1.ID, s1.ID}); !errors.Is(err, ErrManualOrderVolumeMismatch) {
		t.Fatalf("cross-volume book err = %v, want ErrManualOrderVolumeMismatch", err)
	}
	if _, err := store.SaveSeriesManualBookOrder(ctx, 999999, "第1卷", []int64{v1b1.ID}); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("missing series err = %v, want sql.ErrNoRows", err)
	}

	// Save custom order for Volume 1: [v1b3, v1b1, v1b2]; leave v1New10 & v1New20 unsubmitted.
	// Expected: manual_order = 10, 20, 30 for submitted; NULL for v1New10 & v1New20 (falling at tail sorted by auto: 10 -> 20).
	updated, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第1卷", []int64{v1b3.ID, v1b1.ID, v1b2.ID})
	if err != nil {
		t.Fatalf("SaveSeriesManualBookOrder(vol1): %v", err)
	}
	if updated.BookSortMode != string(booksort.ModeManual) {
		t.Fatalf("book_sort_mode = %q, want manual", updated.BookSortMode)
	}

	books, err := store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	wantVol1Manual := []struct {
		id     int64
		manual sql.NullInt64
	}{
		{v1b3.ID, sql.NullInt64{Int64: 10, Valid: true}},
		{v1b1.ID, sql.NullInt64{Int64: 20, Valid: true}},
		{v1b2.ID, sql.NullInt64{Int64: 30, Valid: true}},
		{v1New10.ID, sql.NullInt64{Valid: false}},
		{v1New20.ID, sql.NullInt64{Valid: false}},
		{s1.ID, sql.NullInt64{Valid: false}},
		{s2.ID, sql.NullInt64{Valid: false}},
	}
	if len(books) != len(wantVol1Manual) {
		t.Fatalf("books len=%d, want %d", len(books), len(wantVol1Manual))
	}
	for i, w := range wantVol1Manual {
		if books[i].ID != w.id || books[i].ManualOrder != w.manual {
			t.Fatalf("after save vol1 [%d] = (id=%d manual=%+v), want (id=%d manual=%+v)",
				i, books[i].ID, books[i].ManualOrder, w.id, w.manual)
		}
	}
	coverBook, err := store.GetEnrichmentCoverBook(ctx, series.ID)
	if err != nil || coverBook.ID != v1b3.ID {
		t.Fatalf("cover book after save vol1 = %+v err=%v, want %d", coverBook, err, v1b3.ID)
	}

	// Also save custom order for standalone: [s2, s1].
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "", []int64{s2.ID, s1.ID}); err != nil {
		t.Fatalf("SaveSeriesManualBookOrder(standalone): %v", err)
	}
	books, err = store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	if books[5].ID != s2.ID || books[6].ID != s1.ID {
		t.Fatalf("standalone order = (%d, %d), want (%d, %d)", books[5].ID, books[6].ID, s2.ID, s1.ID)
	}

	// Reset ONLY Volume 1 (mode nil): Vol 1 manual_order cleared and falls back to auto,
	// while standalone keeps its manual_order and series stays in manual mode.
	vol1Scope := "第1卷"
	afterVol1Reset, err := store.ResetSeriesManualBookOrder(ctx, series.ID, &vol1Scope, nil)
	if err != nil {
		t.Fatalf("ResetSeriesManualBookOrder(vol1): %v", err)
	}
	if afterVol1Reset.BookSortMode != string(booksort.ModeManual) {
		t.Fatalf("after single-volume reset with remaining manual standalone, mode = %q, want manual", afterVol1Reset.BookSortMode)
	}
	books, err = store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	wantAfterVol1Reset := []int64{v1b1.ID, v1b2.ID, v1b3.ID, v1New10.ID, v1New20.ID, s2.ID, s1.ID}
	for i, wantID := range wantAfterVol1Reset {
		if books[i].ID != wantID {
			t.Fatalf("after vol1 reset [%d] = %d, want %d", i, books[i].ID, wantID)
		}
	}
	if books[0].ManualOrder.Valid || !books[5].ManualOrder.Valid {
		t.Fatalf("expected vol1 manual_order cleared and standalone preserved: vol1=%+v standalone=%+v", books[0].ManualOrder, books[5].ManualOrder)
	}
	coverBook, err = store.GetEnrichmentCoverBook(ctx, series.ID)
	if err != nil || coverBook.ID != v1b1.ID {
		t.Fatalf("cover book after vol1 reset = %+v err=%v, want %d", coverBook, err, v1b1.ID)
	}

	// Reset standalone (the last remaining manually ordered scope) with mode nil:
	// no manual_order remains anywhere in the series, so mode returns to auto.
	standaloneScope := ""
	afterStandaloneReset, err := store.ResetSeriesManualBookOrder(ctx, series.ID, &standaloneScope, nil)
	if err != nil {
		t.Fatalf("ResetSeriesManualBookOrder(standalone): %v", err)
	}
	if afterStandaloneReset.BookSortMode != string(booksort.ModeAuto) {
		t.Fatalf("after resetting last manual scope, mode = %q, want auto", afterStandaloneReset.BookSortMode)
	}
	books, err = store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	if books[5].ID != s1.ID || books[6].ID != s2.ID || books[5].ManualOrder.Valid {
		t.Fatalf("standalone not reset: got (%d %+v, %d %+v)", books[5].ID, books[5].ManualOrder, books[6].ID, books[6].ManualOrder)
	}

	// Save manual again, then full-series reset (volume=nil, mode=nil) clears all and sets auto.
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第1卷", []int64{v1b2.ID, v1b1.ID, v1b3.ID}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "", []int64{s2.ID, s1.ID}); err != nil {
		t.Fatal(err)
	}
	afterFullReset, err := store.ResetSeriesManualBookOrder(ctx, series.ID, nil, nil)
	if err != nil {
		t.Fatalf("ResetSeriesManualBookOrder(all): %v", err)
	}
	if afterFullReset.BookSortMode != string(booksort.ModeAuto) {
		t.Fatalf("full reset mode = %q, want auto", afterFullReset.BookSortMode)
	}
	books, err = store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, b := range books {
		if b.ManualOrder.Valid {
			t.Fatalf("full reset left manual_order on book %d: %+v", b.ID, b.ManualOrder)
		}
	}
}

func TestSaveManualOrderFromNaturalAndModifiedAtSnapshotsSiblingVolumes(t *testing.T) {
	ctx := context.Background()
	store := newStoreForTest(t)

	lib, err := store.CreateLibrary(ctx, CreateLibraryParams{
		Name:         "SiblingLib",
		Path:         filepath.Join(t.TempDir(), "siblinglib"),
		ScanMode:     "none",
		ScanInterval: 60,
		ScanFormats:  "cbz",
	})
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	series, err := store.CreateSeries(ctx, CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "MultiVol Series",
		Path:        filepath.Join(lib.Path, "MultiVol Series"),
		NameInitial: "M",
	})
	if err != nil {
		t.Fatalf("CreateSeries: %v", err)
	}

	base := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	mkBook := func(volume, name string, modOffset time.Duration) Book {
		t.Helper()
		b, err := store.CreateBook(ctx, CreateBookParams{
			SeriesID:       series.ID,
			LibraryID:      lib.ID,
			Volume:         volume,
			Name:           name,
			Path:           filepath.Join(series.Path, volume, name),
			Size:           100,
			FileModifiedAt: base.Add(modOffset),
			SortNumber:     ExtractBookSortNumber(name, sql.NullString{}),
			PageCount:      10,
		})
		if err != nil {
			t.Fatalf("CreateBook(%s/%s): %v", volume, name, err)
		}
		return b
	}

	v1a := mkBook("第1卷", "第1话.cbz", 2*time.Hour)
	v1b := mkBook("第1卷", "第2话.cbz", 1*time.Hour)
	// Volume 2:
	// - auto:        v2Ch1 (1) -> v2Alpha (99)
	// - natural:     v2Alpha ("aaa...") -> v2Ch1 ("第1话...")
	// - modified_at: v2Alpha (oldest) -> v2Ch1
	v2Ch1 := mkBook("第2卷", "第1话.cbz", 4*time.Hour)
	v2Alpha := mkBook("第2卷", "aaa 第99话.cbz", 3*time.Hour)
	// Standalone:
	// - auto:        sCh1 (1) -> sCh2 (2)
	// - modified_at: sCh2 (oldest) -> sCh1
	sCh1 := mkBook("", "第1话.cbz", 6*time.Hour)
	sCh2 := mkBook("", "第2话.cbz", 5*time.Hour)

	// 1) In natural mode, save manual order for Vol 1: Vol 2 and standalone must be snapshotted
	// in natural order instead of silently reverting to auto.
	if _, err := store.UpdateSeriesBookSortMode(ctx, series.ID, booksort.ModeNatural); err != nil {
		t.Fatalf("UpdateSeriesBookSortMode(natural): %v", err)
	}
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第1卷", []int64{v1b.ID, v1a.ID}); err != nil {
		t.Fatalf("SaveSeriesManualBookOrder(vol1 from natural): %v", err)
	}
	books, err := store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	wantFromNatural := []struct {
		id     int64
		manual int64
	}{
		{v1b.ID, 10},
		{v1a.ID, 20},
		{v2Alpha.ID, 10},
		{v2Ch1.ID, 20},
		{sCh1.ID, 10},
		{sCh2.ID, 20},
	}
	for i, w := range wantFromNatural {
		if books[i].ID != w.id || !books[i].ManualOrder.Valid || books[i].ManualOrder.Int64 != w.manual {
			t.Fatalf("from natural [%d] = (id=%d manual=%+v), want (id=%d manual=%d)",
				i, books[i].ID, books[i].ManualOrder, w.id, w.manual)
		}
	}

	// 2) Reset standalone only, switch to modified_at (keeping Vol 2's preserved manual_order),
	// then save Vol 1 manually: Vol 2's preserved manual_order must NOT be overwritten, while
	// standalone (which has no manual_order) is snapshotted in modified_at order (sCh2 -> sCh1).
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第2卷", []int64{v2Ch1.ID, v2Alpha.ID}); err != nil {
		t.Fatalf("SaveSeriesManualBookOrder(vol2 custom): %v", err)
	}
	standaloneScope := ""
	if _, err := store.ResetSeriesManualBookOrder(ctx, series.ID, &standaloneScope, nil); err != nil {
		t.Fatalf("ResetSeriesManualBookOrder(standalone): %v", err)
	}
	if _, err := store.UpdateSeriesBookSortMode(ctx, series.ID, booksort.ModeModifiedAt); err != nil {
		t.Fatalf("UpdateSeriesBookSortMode(modified_at): %v", err)
	}
	if _, err := store.SaveSeriesManualBookOrder(ctx, series.ID, "第1卷", []int64{v1a.ID, v1b.ID}); err != nil {
		t.Fatalf("SaveSeriesManualBookOrder(vol1 from modified_at): %v", err)
	}
	books, err = store.ListBooksBySeries(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	wantFromModifiedAt := []struct {
		id     int64
		manual int64
	}{
		{v1a.ID, 10},
		{v1b.ID, 20},
		// Vol 2 kept its preserved manual order (v2Ch1=10, v2Alpha=20) rather than modified_at snapshot.
		{v2Ch1.ID, 10},
		{v2Alpha.ID, 20},
		// Standalone had no manual_order, so it snapshotted modified_at order (sCh2 -> sCh1).
		{sCh2.ID, 10},
		{sCh1.ID, 20},
	}
	for i, w := range wantFromModifiedAt {
		if books[i].ID != w.id || !books[i].ManualOrder.Valid || books[i].ManualOrder.Int64 != w.manual {
			t.Fatalf("from modified_at [%d] = (id=%d manual=%+v), want (id=%d manual=%d)",
				i, books[i].ID, books[i].ManualOrder, w.id, w.manual)
		}
	}
}
