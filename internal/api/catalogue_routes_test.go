// The reader family's catalogue reads through the real route table: shelves, the global search,
// a series' own fields, tags, authors, links, custom fields, the reader's review and where they
// stand in a series.

package api

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

// serveReaderViews answers req through the reader family's typed routes at their /api paths,
// without the session gate: the request reads as the user withUserContext put on it, or as the
// anonymous reader. Tests of one reader's projection use it; each route's own tests sign in through
// the full route table.
func serveReaderViews(c *apiFixture, req *http.Request) *httptest.ResponseRecorder {
	r := chi.NewRouter()
	r.Route("/api", func(r chi.Router) {
		c.reader.mountSearch(r)
		r.Route("/series", c.reader.mountSeriesViews)
		r.Route("/tags", c.reader.mountTagViews)
		r.Route("/authors", c.reader.mountAuthorViews)
	})
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}

// assertKeys fails unless object carries exactly the keys want.
func assertKeys(t *testing.T, what string, object map[string]any, want ...string) {
	t.Helper()
	if len(object) != len(want) {
		t.Errorf("%s carries %d fields, want exactly %v: %v", what, len(object), want, object)
	}
	for _, key := range want {
		if _, ok := object[key]; !ok {
			t.Errorf("%s lacks %s: %v", what, key, object)
		}
	}
}

// TestShelfPageAnswersSeriesListItems: a shelf page lists each series as the list item view, with
// null where the series has no metadata or cover and the reader has no position, and the reader's
// own progress where they have one.
func TestShelfPageAnswersSeriesListItems(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, book := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	if err := store.RefreshSeriesDerivedData(context.Background(), series.ID); err != nil {
		t.Fatal(err)
	}
	mkTestUser(t, store, "reader", database.RoleRegular)
	mkTestUser(t, store, "other", database.RoleRegular)
	server := newRouteServer(t, c)
	mkTestUser(t, store, "owner", database.RoleAdmin)
	server.signIn("owner").call(http.MethodPut, "/api/series/info/"+strconv.FormatInt(series.ID, 10), map[string]any{
		"authors": []map[string]string{{"name": "Writer A", "role": "story"}},
	}, http.StatusOK, nil)
	reader := server.signIn("reader")
	reader.call(http.MethodPost, "/api/books/"+strconv.FormatInt(book.ID, 10)+"/progress", map[string]any{"page": 4}, http.StatusOK, nil)

	path := "/api/series/search?libraryId=" + strconv.FormatInt(lib.ID, 10) + "&limit=5"
	var page map[string]any
	reader.call(http.MethodGet, path, nil, http.StatusOK, &page)
	assertKeys(t, "page", page, "items", "total", "page", "limit", "next_cursor", "has_more")
	if page["total"] != float64(1) || page["page"] != float64(1) || page["limit"] != float64(5) || page["has_more"] != false {
		t.Fatalf("page %v", page)
	}
	items, _ := page["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("items %v", page["items"])
	}
	item, _ := items[0].(map[string]any)
	assertKeys(t, "item", item,
		"id", "library_id", "name", "title", "summary", "publisher", "status", "rating", "language", "locked_fields",
		"name_initial", "path", "created_at", "updated_at", "is_favorite", "volume_count", "book_count", "total_pages", "book_sort_mode",
		"cover_path", "read_pages", "last_read_at", "last_read_book_id", "last_read_page", "author_names")
	names, _ := item["author_names"].([]any)
	if len(names) != 1 || names[0] != "Writer A" {
		t.Fatalf("authors %v", names)
	}
	want := map[string]any{
		"id": float64(series.ID), "name": "Series", "title": nil, "summary": nil, "rating": nil, "cover_path": nil,
		"book_count": float64(1), "total_pages": float64(10), "read_pages": float64(4),
		"last_read_book_id": float64(book.ID), "last_read_page": float64(4),
	}
	for key, value := range want {
		if item[key] != value {
			t.Errorf("item %s = %v want %v", key, item[key], value)
		}
	}
	if item["last_read_at"] == nil {
		t.Errorf("item last_read_at is null after reading")
	}

	var unread map[string]any
	server.signIn("other").call(http.MethodGet, path, nil, http.StatusOK, &unread)
	other := unread["items"].([]any)[0].(map[string]any)
	for _, key := range []string{"last_read_at", "last_read_book_id", "last_read_page"} {
		if other[key] != nil {
			t.Errorf("another reader's %s = %v want null", key, other[key])
		}
	}
	if other["read_pages"] != float64(0) {
		t.Errorf("another reader's read_pages = %v want 0", other["read_pages"])
	}
}

