package api

import (
	"bytes"
	"context"
	"database/sql"
	"net/http"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"yomifolio/internal/database"
)

// bookPath is the path of a book route for id, as the reader requests it.
func bookPath(route string, id int64) string {
	return "/api/" + route + "/" + strconv.FormatInt(id, 10)
}

// assertBookView asserts body is the book view and nothing more: exactly want's fields, each equal.
func assertBookView(t *testing.T, body, want map[string]any) {
	t.Helper()
	if len(body) != len(want) {
		t.Errorf("book carries %d fields, want exactly %v: %v", len(body), keysOf(want), body)
	}
	for key, value := range want {
		got, present := body[key]
		if !present {
			t.Errorf("book lacks %s: %v", key, body)
			continue
		}
		if got != value {
			t.Errorf("book %s = %v want %v", key, got, value)
		}
	}
}

// TestBookInfoCarriesOnlyTheBookView: the reader's book info is the book view, with this reader's
// position, and none of the paths, sizes and hashes the catalogue row holds.
func TestBookInfoCarriesOnlyTheBookView(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, _ := seedBookFixture(t, store, root, "Lib", "Series", "00.cbz", 10)
	titledModTime := time.Date(2026, 3, 15, 8, 30, 0, 0, time.UTC)
	titled, err := store.CreateBook(context.Background(), database.CreateBookParams{
		SeriesID: series.ID, LibraryID: lib.ID, Name: "02.cbz", Volume: "Vol 1", Path: filepath.Join(series.Path, "02.cbz"),
		Size: 2048, FileModifiedAt: titledModTime, PageCount: 20,
		Title: sql.NullString{String: "第二话", Valid: true}, CoverPath: sql.NullString{String: "ab/cover.webp", Valid: true},
	})
	if err != nil {
		t.Fatal(err)
	}
	untitled := createVolumeBook(t, store, lib, series, "", "01.cbz")
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, c).signIn("reader")
	session.call(http.MethodPost, bookPath("books", titled.ID)+"/progress", map[string]any{"page": 7}, http.StatusOK, nil)

	var body map[string]any
	session.call(http.MethodGet, bookPath("book-info", titled.ID), nil, http.StatusOK, &body)
	assertBookView(t, body, map[string]any{
		"id": float64(titled.ID), "series_id": float64(series.ID), "name": "02.cbz", "title": "第二话", "volume": "Vol 1",
		"page_count": float64(20), "last_read_page": float64(7), "is_read": false, "has_cover": true,
		"file_modified_at": titledModTime.Format(time.RFC3339Nano),
	})

	session.call(http.MethodGet, bookPath("book-info", untitled.ID), nil, http.StatusOK, &body)
	assertBookView(t, body, map[string]any{
		"id": float64(untitled.ID), "series_id": float64(series.ID), "name": "01.cbz", "title": nil, "volume": "",
		"page_count": float64(10), "last_read_page": nil, "is_read": false, "has_cover": false,
		"file_modified_at": untitled.FileModifiedAt.Format(time.RFC3339Nano),
	})
}

