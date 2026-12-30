package scanner

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"yomifolio/internal/config"
	"yomifolio/internal/database"
)

func TestScanWritesNullSortNumberWhenUnnumberedAndIgnoresComicInfoNumber(t *testing.T) {
	_, store, lib, libraryPath := newScannerTestLibrary(t)
	seriesDir := filepath.Join(libraryPath, "Series Alpha")

	comicInfo99 := []byte(`<?xml version="1.0"?><ComicInfo><Number>99</Number></ComicInfo>`)
	comicInfo888 := []byte(`<?xml version="1.0"?><ComicInfo><Number>888</Number></ComicInfo>`)

	if err := writeScannerTestCBZ(filepath.Join(seriesDir, "附录.cbz"), map[string][]byte{
		"001.png":       testPNG1x1,
		"ComicInfo.xml": comicInfo99,
	}); err != nil {
		t.Fatalf("write unnumbered cbz: %v", err)
	}
	if err := writeScannerTestCBZ(filepath.Join(seriesDir, "第4局 愚弄.cbz"), map[string][]byte{
		"001.png":       testPNG1x1,
		"ComicInfo.xml": comicInfo888,
	}); err != nil {
		t.Fatalf("write numbered cbz: %v", err)
	}

	s := NewScanner(store, config.NewManager(newProfileScanTestConfig(t, config.ScanProfileMetadata)))
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := s.ScanLibrary(ctx, lib.ID, libraryPath, false, nil); err != nil {
		t.Fatalf("ScanLibrary: %v", err)
	}
	if err := s.waitForCoverQueue(ctx); err != nil {
		t.Fatalf("waitForCoverQueue: %v", err)
	}

	seriesList, err := store.ListSeriesByLibraryLite(ctx, lib.ID)
	if err != nil || len(seriesList) != 1 {
		t.Fatalf("ListSeriesByLibraryLite: len=%d err=%v", len(seriesList), err)
	}
	books, err := store.ListBooksBySeries(ctx, seriesList[0].ID)
	if err != nil || len(books) != 2 {
		t.Fatalf("ListBooksBySeries: len=%d err=%v", len(books), err)
	}
	byName := map[string]database.Book{}
	for _, b := range books {
		byName[b.Name] = b
	}

	extra := byName["附录.cbz"]
	if extra.SortNumber.Valid {
		t.Fatalf("unnumbered book sort_number = %+v, want NULL (must not be 0 or ComicInfo <Number>)", extra.SortNumber)
	}
	if extra.CanonicalOrder != 2 {
		t.Fatalf("unnumbered book canonical_order = %d, want 2", extra.CanonicalOrder)
	}

	ch4 := byName["第4局 愚弄.cbz"]
	if !ch4.SortNumber.Valid || ch4.SortNumber.Float64 != 4 {
		t.Fatalf("numbered book sort_number = %+v, want 4 (must stay filename-driven, not ComicInfo 888)", ch4.SortNumber)
	}
	if ch4.CanonicalOrder != 1 {
		t.Fatalf("numbered book canonical_order = %d, want 1", ch4.CanonicalOrder)
	}
}