// TestShelfPageRefusals: a shelf without a readable library, an identification status that is not
// one, and an identification filter asked for by a reader who is not an administrator are refused
// with their codes, in the interface language.
func TestShelfPageRefusals(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	mkTestUser(t, store, "owner", database.RoleAdmin)
	server := newRouteServer(t, c)
	reader := server.signIn("reader")
	library := strconv.FormatInt(lib.ID, 10)

	for _, path := range []string{"/api/series/search", "/api/series/search?libraryId=bad", "/api/series/search?libraryId=" + library + "&identification=unknown"} {
		reader.refused(http.MethodGet, path, nil, http.StatusBadRequest, "invalid_query")
	}
	denied := reader.refused(http.MethodGet, "/api/series/search?libraryId="+library+"&identification=identified", nil, http.StatusForbidden, "admin_required")
	if denied.ZH != "仅管理员可执行此操作。" || denied.EN != "Only an administrator can perform this action." {
		t.Fatalf("denied filter answered %q / %q", denied.ZH, denied.EN)
	}
	server.signIn("owner").call(http.MethodGet, "/api/series/search?libraryId="+library+"&identification=identified", nil, http.StatusOK, nil)
}

// TestSeriesInfoAnswersTheSeriesView: a series' own fields are the series view, null where it has
// no metadata; a series that is not there and an ID that is not one are refused.
func TestSeriesInfoAnswersTheSeriesView(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, series, _ := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	normalizedExec(t, store, `UPDATE series SET title = ?, locked_fields = ? WHERE id = ?`, "表题", "title,summary", series.ID)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")

	var info map[string]any
	reader.call(http.MethodGet, "/api/series/info/"+strconv.FormatInt(series.ID, 10), nil, http.StatusOK, &info)
	assertKeys(t, "series", info,
		"id", "library_id", "name", "title", "summary", "publisher", "status", "rating", "language", "locked_fields",
		"name_initial", "path", "created_at", "updated_at", "is_favorite", "volume_count", "book_count", "total_pages", "book_sort_mode")
	if info["title"] != "表题" || info["locked_fields"] != "title,summary" || info["summary"] != nil || info["rating"] != nil {
		t.Fatalf("series %v", info)
	}

	missing := reader.refused(http.MethodGet, "/api/series/info/999999", nil, http.StatusNotFound, "series_not_found")
	if missing.ZH != "系列不存在。" || missing.EN != "Series not found." {
		t.Fatalf("missing series answered %q / %q", missing.ZH, missing.EN)
	}
	reader.refused(http.MethodGet, "/api/series/info/0", nil, http.StatusBadRequest, "invalid_id")
}

