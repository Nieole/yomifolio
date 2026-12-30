// Admin switching of a series' persistent book ordering strategy through the real route table:
// typed mode updates, auth/CSRF/validation refusals, manual snapshot/preservation, and downstream
// propagation across series context, reader navigation, continue reading, reading lists, and cover.

package api

import (
	"context"
	"database/sql"
	"net/http"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"yomifolio/internal/database"
)

func TestSeriesBookOrderModeSwitchUpdatesContextReaderContinueReadingListAndCover(t *testing.T) {
	ctx := context.Background()
	c, store, _, rootDir := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	admin := newRouteServer(t, c).signIn("admin")

	libPath := filepath.Join(rootDir, "ModeLib")
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{
		Name:         "ModeLib",
		Path:         libPath,
		ScanMode:     "none",
		ScanInterval: 60,
		ScanFormats:  "cbz",
	})
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	seriesPath := filepath.Join(libPath, "Mode Series")
	series, err := store.CreateSeries(ctx, database.CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Mode Series",
		Path:        seriesPath,
		NameInitial: "M",
	})
	if err != nil {
		t.Fatalf("CreateSeries: %v", err)
	}

	baseTime := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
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

	// Distinct first book per mode:
	// - auto:        bCh4 -> bCh5 -> bCh160 -> bAlpha
	// - natural:     bAlpha -> bCh4 -> bCh5 -> bCh160
	// - modified_at: bCh160 -> bCh4 -> bCh5 -> bAlpha
	bCh160 := seedBook("第160局 5决.cbz", 1*time.Hour, "cover_160.webp")
	bCh5 := seedBook("第5局 惨败.cbz", 3*time.Hour, "cover_5.webp")
	bCh4 := seedBook("第4局 愚弄.cbz", 2*time.Hour, "cover_4.webp")
	bAlpha := seedBook("aaa 第999局.cbz", 4*time.Hour, "cover_alpha.webp")

	var list ReadingListView
	admin.call(http.MethodPost, "/api/reading-lists/", map[string]any{"name": "Mode List"}, http.StatusCreated, &list)
	admin.call(http.MethodPost, listPath(list.ID, "/items"), map[string]any{"series_id": series.ID}, http.StatusCreated, nil)

	assertDownstream := func(wantMode SeriesBookSortMode, wantOrder []database.Book) {
		t.Helper()
		wantFirst := wantOrder[0]
		wantSecond := wantOrder[1]
		wantCover := wantFirst.CoverPath.String

		// 1) Series context: book_sort_mode, books order, continue.
		var seriesCtx SeriesContextResponse
		admin.call(http.MethodGet, seriesPathFor(series.ID, "/context"), nil, http.StatusOK, &seriesCtx)
		if seriesCtx.Series.BookSortMode != wantMode {
			t.Fatalf("%s: context series.book_sort_mode = %q, want %q", wantMode, seriesCtx.Series.BookSortMode, wantMode)
		}
		if len(seriesCtx.Books) != len(wantOrder) {
			t.Fatalf("%s: context books len=%d, want %d", wantMode, len(seriesCtx.Books), len(wantOrder))
		}
		for i, wantBook := range wantOrder {
			if seriesCtx.Books[i].ID != wantBook.ID {
				t.Fatalf("%s: context books[%d] = %d (%s), want %d (%s)",
					wantMode, i, seriesCtx.Books[i].ID, seriesCtx.Books[i].Name, wantBook.ID, wantBook.Name)
			}
		}
		if seriesCtx.Continue.NextUnreadBookID == nil || *seriesCtx.Continue.NextUnreadBookID != wantFirst.ID {
			t.Fatalf("%s: context continue.next_unread_book_id = %v, want %d", wantMode, seriesCtx.Continue.NextUnreadBookID, wantFirst.ID)
		}

		// 2) Reader book-next / book-prev.
		var nextBook BookView
		admin.call(http.MethodGet, bookPath("book-next", wantFirst.ID), nil, http.StatusOK, &nextBook)
		if nextBook.ID != wantSecond.ID {
			t.Fatalf("%s: book-next(%d) = %d, want %d", wantMode, wantFirst.ID, nextBook.ID, wantSecond.ID)
		}
		var prevBook BookView
		admin.call(http.MethodGet, bookPath("book-prev", wantSecond.ID), nil, http.StatusOK, &prevBook)
		if prevBook.ID != wantFirst.ID {
			t.Fatalf("%s: book-prev(%d) = %d, want %d", wantMode, wantSecond.ID, prevBook.ID, wantFirst.ID)
		}

		// 3) Continue endpoint.
		var cont SeriesContinue
		admin.call(http.MethodGet, seriesPathFor(series.ID, "/continue"), nil, http.StatusOK, &cont)
		if cont.NextUnreadBookID == nil || *cont.NextUnreadBookID != wantFirst.ID {
			t.Fatalf("%s: /continue next_unread_book_id = %v, want %d", wantMode, cont.NextUnreadBookID, wantFirst.ID)
		}

		// 4) Reading list next_book_id and default cover.
		var rlItems []ReadingListItemView
		admin.call(http.MethodGet, listPath(list.ID, "/items"), nil, http.StatusOK, &rlItems)
		if len(rlItems) != 1 || rlItems[0].NextBookID != wantFirst.ID || rlItems[0].CoverPath != wantCover {
			t.Fatalf("%s: reading list item = %+v, want next=%d cover=%q", wantMode, rlItems, wantFirst.ID, wantCover)
		}

		// 5) Shelf default cover and book_sort_mode.
		var page SeriesPage
		admin.call(http.MethodGet, "/api/series/search?libraryId="+strconv.FormatInt(lib.ID, 10)+"&limit=10", nil, http.StatusOK, &page)
		if len(page.Items) != 1 || page.Items[0].CoverPath == nil || *page.Items[0].CoverPath != wantCover {
			t.Fatalf("%s: shelf cover = %+v, want %q", wantMode, page.Items, wantCover)
		}
		if page.Items[0].BookSortMode != wantMode {
			t.Fatalf("%s: shelf book_sort_mode = %q, want %q", wantMode, page.Items[0].BookSortMode, wantMode)
		}
	}

	switchMode := func(mode SeriesBookSortMode) {
		t.Helper()
		var state SeriesBookOrderState
		admin.call(http.MethodPut, seriesPathFor(series.ID, "/book-order/mode"), map[string]any{"mode": mode}, http.StatusOK, &state)
		if state.SeriesID != series.ID || state.BookSortMode != mode {
			t.Fatalf("PUT mode %q answered %+v", mode, state)
		}
	}

	// Default auto mode.
	assertDownstream(SeriesBookSortModeAuto, []database.Book{bCh4, bCh5, bCh160, bAlpha})

	// Switch to natural.
	switchMode(SeriesBookSortModeNatural)
	assertDownstream(SeriesBookSortModeNatural, []database.Book{bAlpha, bCh4, bCh5, bCh160})

	// Switch to modified_at.
	switchMode(SeriesBookSortModeModifiedAt)
	assertDownstream(SeriesBookSortModeModifiedAt, []database.Book{bCh160, bCh4, bCh5, bAlpha})

	// Switch modified_at -> manual (first time): snapshots modified_at order into manual_order.
	switchMode(SeriesBookSortModeManual)
	assertDownstream(SeriesBookSortModeManual, []database.Book{bCh160, bCh4, bCh5, bAlpha})

	// Switch manual -> auto: restores auto order without clearing manual_order.
	switchMode(SeriesBookSortModeAuto)
	assertDownstream(SeriesBookSortModeAuto, []database.Book{bCh4, bCh5, bCh160, bAlpha})

	// Switch auto -> manual again: restores preserved manual_order (modified_at snapshot).
	switchMode(SeriesBookSortModeManual)
	assertDownstream(SeriesBookSortModeManual, []database.Book{bCh160, bCh4, bCh5, bAlpha})
}