func TestScanPreservesManualOrderAndAppendsNewBooksAtVolumeTail(t *testing.T) {
	_, store, lib, libraryPath := newScannerTestLibrary(t)
	seriesDir := filepath.Join(libraryPath, "Long Series")
	vol1Dir := filepath.Join(seriesDir, "第1卷")
	vol2Dir := filepath.Join(seriesDir, "第2卷")

	v1Ch10Path := filepath.Join(vol1Dir, "第10局.cbz")
	v1Ch2Path := filepath.Join(vol1Dir, "第2局.cbz")
	v2Ch1Path := filepath.Join(vol2Dir, "第1局.cbz")

	for _, dir := range []string{vol1Dir, vol2Dir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", dir, err)
		}
	}
	for _, p := range []string{v1Ch10Path, v1Ch2Path, v2Ch1Path} {
		if err := writeScannerTestCBZ(p, map[string][]byte{"001.png": testPNG1x1}); err != nil {
			t.Fatalf("write %s: %v", p, err)
		}
	}

	cfg := newProfileScanTestConfig(t, config.ScanProfileMetadata)
	manager := config.NewManager(cfg)
	s := NewScanner(store, manager)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	if err := s.ScanLibrary(ctx, lib.ID, libraryPath, false, nil); err != nil {
		t.Fatalf("initial scan: %v", err)
	}
	if err := s.waitForCoverQueue(ctx); err != nil {
		t.Fatalf("wait covers: %v", err)
	}

	seriesList, err := store.ListSeriesByLibraryLite(ctx, lib.ID)
	if err != nil || len(seriesList) != 1 {
		t.Fatalf("series: len=%d err=%v", len(seriesList), err)
	}
	sid := seriesList[0].ID

	loadByPath := func() map[string]database.Book {
		t.Helper()
		books, err := store.ListBooksBySeries(ctx, sid)
		if err != nil {
			t.Fatalf("ListBooksBySeries: %v", err)
		}
		out := make(map[string]database.Book, len(books))
		for _, b := range books {
			out[b.Path] = b
		}
		return out
	}

	initial := loadByPath()
	// Switch series to manual mode and assign explicit manual_order: 第10局 (10) before 第2局 (20) in Vol 1.
	if _, err := store.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'manual' WHERE id = ?`, sid); err != nil {
		t.Fatalf("set manual mode: %v", err)
	}
	for _, upd := range []struct {
		id    int64
		order int64
	}{
		{initial[v1Ch10Path].ID, 10},
		{initial[v1Ch2Path].ID, 20},
		{initial[v2Ch1Path].ID, 10},
	} {
		if _, err := store.DB().ExecContext(ctx, `UPDATE books SET manual_order = ? WHERE id = ?`, upd.order, upd.id); err != nil {
			t.Fatalf("set manual_order: %v", err)
		}
	}
	if err := store.RefreshSeriesBookOrder(ctx, sid); err != nil {
		t.Fatalf("RefreshSeriesBookOrder: %v", err)
	}

	// 1) Incremental rescan after modifying a file must preserve manual_order.
	if err := writeScannerTestCBZ(v1Ch10Path, map[string][]byte{"001.png": testPNG1x1, "002.png": testPNG1x1}); err != nil {
		t.Fatalf("rewrite v1Ch10: %v", err)
	}
	bumpModTime(t, v1Ch10Path)
	if err := s.ScanLibrary(ctx, lib.ID, libraryPath, false, nil); err != nil {
		t.Fatalf("incremental rescan: %v", err)
	}
	if err := s.waitForCoverQueue(ctx); err != nil {
		t.Fatalf("wait covers: %v", err)
	}

	// 2) Force rescan (metadata profile) must preserve manual_order and book_sort_mode.
	if err := s.ScanLibrary(ctx, lib.ID, libraryPath, true, nil); err != nil {
		t.Fatalf("force metadata rescan: %v", err)
	}
	if err := s.waitForCoverQueue(ctx); err != nil {
		t.Fatalf("wait covers: %v", err)
	}

	// 3) Force rescan (fast profile) must also preserve manual_order.
	cfg.Scanner.ScanProfile = config.ScanProfileFast
	manager.Replace(cfg)
	if err := s.ScanLibrary(ctx, lib.ID, libraryPath, true, nil); err != nil {
		t.Fatalf("force fast rescan: %v", err)
	}

	cfg.Scanner.ScanProfile = config.ScanProfileMetadata
	manager.Replace(cfg)

	afterRescan := loadByPath()
	if got := afterRescan[v1Ch10Path].ManualOrder; !got.Valid || got.Int64 != 10 {
		t.Fatalf("v1Ch10 manual_order lost after rescans: %+v", got)
	}
	if got := afterRescan[v1Ch2Path].ManualOrder; !got.Valid || got.Int64 != 20 {
		t.Fatalf("v1Ch2 manual_order lost after rescans: %+v", got)
	}
	if got := afterRescan[v2Ch1Path].ManualOrder; !got.Valid || got.Int64 != 10 {
		t.Fatalf("v2Ch1 manual_order lost after rescans: %+v", got)
	}
	gotSeries, err := store.GetSeries(ctx, sid)
	if err != nil || gotSeries.BookSortMode != "manual" {
		t.Fatalf("series.book_sort_mode = %q err=%v, want manual", gotSeries.BookSortMode, err)
	}

	// 4) Scan newly added books into Vol 1: they must stay manual_order=NULL, append at Vol 1 tail
	//    sorted by auto (第5局 -> 第160局), and refresh canonical_order + series_stats.
	v1Ch160Path := filepath.Join(vol1Dir, "第160局 5决.cbz")
	v1Ch5Path := filepath.Join(vol1Dir, "第5局 惨败.cbz")
	for _, p := range []string{v1Ch160Path, v1Ch5Path} {
		if err := writeScannerTestCBZ(p, map[string][]byte{"001.png": testPNG1x1}); err != nil {
			t.Fatalf("write new book %s: %v", p, err)
		}
	}
	if err := s.ScanLibrary(ctx, lib.ID, libraryPath, false, nil); err != nil {
		t.Fatalf("scan newly added books: %v", err)
	}
	if err := s.waitForCoverQueue(ctx); err != nil {
		t.Fatalf("wait covers: %v", err)
	}

	final := loadByPath()
	if final[v1Ch5Path].ManualOrder.Valid || final[v1Ch160Path].ManualOrder.Valid {
		t.Fatalf("newly scanned books should have NULL manual_order, got ch5=%+v ch160=%+v",
			final[v1Ch5Path].ManualOrder, final[v1Ch160Path].ManualOrder)
	}

	wantCanonical := map[string]int64{
		v1Ch10Path:  1,
		v1Ch2Path:   2,
		v1Ch5Path:   3,
		v1Ch160Path: 4,
		v2Ch1Path:   5,
	}
	for path, wantOrder := range wantCanonical {
		if got := final[path].CanonicalOrder; got != wantOrder {
			t.Errorf("book %s canonical_order = %d, want %d", filepath.Base(path), got, wantOrder)
		}
	}

	gotSeries, err = store.GetSeries(ctx, sid)
	if err != nil {
		t.Fatalf("GetSeries: %v", err)
	}
	if gotSeries.BookCount != 5 {
		t.Fatalf("series.book_count = %d, want 5", gotSeries.BookCount)
	}
	var statsCount int
	if err := store.DB().QueryRowContext(ctx, `SELECT COUNT(*) FROM series_stats WHERE series_id = ?`, sid).Scan(&statsCount); err != nil {
		t.Fatalf("query series_stats: %v", err)
	}
	if statsCount != 1 {
		t.Fatalf("expected series_stats row to be refreshed, got %d rows", statsCount)
	}
}

func TestCleanupLibraryRefreshesCanonicalOrderAndStatsOnBookDeletion(t *testing.T) {
	_, store, lib, libraryPath := newScannerTestLibrary(t)
	seriesDir := filepath.Join(libraryPath, "Cleanup Series")
	ch1 := filepath.Join(seriesDir, "第1话.cbz")
	ch2 := filepath.Join(seriesDir, "第2话.cbz")
	ch3 := filepath.Join(seriesDir, "第3话.cbz")
	if err := os.MkdirAll(seriesDir, 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", seriesDir, err)
	}
	for _, p := range []string{ch1, ch2, ch3} {
		if err := writeScannerTestCBZ(p, map[string][]byte{"001.png": testPNG1x1}); err != nil {
			t.Fatalf("write %s: %v", p, err)
		}
	}

	s := NewScanner(store, config.NewManager(newProfileScanTestConfig(t, config.ScanProfileMetadata)))
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := s.ScanLibrary(ctx, lib.ID, libraryPath, false, nil); err != nil {
		t.Fatalf("initial scan: %v", err)
	}
	if err := s.waitForCoverQueue(ctx); err != nil {
		t.Fatalf("wait covers: %v", err)
	}

	seriesList, err := store.ListSeriesByLibraryLite(ctx, lib.ID)
	if err != nil || len(seriesList) != 1 {
		t.Fatalf("series: len=%d err=%v", len(seriesList), err)
	}
	sid := seriesList[0].ID

	if err := os.Remove(ch1); err != nil {
		t.Fatalf("remove ch1: %v", err)
	}
	if err := s.CleanupLibrary(ctx, lib.ID); err != nil {
		t.Fatalf("CleanupLibrary: %v", err)
	}

	books, err := store.ListBooksBySeries(ctx, sid)
	if err != nil || len(books) != 2 {
		t.Fatalf("remaining books: len=%d err=%v", len(books), err)
	}
	byName := map[string]database.Book{}
	for _, b := range books {
		byName[b.Name] = b
	}
	if byName["第2话.cbz"].CanonicalOrder != 1 || byName["第3话.cbz"].CanonicalOrder != 2 {
		t.Fatalf("canonical_order after deletion = [ch2:%d, ch3:%d], want [1, 2]",
			byName["第2话.cbz"].CanonicalOrder, byName["第3话.cbz"].CanonicalOrder)
	}

	var coverBookID int64
	if err := store.DB().QueryRowContext(ctx, `SELECT cover_book_id FROM series_stats WHERE series_id = ?`, sid).Scan(&coverBookID); err != nil {
		t.Fatalf("read series_stats: %v", err)
	}
	if coverBookID != byName["第2话.cbz"].ID {
		t.Fatalf("series_stats.cover_book_id = %d, want %d (第2话)", coverBookID, byName["第2话.cbz"].ID)
	}
}