// TestSeriesFieldsAnswerTheirViews: a series' tags, authors, links and custom fields are their
// views, [] when the series has none; an ID that is not one is refused.
func TestSeriesFieldsAnswerTheirViews(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, described, _ := seedBookFixture(t, store, root, "Lib", "Described", "01.cbz", 10)
	_, bare, _ := seedBookFixture(t, store, root, "Lib2", "Bare", "01.cbz", 10)
	mkTestUser(t, store, "owner", database.RoleAdmin)
	mkTestUser(t, store, "reader", database.RoleRegular)
	server := newRouteServer(t, c)
	owner := server.signIn("owner")
	id := strconv.FormatInt(described.ID, 10)
	owner.call(http.MethodPut, "/api/series/info/"+id, map[string]any{
		"tags":    []string{"Mystery", "Action"},
		"authors": []map[string]string{{"name": "Writer A", "role": "story"}},
		"links":   []map[string]string{{"name": "Bangumi", "url": "https://bgm.tv/subject/1"}},
	}, http.StatusOK, nil)
	owner.call(http.MethodPut, "/api/series/"+id+"/custom-fields", map[string]any{"fields": []map[string]string{{"key": "isbn", "value": "978-7"}}}, http.StatusOK, nil)
	reader := server.signIn("reader")

	read := func(path string) []map[string]any {
		t.Helper()
		var list []map[string]any
		reader.call(http.MethodGet, path, nil, http.StatusOK, &list)
		return list
	}
	tags := read("/api/series/" + id + "/tags")
	if len(tags) != 2 || tags[0]["name"] != "Action" || tags[1]["name"] != "Mystery" {
		t.Fatalf("tags %v", tags)
	}
	assertKeys(t, "tag", tags[0], "id", "name")
	authors := read("/api/series/" + id + "/authors")
	if len(authors) != 1 || authors[0]["name"] != "Writer A" || authors[0]["role"] != "story" {
		t.Fatalf("authors %v", authors)
	}
	assertKeys(t, "author", authors[0], "id", "name", "role")
	links := read("/api/series/" + id + "/links")
	if len(links) != 1 || links[0]["name"] != "Bangumi" || links[0]["url"] != "https://bgm.tv/subject/1" {
		t.Fatalf("links %v", links)
	}
	assertKeys(t, "link", links[0], "id", "name", "url")
	fields := read("/api/series/" + id + "/custom-fields")
	if len(fields) != 1 || fields[0]["key"] != "isbn" || fields[0]["value"] != "978-7" {
		t.Fatalf("custom fields %v", fields)
	}
	assertKeys(t, "custom field", fields[0], "key", "value")

	for _, field := range []string{"tags", "authors", "links", "custom-fields"} {
		path := "/api/series/" + strconv.FormatInt(bare.ID, 10) + "/" + field
		resp, body := reader.do(http.MethodGet, path, "", nil)
		if resp.StatusCode != http.StatusOK || string(body) != "[]\n" {
			t.Errorf("GET %s: %d %q want []", path, resp.StatusCode, body)
		}
		reader.refused(http.MethodGet, "/api/series/0/"+field, nil, http.StatusBadRequest, "invalid_id")
	}
}

// TestSeriesReviewReadSaveAndDelete: a reader's review of a series reads as the review view, a save
// answers what was saved, a delete answers the review gone; a rating out of range, a body that is
// not JSON and an ID that is not one are refused.
func TestSeriesReviewReadSaveAndDelete(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, series, _ := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	path := "/api/series/" + strconv.FormatInt(series.ID, 10) + "/review"

	var empty map[string]any
	reader.call(http.MethodGet, path, nil, http.StatusOK, &empty)
	assertKeys(t, "review", empty, "exists", "rating", "review", "updated_at")
	if empty["exists"] != false || empty["rating"] != nil || empty["review"] != "" || empty["updated_at"] != nil {
		t.Fatalf("no review answered %v", empty)
	}

	var saved map[string]any
	reader.call(http.MethodPut, path, map[string]any{"rating": 4.5, "review": " thoughtful "}, http.StatusOK, &saved)
	if saved["exists"] != true || saved["rating"] != 4.5 || saved["review"] != "thoughtful" || saved["updated_at"] == nil {
		t.Fatalf("save answered %v", saved)
	}
	var read map[string]any
	reader.call(http.MethodGet, path, nil, http.StatusOK, &read)
	if read["exists"] != true || read["rating"] != 4.5 || read["review"] != "thoughtful" {
		t.Fatalf("saved review reads %v", read)
	}

	outOfRange := reader.refused(http.MethodPut, path, map[string]any{"rating": 6}, http.StatusBadRequest, "invalid_rating")
	if outOfRange.ZH != "评分需在 0 到 5 之间。" || outOfRange.EN == "" || outOfRange.EN == outOfRange.ZH {
		t.Fatalf("rating out of range answered %q / %q", outOfRange.ZH, outOfRange.EN)
	}
	reader.refused(http.MethodPut, path, "{", http.StatusBadRequest, "invalid_body")
	reader.refused(http.MethodGet, "/api/series/0/review", nil, http.StatusBadRequest, "invalid_id")
	reader.refused(http.MethodDelete, "/api/series/0/review", nil, http.StatusBadRequest, "invalid_id")

	var deleted map[string]any
	reader.call(http.MethodDelete, path, nil, http.StatusOK, &deleted)
	if deleted["exists"] != false || deleted["rating"] != nil || deleted["review"] != "" {
		t.Fatalf("delete answered %v", deleted)
	}
	reader.call(http.MethodGet, path, nil, http.StatusOK, &read)
	if read["exists"] != false {
		t.Fatalf("deleted review reads %v", read)
	}
}

