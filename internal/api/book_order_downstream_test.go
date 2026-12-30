package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/database"
	"yomifolio/internal/seriesmeta"
)

// TestSeriesBookOrderModesUnifyCoverReadingListAndKeepExternalNumbersPure verifies that switching
// a series across auto, natural, modified_at, and manual modes updates the series default cover,
// reading-list next_book_id and cover, delegated cover lookup, and Mihon chapter ordering in lockstep,
// while Mihon sort_number and ComicInfo.xml <Number> export remain pure semantic numbers.
func TestSeriesBookOrderModesUnifyCoverReadingListAndKeepExternalNumbersPure(t *testing.T) {
	ctx := context.Background()
	c, store, _, rootDir := newTestController(t)
	cfg := c.currentConfig()
	cfg.Protocols.Mihon.Enabled = true
	c.config.Replace(&cfg)

	mkTestUser(t, store, "admin", database.RoleAdmin)
	session := newRouteServer(t, c).signIn("admin")

	libPath := filepath.Join(rootDir, "UnifiedLib")
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{
		Name:         "UnifiedLib",
		Path:         libPath,
		ScanMode:     "none",
		ScanInterval: 60,
		ScanFormats:  "cbz",
	})
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	seriesPath := filepath.Join(libPath, "Unified Series")
	series, err := store.CreateSeries(ctx, database.CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Unified Series",
		Path:        seriesPath,
		NameInitial: "U",
	})
	if err != nil {
		t.Fatalf("CreateSeries: %v", err)
	}

	baseTime := time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)
	seedBook := func(name string, modOffset time.Duration, cover string) database.Book {
		t.Helper()
		b, err := store.CreateBook(ctx, database.CreateBookParams{
			SeriesID:       series.ID,
			LibraryID:      lib.ID,
			Name:           name,
			Path:           filepath.Join(seriesPath, name),
			Size:           100,
			FileModifiedAt: baseTime.Add(modOffset),
			Title:          sql.NullString{String: name, Valid: true},
			SortNumber:     database.ExtractBookSortNumber(name, sql.NullString{}),
			PageCount:      10,
			CoverPath:      sql.NullString{String: cover, Valid: cover != ""},
		})
		if err != nil {
			t.Fatalf("CreateBook(%s): %v", name, err)
		}
		return b
	}

	// Distinct winners per mode:
	// - auto:        bCh4 (4 < 5 < 160 < 999 < unnumbered)
	// - natural:     bAlpha ("aaa 第999局.cbz" sorts before "第...")
	// - modified_at: bCh160 (oldest file_modified_at)
	// - manual:      bCh5 (manual_order=10)
	bCh160 := seedBook("第160局 5决.cbz", 1*time.Hour, "cover_160.webp")
	bCh5 := seedBook("第5局 惨败.cbz", 3*time.Hour, "cover_5.webp")
	bCh4 := seedBook("第4局 愚弄.cbz", 2*time.Hour, "cover_4.webp")
	bAlpha := seedBook("aaa 第999局.cbz", 4*time.Hour, "cover_alpha.webp")
	bExtra := seedBook("附录.cbz", 5*time.Hour, "cover_extra.webp")

	var list ReadingListView
	session.call(http.MethodPost, "/api/reading-lists/", map[string]any{"name": "Canonical Queue"}, http.StatusCreated, &list)
	session.call(http.MethodPost, listPath(list.ID, "/items"), map[string]any{"series_id": series.ID}, http.StatusCreated, nil)

	wantSemanticSort := map[int64]float64{
		bCh4.ID:   4,
		bCh5.ID:   5,
		bCh160.ID: 160,
		bAlpha.ID: 999,
		bExtra.ID: 0,
	}
	wantComicInfoNumber := map[int64]string{
		bCh4.ID:   "4",
		bCh5.ID:   "5",
		bCh160.ID: "160",
		bAlpha.ID: "999",
		bExtra.ID: "",
	}

	sqlStore := store.(*database.SqlStore)
	delegatedStore := delegated.NewSQLStore(sqlStore.DB())

	assertMode := func(mode string, wantOrder []database.Book) {
		t.Helper()
		wantFirst := wantOrder[0]
		wantCover := wantFirst.CoverPath.String

		// 1. Reading list HTTP endpoint reflects new default cover and next_book_id.
		var rlItems []ReadingListItemView
		session.call(http.MethodGet, listPath(list.ID, "/items"), nil, http.StatusOK, &rlItems)
		if len(rlItems) != 1 {
			t.Fatalf("%s: reading list items len=%d, want 1", mode, len(rlItems))
		}
		if rlItems[0].NextBookID != wantFirst.ID {
			t.Errorf("%s: reading list next_book_id = %d, want %d", mode, rlItems[0].NextBookID, wantFirst.ID)
		}
		if rlItems[0].CoverPath != wantCover {
			t.Errorf("%s: reading list cover_path = %q, want %q", mode, rlItems[0].CoverPath, wantCover)
		}

		// 2. Series context HTTP endpoint reflects new canonical book order and continue target.
		var seriesCtx SeriesContextResponse
		session.call(http.MethodGet, "/api/series/"+strconv.FormatInt(series.ID, 10)+"/context", nil, http.StatusOK, &seriesCtx)
		if len(seriesCtx.Books) != len(wantOrder) || seriesCtx.Books[0].ID != wantFirst.ID {
			t.Errorf("%s: series context first book = %+v, want %d", mode, seriesCtx.Books, wantFirst.ID)
		}
		if seriesCtx.Continue.NextUnreadBookID == nil || *seriesCtx.Continue.NextUnreadBookID != wantFirst.ID {
			t.Errorf("%s: series context next_unread_book_id = %v, want %d", mode, seriesCtx.Continue.NextUnreadBookID, wantFirst.ID)
		}

		// 2b. Library series search reflects new default cover_path from series_stats.
		var shelfPage SeriesPage
		session.call(http.MethodGet, "/api/series/search?libraryId="+strconv.FormatInt(lib.ID, 10)+"&limit=10", nil, http.StatusOK, &shelfPage)
		if len(shelfPage.Items) != 1 || shelfPage.Items[0].CoverPath == nil || *shelfPage.Items[0].CoverPath != wantCover {
			t.Errorf("%s: series search page cover = %+v, want %q", mode, shelfPage.Items, wantCover)
		}

		// 3. Delegated SeriesCoverBook picks the new canonical first book.
		gotDelegatedCover, err := delegatedStore.SeriesCoverBook(ctx, series.ID)
		if err != nil {
			t.Fatalf("%s: SeriesCoverBook: %v", mode, err)
		}
		if gotDelegatedCover != wantFirst.ID {
			t.Errorf("%s: delegated SeriesCoverBook = %d, want %d", mode, gotDelegatedCover, wantFirst.ID)
		}

		// 4. Mihon series detail cover URL points to the new canonical first book.
		detailRec := httptest.NewRecorder()
		c.reader.mihonSeriesDetail(detailRec, requestWithRouteParam(http.MethodGet, "/api/mihon/v1/series/1", nil, "seriesId", strconv.FormatInt(series.ID, 10)))
		if detailRec.Code != http.StatusOK {
			t.Fatalf("%s: mihonSeriesDetail status=%d", mode, detailRec.Code)
		}
		var mihonDetail MihonSeriesResponse
		if err := json.NewDecoder(detailRec.Body).Decode(&mihonDetail); err != nil {
			t.Fatalf("%s: decode mihonDetail: %v", mode, err)
		}
		wantMihonCover := fmt.Sprintf("/api/mihon/v1/covers/%d", wantFirst.ID)
		if mihonDetail.CoverURL != wantMihonCover {
			t.Errorf("%s: mihonDetail.CoverURL = %q, want %q", mode, mihonDetail.CoverURL, wantMihonCover)
		}

		// 5. Mihon chapter list follows canonical order, while sort_number stays pure semantic.
		booksRec := httptest.NewRecorder()
		c.reader.mihonSeriesBooks(booksRec, requestWithRouteParam(http.MethodGet, "/api/mihon/v1/series/1/books", nil, "seriesId", strconv.FormatInt(series.ID, 10)))
		if booksRec.Code != http.StatusOK {
			t.Fatalf("%s: mihonSeriesBooks status=%d", mode, booksRec.Code)
		}
		var mihonBooks []MihonBookResponse
		if err := json.NewDecoder(booksRec.Body).Decode(&mihonBooks); err != nil {
			t.Fatalf("%s: decode mihonBooks: %v", mode, err)
		}
		if len(mihonBooks) != len(wantOrder) {
			t.Fatalf("%s: mihonBooks len=%d, want %d", mode, len(mihonBooks), len(wantOrder))
		}
		for i, wantBook := range wantOrder {
			if mihonBooks[i].ID != wantBook.ID {
				t.Errorf("%s: mihonBooks[%d].ID = %d, want %d", mode, i, mihonBooks[i].ID, wantBook.ID)
			}
			if mihonBooks[i].SortNumber != wantSemanticSort[wantBook.ID] {
				t.Errorf("%s: mihonBooks[%d] (id=%d) sort_number = %v, want pure semantic %v",
					mode, i, wantBook.ID, mihonBooks[i].SortNumber, wantSemanticSort[wantBook.ID])
			}
		}

		// 6. ComicInfo.xml <Number> export stays pure semantic (never polluted by timestamps or manual ranks).
		freshSeries, err := store.GetSeries(ctx, series.ID)
		if err != nil {
			t.Fatalf("%s: GetSeries: %v", mode, err)
		}
		dbBooks, err := store.ListBooksBySeries(ctx, series.ID)
		if err != nil {
			t.Fatalf("%s: ListBooksBySeries: %v", mode, err)
		}
		for _, dbBook := range dbBooks {
			info := seriesmeta.BuildComicInfoForBook(dbBook, freshSeries, nil, nil)
			if info.Number != wantComicInfoNumber[dbBook.ID] {
				t.Errorf("%s: ComicInfo <Number> for book %d (%s) = %q, want pure semantic %q",
					mode, dbBook.ID, dbBook.Name, info.Number, wantComicInfoNumber[dbBook.ID])
			}
		}
	}

	// auto
	assertMode("auto", []database.Book{bCh4, bCh5, bCh160, bAlpha, bExtra})

	// natural
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'natural' WHERE id = ?`, series.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, series.ID); err != nil {
		t.Fatal(err)
	}
	assertMode("natural", []database.Book{bAlpha, bCh4, bCh5, bCh160, bExtra})

	// modified_at
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'modified_at' WHERE id = ?`, series.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, series.ID); err != nil {
		t.Fatal(err)
	}
	assertMode("modified_at", []database.Book{bCh160, bCh4, bCh5, bAlpha, bExtra})

	// manual
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'manual' WHERE id = ?`, series.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := sqlStore.DB().ExecContext(ctx, `UPDATE books SET manual_order = 10 WHERE id = ?`, bCh5.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.RefreshSeriesBookOrder(ctx, series.ID); err != nil {
		t.Fatal(err)
	}
	assertMode("manual", []database.Book{bCh5, bCh4, bCh160, bAlpha, bExtra})
}