func TestSeriesBookOrderModeAuthCSRFAndValidationRefusals(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	_, series, _ := seedBookFixture(t, store, rootDir, "Lib", "Series", "01.cbz", 10)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	mkTestUser(t, store, "reader", database.RoleRegular)
	server := newRouteServer(t, c)
	admin := server.signIn("admin")
	reader := server.signIn("reader")

	path := seriesPathFor(series.ID, "/book-order/mode")

	// Regular user refused with admin_required (bilingual).
	denied := reader.refused(http.MethodPut, path, map[string]any{"mode": "natural"}, http.StatusForbidden, "admin_required")
	if denied.ZH == "" || denied.EN == "" || denied.ZH == denied.EN {
		t.Fatalf("admin_required answer = %+v", denied)
	}

	// Missing / wrong CSRF token refused with csrf_invalid (bilingual).
	noCSRF := *admin
	noCSRF.csrf = ""
	csrfMissing := noCSRF.refused(http.MethodPut, path, map[string]any{"mode": "natural"}, http.StatusForbidden, "csrf_invalid")
	if csrfMissing.ZH == "" || csrfMissing.EN == "" || csrfMissing.ZH == csrfMissing.EN {
		t.Fatalf("csrf_invalid answer = %+v", csrfMissing)
	}
	wrongCSRF := admin.with("X-CSRF-Token", "wrong-token")
	wrongCSRF.refused(http.MethodPut, path, map[string]any{"mode": "natural"}, http.StatusForbidden, "csrf_invalid")

	// Invalid mode refused with invalid_book_sort_mode (bilingual).
	for _, badMode := range []string{"", "bogus", "MANUAL"} {
		bad := admin.refused(http.MethodPut, path, map[string]any{"mode": badMode}, http.StatusBadRequest, "invalid_book_sort_mode")
		if bad.ZH == "" || bad.EN == "" || bad.ZH == bad.EN {
			t.Fatalf("invalid_book_sort_mode(%q) answer = %+v", badMode, bad)
		}
	}

	// Malformed JSON body refused with invalid_body.
	admin.refused(http.MethodPut, path, "{", http.StatusBadRequest, "invalid_body")

	// Missing series refused with series_not_found (bilingual).
	missing := admin.refused(http.MethodPut, "/api/series/999999/book-order/mode", map[string]any{"mode": "natural"}, http.StatusNotFound, "series_not_found")
	if missing.ZH == "" || missing.EN == "" || missing.ZH == missing.EN {
		t.Fatalf("series_not_found answer = %+v", missing)
	}

	// Invalid series ID refused with invalid_id.
	admin.refused(http.MethodPut, "/api/series/0/book-order/mode", map[string]any{"mode": "natural"}, http.StatusBadRequest, "invalid_id")
}

func seriesPathFor(seriesID int64, suffix string) string {
	return "/api/series/" + strconv.FormatInt(seriesID, 10) + suffix
}