// TestSeriesContinueAnswersWhereTheReaderStands: where a reader stands in a series names the book
// to continue with, the one read last and the read totals; a series that is not there and an ID
// that is not one are refused.
func TestSeriesContinueAnswersWhereTheReaderStands(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, series, book := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	path := "/api/series/" + strconv.FormatInt(series.ID, 10) + "/continue"

	var fresh map[string]any
	reader.call(http.MethodGet, path, nil, http.StatusOK, &fresh)
	assertKeys(t, "unread continue", fresh, "next_unread_book_id", "last_read_book_id", "last_read_page", "last_read_at", "total_books", "read_books", "total_pages", "read_pages")
	if fresh["next_unread_book_id"] != float64(book.ID) || fresh["total_books"] != float64(1) || fresh["read_pages"] != float64(0) {
		t.Fatalf("unread continue %v", fresh)
	}
	if fresh["last_read_book_id"] != nil || fresh["last_read_page"] != nil || fresh["last_read_at"] != nil {
		t.Fatalf("an unread series names a book read last: %v", fresh)
	}

	reader.call(http.MethodPost, "/api/books/"+strconv.FormatInt(book.ID, 10)+"/progress", map[string]any{"page": 4}, http.StatusOK, nil)
	var reading map[string]any
	reader.call(http.MethodGet, path, nil, http.StatusOK, &reading)
	assertKeys(t, "continue", reading, "next_unread_book_id", "last_read_book_id", "last_read_page", "last_read_at", "total_books", "read_books", "total_pages", "read_pages")
	if reading["last_read_book_id"] != float64(book.ID) || reading["last_read_page"] != float64(4) || reading["total_pages"] != float64(10) || reading["read_pages"] != float64(4) || reading["read_books"] != float64(0) {
		t.Fatalf("continue %v", reading)
	}

	reader.refused(http.MethodGet, "/api/series/999999/continue", nil, http.StatusNotFound, "series_not_found")
	reader.refused(http.MethodGet, "/api/series/0/continue", nil, http.StatusBadRequest, "invalid_id")
}