// TestAdjacentBooksFollowTheSeriesOrder: next and previous walk the series' reading order, answer the
// book view, and say so when there is no book on that side.
func TestAdjacentBooksFollowTheSeriesOrder(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, first := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	second := seedBookInSeries(t, store, series, lib.ID, "02.cbz", 10)
	third := seedBookInSeries(t, store, series, lib.ID, "03.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, c).signIn("reader")

	for _, step := range []struct {
		route    string
		from, to database.Book
	}{
		{"book-next", first, second}, {"book-next", second, third},
		{"book-prev", third, second}, {"book-prev", second, first},
	} {
		var body map[string]any
		session.call(http.MethodGet, bookPath(step.route, step.from.ID), nil, http.StatusOK, &body)
		assertBookView(t, body, map[string]any{
			"id": float64(step.to.ID), "series_id": float64(series.ID), "name": step.to.Name, "title": step.to.Title.String, "volume": "",
			"page_count": float64(10), "last_read_page": nil, "is_read": false, "has_cover": false,
			"file_modified_at": step.to.FileModifiedAt.Format(time.RFC3339Nano),
		})
	}

	last := session.refused(http.MethodGet, bookPath("book-next", third.ID), nil, http.StatusNotFound, "no_next_book")
	if last.ZH != "这已经是系列里的最后一本了。" || last.EN != "This is the last book in the series." {
		t.Errorf("no next book answered %q / %q", last.ZH, last.EN)
	}
	firstOne := session.refused(http.MethodGet, bookPath("book-prev", first.ID), nil, http.StatusNotFound, "no_previous_book")
	if firstOne.ZH != "这已经是系列里的第一本了。" || firstOne.EN != "This is the first book in the series." {
		t.Errorf("no previous book answered %q / %q", firstOne.ZH, firstOne.EN)
	}
}

// TestAdjacentBooksReadChineseChapterNumbers: 「第十话」 is followed by 「第十一话」, not by whatever
// sorts after it as text.
func TestAdjacentBooksReadChineseChapterNumbers(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, _ := seedBookFixture(t, store, root, "Lib", "Series", "第一话.cbz", 10)
	seedBookInSeries(t, store, series, lib.ID, "第二话.cbz", 10)
	tenth := seedBookInSeries(t, store, series, lib.ID, "第十话.cbz", 10)
	eleventh := seedBookInSeries(t, store, series, lib.ID, "第十一话.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)

	var next BookView
	newRouteServer(t, c).signIn("reader").call(http.MethodGet, bookPath("book-next", tenth.ID), nil, http.StatusOK, &next)
	if next.ID != eleventh.ID {
		t.Fatalf("after 第十话 came %q", next.Name)
	}
}

// TestBookRoutesRefuseMissingBooks: a book that is not there and an ID that is not one are refused
// with their codes, in the interface language.
func TestBookRoutesRefuseMissingBooks(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, c).signIn("reader")

	for _, route := range []string{"book-info", "book-next", "book-prev"} {
		missing := session.refused(http.MethodGet, bookPath(route, 999999), nil, http.StatusNotFound, "book_not_found")
		if missing.ZH != "书不存在。" || missing.EN != "Book not found." {
			t.Errorf("%s: missing book answered %q / %q", route, missing.ZH, missing.EN)
		}
		session.refused(http.MethodGet, "/api/"+route+"/0", nil, http.StatusBadRequest, "invalid_id")
	}
}

// TestPageListNamesPageNumbersOnly: the page list is the book's page numbers in reading order and
// nothing else; the reader builds each page's image address itself.
func TestPageListNamesPageNumbersOnly(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, _, book := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 0)
	seedBookArchivePages(t, c, book, png1x1, png1x1, png1x1)
	mkTestUser(t, store, "reader", database.RoleRegular)

	var pages []map[string]any
	newRouteServer(t, c).signIn("reader").call(http.MethodGet, bookPath("pages", book.ID), nil, http.StatusOK, &pages)
	if len(pages) != 3 {
		t.Fatalf("pages %v", pages)
	}
	for i, page := range pages {
		if len(page) != 1 || page["number"] != float64(i+1) {
			t.Errorf("page %d is %v, want only its number %d", i, page, i+1)
		}
	}
}

// TestPageListOfABookWithoutPagesIsEmpty: an archive with no pages in it lists none, as [], so the
// reader can say the book has no pages.
func TestPageListOfABookWithoutPagesIsEmpty(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, _, book := seedBookFixture(t, store, root, "Lib", "Series", "empty.cbz", 0)
	seedBookArchivePages(t, c, book)
	mkTestUser(t, store, "reader", database.RoleRegular)

	body := newRouteServer(t, c).signIn("reader").call(http.MethodGet, bookPath("pages", book.ID), nil, http.StatusOK, nil)
	if string(bytes.TrimSpace(body)) != "[]" {
		t.Fatalf("pages of an empty archive answered %s, want []", body)
	}
}

// TestPageListRefusesMissingBooks: a book the catalogue does not hold and an ID that is not one are
// refused with their codes, in the interface language.
func TestPageListRefusesMissingBooks(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, c).signIn("reader")

	missing := session.refused(http.MethodGet, bookPath("pages", 999999), nil, http.StatusNotFound, "book_not_found")
	if missing.ZH != "书不存在。" || missing.EN != "Book not found." {
		t.Errorf("missing book answered %q / %q", missing.ZH, missing.EN)
	}
	session.refused(http.MethodGet, "/api/pages/0", nil, http.StatusBadRequest, "invalid_id")
}
