package database

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
	"time"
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

	// Switch to natural: Vol 1 natural order ("第4局" < "第5局" < "第160局"), wait: let's add a book where natural != auto!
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