// TestRecentSeriesAnswersTheReadersLatestSeries: a library's recently read series are this
// reader's, latest first, each with the book read last and where the reader stopped; another reader
// sees none, and a request without a readable library is refused.
func TestRecentSeriesAnswersTheReadersLatestSeries(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, book := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	mkTestUser(t, store, "other", database.RoleRegular)
	server := newRouteServer(t, c)
	reader := server.signIn("reader")
	reader.call(http.MethodPost, "/api/books/"+strconv.FormatInt(book.ID, 10)+"/progress", map[string]any{"page": 4}, http.StatusOK, nil)
	path := "/api/series/recent-read?libraryId=" + strconv.FormatInt(lib.ID, 10)

	var recent map[string]any
	reader.call(http.MethodGet, path, nil, http.StatusOK, &recent)
	assertKeys(t, "recent", recent, "items")
	items, _ := recent["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("recent %v", recent)
	}
	item := items[0].(map[string]any)
	assertKeys(t, "recent series", item,
		"id", "library_id", "name", "title", "summary", "publisher", "status", "rating", "language", "locked_fields",
		"name_initial", "path", "created_at", "updated_at", "is_favorite", "volume_count", "book_count", "total_pages", "book_sort_mode",
		"cover_path", "recent_book_id", "last_read_at", "last_read_page")
	if item["id"] != float64(series.ID) || item["recent_book_id"] != float64(book.ID) || item["last_read_page"] != float64(4) || item["title"] != nil || item["cover_path"] != nil {
		t.Fatalf("recent series %v", item)
	}

	var none map[string]any
	server.signIn("other").call(http.MethodGet, path, nil, http.StatusOK, &none)
	if list, ok := none["items"].([]any); !ok || len(list) != 0 {
		t.Fatalf("another reader's recent %v want []", none)
	}
	reader.refused(http.MethodGet, "/api/series/recent-read", nil, http.StatusBadRequest, "invalid_query")
	reader.refused(http.MethodGet, "/api/series/recent-read?libraryId=bad", nil, http.StatusBadRequest, "invalid_query")
}

// TestGlobalSearchAnswersHitsAndRefusals: the global search answers its hits; a cursor it cannot
// continue from is refused as invalid_search_cursor in the interface language, and a target or
// limit it does not take as invalid_query.
func TestGlobalSearchAnswersHitsAndRefusals(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, _, book := seedBookFixture(t, store, root, "Lib", "Alpha", "Alpha Volume 01.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")

	var result map[string]any
	reader.call(http.MethodGet, "/api/search?q=Alpha&target=book", nil, http.StatusOK, &result)
	assertKeys(t, "search result", result, "hits", "total_hits", "max_score", "has_more", "next_cursor")
	hits, _ := result["hits"].([]any)
	if len(hits) == 0 || hits[0].(map[string]any)["id"] != "b_"+strconv.FormatInt(book.ID, 10) {
		t.Fatalf("search %v", result)
	}

	stale := reader.refused(http.MethodGet, "/api/search?q=Alpha&cursor=not-a-cursor", nil, http.StatusBadRequest, "invalid_search_cursor")
	if stale.ZH == "" || stale.EN != "Search cursor is invalid; search again." || stale.ZH == stale.EN {
		t.Fatalf("stale cursor answered %q / %q", stale.ZH, stale.EN)
	}
	for _, query := range []string{"q=Alpha&target=everything", "q=Alpha&limit=0", "q=Alpha&limit=101", "q=Alpha&limit=x"} {
		reader.refused(http.MethodGet, "/api/search?"+query, nil, http.StatusBadRequest, "invalid_query")
	}
}

// TestTagsAndAuthorsAnswerTheirViews: every tag with how many series carry it, every author with
// their role, and the tags and authors matching a search, as their views.
func TestTagsAndAuthorsAnswerTheirViews(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, first, _ := seedBookFixture(t, store, root, "Lib", "First", "01.cbz", 10)
	_, second, _ := seedBookFixture(t, store, root, "Lib2", "Second", "01.cbz", 10)
	mkTestUser(t, store, "owner", database.RoleAdmin)
	mkTestUser(t, store, "reader", database.RoleRegular)
	server := newRouteServer(t, c)
	owner := server.signIn("owner")
	owner.call(http.MethodPut, "/api/series/info/"+strconv.FormatInt(first.ID, 10), map[string]any{
		"tags": []string{"Mystery", "Action"}, "authors": []map[string]string{{"name": "Writer A", "role": "story"}},
	}, http.StatusOK, nil)
	owner.call(http.MethodPut, "/api/series/info/"+strconv.FormatInt(second.ID, 10), map[string]any{"tags": []string{"Mystery"}}, http.StatusOK, nil)
	reader := server.signIn("reader")
	read := func(path string) []map[string]any {
		t.Helper()
		var list []map[string]any
		reader.call(http.MethodGet, path, nil, http.StatusOK, &list)
		return list
	}

	all := read("/api/tags/all")
	if len(all) != 2 || all[0]["name"] != "Action" || all[0]["series_count"] != float64(1) || all[1]["name"] != "Mystery" || all[1]["series_count"] != float64(2) {
		t.Fatalf("all tags %v", all)
	}
	assertKeys(t, "tag", all[0], "id", "name", "series_count")
	found := read("/api/tags/search?q=mys&limit=5")
	if len(found) != 1 || found[0]["name"] != "Mystery" {
		t.Fatalf("searched tags %v", found)
	}
	assertKeys(t, "searched tag", found[0], "id", "name")
	for _, path := range []string{"/api/authors/all", "/api/authors/search?q=writer&limit=5"} {
		authors := read(path)
		if len(authors) != 1 || authors[0]["name"] != "Writer A" || authors[0]["role"] != "story" {
			t.Fatalf("%s answered %v", path, authors)
		}
		assertKeys(t, "author", authors[0], "id", "name", "role")
	}
	if none := read("/api/tags/search?q=nothing"); len(none) != 0 {
		t.Fatalf("a search matching nothing answered %v", none)
	}
}

type failedFacets struct{ database.Store }

func (failedFacets) GetAllTags(context.Context) ([]database.Tag, error) {
	return nil, errors.New("tags unavailable")
}
func (failedFacets) SearchTags(context.Context, string, int) ([]database.Tag, error) {
	return nil, errors.New("tags unavailable")
}
func (failedFacets) GetAllAuthors(context.Context) ([]database.Author, error) {
	return nil, errors.New("authors unavailable")
}
func (failedFacets) SearchAuthors(context.Context, string, int) ([]database.Author, error) {
	return nil, errors.New("authors unavailable")
}

// TestTagsAndAuthorsFailureIsNotEmptySuccess: a tag or author list that cannot be read is refused
// as internal, without the failure's text, rather than answered empty.
func TestTagsAndAuthorsFailureIsNotEmptySuccess(t *testing.T) {
	c, store, _, _ := newTestController(t)
	c.reader.store = failedFacets{store}
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	for _, path := range []string{"/api/tags/all", "/api/tags/search?q=a", "/api/authors/all", "/api/authors/search?q=a"} {
		answer := reader.refused(http.MethodGet, path, nil, http.StatusInternalServerError, "internal")
		if _, leaked := answer.Body["error"]; leaked {
			t.Fatalf("%s answered its failure's text: %v", path, answer.Body)
		}
	}
}

// TestSeriesByLibraryIsGone: a library's whole series list has no route of its own; shelves read
// pages of it from /api/series/search.
func TestSeriesByLibraryIsGone(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	if resp, body := reader.do(http.MethodGet, "/api/series/"+strconv.FormatInt(lib.ID, 10), "", nil); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("GET /api/series/{libraryId}: %d %s want 404", resp.StatusCode, body)
	}
}

func TestBookCatalogue(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, _, first := seedBookFixture(t, store, root, "North", "Prism", "01.cbz", 10)
	south, series, second := seedBookFixture(t, store, root, "South", "Prism", "01.cbz", 10)
	server := newRouteServer(t, c)
	reader, _ := readerAt(t, server, store, "reader")
	var page struct {
		Total int
		Items []struct {
			ID          int64
			SeriesID    int64  `json:"series_id"`
			LibraryID   int64  `json:"library_id"`
			LibraryName string `json:"library_name"`
			SeriesName  string `json:"series_name"`
			Name        string
		}
	}
	reader.call(http.MethodGet, "/api/books/search?libraryId=0&page=2&limit=1", nil, http.StatusOK, &page)
	if page.Total != 2 || len(page.Items) != 1 {
		t.Fatalf("want second of two books: %+v", page)
	}
	b := page.Items[0]
	if b.ID != second.ID || b.SeriesID != series.ID || b.LibraryID != south.ID || b.LibraryName != "South" || b.SeriesName != "Prism" || b.Name != first.Name {
		t.Fatalf("wrong copy: %+v", b)
	}
}

func TestBookCatalogueScope(t *testing.T) {
	c, store, _, root := newTestController(t)
	north, _, first := seedBookFixture(t, store, root, "North", "Prism", "01.cbz", 10)
	_, _, second := seedBookFixture(t, store, root, "South", "Prism", "01.cbz", 10)
	server := newRouteServer(t, c)
	reader, _ := readerAt(t, server, store, "alice")
	for _, tc := range []struct {
		query string
		total int
		id    int64
	}{
		{"libraryId=0&q=absent", 0, 0},
		{"libraryId=0&q=prism&dir=desc", 2, second.ID},
		{"libraryId=" + strconv.FormatInt(north.ID, 10) + "&q=01", 1, first.ID},
	} {
		var page BookCataloguePage
		reader.call(http.MethodGet, "/api/books/search?limit=1&"+tc.query, nil, http.StatusOK, &page)
		if page.Total != tc.total || (tc.total == 0 && len(page.Items) != 0) || (tc.total > 0 && (len(page.Items) != 1 || page.Items[0].ID != tc.id)) {
			t.Errorf("%s: %+v", tc.query, page)
		}
	}
	reader.refused(http.MethodGet, "/api/books/search?libraryId=0&dir=bad", nil, http.StatusBadRequest, "invalid_query")
}

func TestShelfExactAuthorAndTag(t *testing.T) {
	c, store, _, root := newTestController(t)
	north, first, _ := seedBookFixture(t, store, root, "North", "Prism", "01.cbz", 10)
	_, second, _ := seedBookFixture(t, store, root, "South", "Prism", "01.cbz", 10)
	_, other, _ := seedBookFixture(t, store, root, "Third", "Other", "01.cbz", 10)
	server := newRouteServer(t, c)
	mkTestUser(t, store, "owner", database.RoleAdmin)
	owner := server.signIn("owner")
	reader, _ := readerAt(t, server, store, "alice")
	for _, id := range []int64{first.ID, second.ID, other.ID} {
		author, tag := "Lin, A & B", "C++, #1"
		if id == other.ID {
			author, tag = "Lin", "C++"
		}
		owner.call(http.MethodPut, "/api/series/info/"+strconv.FormatInt(id, 10), map[string]any{
			"authors": []map[string]string{{"name": author, "role": "story"}},
			"tags":    []string{tag, "Action"},
		}, http.StatusOK, nil)
	}
	for query, want := range map[string]int{
		"libraryId=0&author=Lin%2C+A+%26+B": 2, "libraryId=0&tag=C%2B%2B%2C+%231": 2,
		"libraryId=" + strconv.FormatInt(north.ID, 10) + "&tag=C%2B%2B%2C+%231": 1,
		"libraryId=0&tags=Action,Mystery":                                       3,
	} {
		var page SeriesPage
		reader.call(http.MethodGet, "/api/series/search?"+query, nil, http.StatusOK, &page)
		if page.Total != want || len(page.Items) != want {
			t.Errorf("%s total %d items %d want %d", query, page.Total, len(page.Items), want)
		}
	}
}

func TestRecentShelvesOmitUnverifiedImports(t *testing.T) {
	c, store, _, root := newTestController(t)
	seedBookFixture(t, store, root, "Legacy", "Unverified", "old.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	for _, kind := range []string{"added", "updated"} {
		var page SeriesPage
		reader.call(http.MethodGet, "/api/series/search?libraryId=0&recent="+kind, nil, http.StatusOK, &page)
		if len(page.Items) != 0 || page.Total != 0 {
			t.Fatalf("unverified import in %s: %+v", kind, page)
		}
	}
}
