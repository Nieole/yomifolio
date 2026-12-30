package api

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sort"
	"strconv"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

// seriesContextBody is the part of GET /api/series/{seriesId}/context these tests read.
type seriesContextBody struct {
	Books []struct {
		ID   int64  `json:"id"`
		Name string `json:"name"`
	} `json:"books"`
	Volumes []struct {
		Name    string  `json:"name"`
		BookIDs []int64 `json:"book_ids"`
	} `json:"volumes"`
}

// createVolumeBook adds a book to series inside volume, the way the scanner files it.
func createVolumeBook(t *testing.T, store database.Store, lib database.Library, series database.Series, volume, name string) database.Book {
	t.Helper()
	book, err := store.CreateBook(context.Background(), database.CreateBookParams{
		SeriesID: series.ID, LibraryID: lib.ID, Name: name, Volume: volume,
		Path: filepath.Join(series.Path, volume, name), Size: 1024,
		FileModifiedAt: time.Now(), PageCount: 10,
	})
	if err != nil {
		t.Fatalf("CreateBook %s/%s: %v", volume, name, err)
	}
	return book
}

func readSeriesContext(t *testing.T, session *routeSession, seriesID int64) seriesContextBody {
	t.Helper()
	var body seriesContextBody
	session.call(http.MethodGet, "/api/series/"+strconv.FormatInt(seriesID, 10)+"/context", nil, http.StatusOK, &body)
	return body
}

func bookNames(body seriesContextBody) []string {
	names := make([]string, len(body.Books))
	for i, book := range body.Books {
		names[i] = book.Name
	}
	return names
}

func equalStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func equalIDs(a, b []int64) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// TestSeriesContextOrdersJapaneseVolumes: a series filed in 「第二巻 / 第十巻 / 第十二巻」 lists its
// books and volumes as 2, 10, 12, and each volume names its books in that same order, so the series
// page and the reader walk one order.
func TestSeriesContextOrdersJapaneseVolumes(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, _ := seedBookFixture(t, store, root, "Lib", "Series", "loose.cbz", 10)
	// Inserted out of order so that ordering by id cannot pass by chance.
	twelfth := createVolumeBook(t, store, lib, series, "第十二巻", "c.cbz")
	secondB := createVolumeBook(t, store, lib, series, "第二巻", "02.cbz")
	secondA := createVolumeBook(t, store, lib, series, "第二巻", "01.cbz")
	tenth := createVolumeBook(t, store, lib, series, "第十巻", "b.cbz")
	mkTestUser(t, store, "reader", database.RoleRegular)

	body := readSeriesContext(t, newRouteServer(t, c).signIn("reader"), series.ID)

	var volumeBooks []string
	for _, name := range bookNames(body) {
		if name != "loose.cbz" {
			volumeBooks = append(volumeBooks, name)
		}
	}
	if want := []string{"01.cbz", "02.cbz", "b.cbz", "c.cbz"}; !equalStrings(volumeBooks, want) {
		t.Fatalf("books in volumes %v want %v (all %v)", volumeBooks, want, bookNames(body))
	}
	want := []struct {
		name string
		ids  []int64
	}{
		{"第二巻", []int64{secondA.ID, secondB.ID}},
		{"第十巻", []int64{tenth.ID}},
		{"第十二巻", []int64{twelfth.ID}},
	}
	if len(body.Volumes) != len(want) {
		t.Fatalf("volumes %+v want %+v", body.Volumes, want)
	}
	for i, volume := range want {
		got := body.Volumes[i]
		if got.Name != volume.name || !equalIDs(got.BookIDs, volume.ids) {
			t.Fatalf("volume %d is %+v want %s %v", i, got, volume.name, volume.ids)
		}
	}
}

// TestSeriesContextMergesVolumeNamesThatDifferOnlyInSpaces: 「 第1卷」 and 「第1卷」 are one volume,
// named without the spaces, listing both books.
func TestSeriesContextMergesVolumeNamesThatDifferOnlyInSpaces(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, _ := seedBookFixture(t, store, root, "Lib", "Series", "loose.cbz", 10)
	spaced := createVolumeBook(t, store, lib, series, " 第1卷", "02.cbz")
	plain := createVolumeBook(t, store, lib, series, "第1卷", "01.cbz")
	mkTestUser(t, store, "reader", database.RoleRegular)

	body := readSeriesContext(t, newRouteServer(t, c).signIn("reader"), series.ID)

	if len(body.Volumes) != 1 {
		t.Fatalf("volumes %+v want one", body.Volumes)
	}
	if got := body.Volumes[0]; got.Name != "第1卷" || !equalIDs(got.BookIDs, []int64{plain.ID, spaced.ID}) {
		t.Fatalf("volume %+v want 第1卷 [%d %d]", got, plain.ID, spaced.ID)
	}
}

// TestSeriesContextBooksCarryOnlyTheBookView: a book in the context is the book view and nothing
// more, with null where the book has no title or the reader has no position.
func TestSeriesContextBooksCarryOnlyTheBookView(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, seeded := seedBookFixture(t, store, root, "Lib", "Series", "00.cbz", 10)
	untitled := createVolumeBook(t, store, lib, series, "", "01.cbz")
	titledModTime := time.Date(2026, 3, 15, 8, 30, 0, 0, time.UTC)
	titled, err := store.CreateBook(context.Background(), database.CreateBookParams{
		SeriesID: series.ID, LibraryID: lib.ID, Name: "02.cbz", Volume: "Vol 1", Path: filepath.Join(series.Path, "02.cbz"),
		Size: 2048, FileModifiedAt: titledModTime, PageCount: 20,
		Title: sql.NullString{String: "第二话", Valid: true}, CoverPath: sql.NullString{String: "ab/cover.webp", Valid: true},
	})
	if err != nil {
		t.Fatal(err)
	}
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, c).signIn("reader")
	session.call(http.MethodPost, "/api/books/"+strconv.FormatInt(titled.ID, 10)+"/progress", map[string]any{"page": 7}, http.StatusOK, nil)

	var body struct {
		Books []map[string]any `json:"books"`
	}
	session.call(http.MethodGet, "/api/series/"+strconv.FormatInt(series.ID, 10)+"/context", nil, http.StatusOK, &body)

	want := map[string]map[string]any{
		"00.cbz": {"id": float64(seeded.ID), "series_id": float64(series.ID), "name": "00.cbz", "title": "Book Title", "volume": "", "page_count": float64(10), "last_read_page": nil, "is_read": false, "has_cover": false, "file_modified_at": seeded.FileModifiedAt.Format(time.RFC3339Nano)},
		"01.cbz": {"id": float64(untitled.ID), "series_id": float64(series.ID), "name": "01.cbz", "title": nil, "volume": "", "page_count": float64(10), "last_read_page": nil, "is_read": false, "has_cover": false, "file_modified_at": untitled.FileModifiedAt.Format(time.RFC3339Nano)},
		"02.cbz": {"id": float64(titled.ID), "series_id": float64(series.ID), "name": "02.cbz", "title": "第二话", "volume": "Vol 1", "page_count": float64(20), "last_read_page": float64(7), "is_read": false, "has_cover": true, "file_modified_at": titledModTime.Format(time.RFC3339Nano)},
	}
	if len(body.Books) != len(want) {
		t.Fatalf("books %v", body.Books)
	}
	for _, book := range body.Books {
		name, _ := book["name"].(string)
		expected, ok := want[name]
		if !ok {
			t.Fatalf("unexpected book %v", book)
		}
		if len(book) != len(expected) {
			t.Errorf("book %s carries %d fields, want exactly %v: %v", name, len(book), keysOf(expected), book)
		}
		for key, value := range expected {
			got, present := book[key]
			if !present {
				t.Errorf("book %s lacks %s", name, key)
				continue
			}
			if got != value {
				t.Errorf("book %s %s = %v want %v", name, key, got, value)
			}
		}
	}
}

func keysOf(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// TestSeriesContextAnswersNullAndEmptyLists: a series nobody has described answers null for its
// unset fields and [] for the lists it has nothing in.
func TestSeriesContextAnswersNullAndEmptyLists(t *testing.T) {
	c, store, _, root := newTestController(t)
	_, series, _ := seedBookFixture(t, store, root, "Lib", "Series", "01.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)

	var body map[string]any
	newRouteServer(t, c).signIn("reader").call(http.MethodGet, "/api/series/"+strconv.FormatInt(series.ID, 10)+"/context", nil, http.StatusOK, &body)

	fields, _ := body["series"].(map[string]any)
	for _, key := range []string{"title", "summary", "publisher", "status", "rating", "language", "locked_fields"} {
		if value, present := fields[key]; !present || value != nil {
			t.Errorf("series.%s = %v (present %v) want null", key, value, present)
		}
	}
	for _, key := range []string{"tags", "authors", "links", "volumes", "relations", "failed_tasks"} {
		if list, ok := body[key].([]any); !ok || len(list) != 0 {
			t.Errorf("%s = %#v want []", key, body[key])
		}
	}
}

// TestSeriesContextRefusals: a series that is not there and an ID that is not one are refused with
// their codes, in the interface language.
func TestSeriesContextRefusals(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, c).signIn("reader")

	missing := session.refused(http.MethodGet, "/api/series/999999/context", nil, http.StatusNotFound, "series_not_found")
	if missing.ZH != "系列不存在。" || missing.EN != "Series not found." {
		t.Fatalf("missing series answered %q / %q", missing.ZH, missing.EN)
	}
	session.refused(http.MethodGet, "/api/series/0/context", nil, http.StatusBadRequest, "invalid_id")
}

// TestSeriesOrderRoutesGeneralizedCounterWithSubtitleDigits guards series context, adjacent-book
// navigation, and continue reading for generalized counters with digits in subtitles.
func TestSeriesOrderRoutesGeneralizedCounterWithSubtitleDigits(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, book160 := seedBookFixture(t, store, root, "Lib", "Series", "第160局 5决.cbz", 10)
	book5 := seedBookInSeries(t, store, series, lib.ID, "第5局 惨败.cbz", 10)
	book4 := seedBookInSeries(t, store, series, lib.ID, "第4局 愚弄.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, c).signIn("reader")

	ctxBody := readSeriesContext(t, session, series.ID)
	wantNames := []string{"第4局 愚弄.cbz", "第5局 惨败.cbz", "第160局 5决.cbz"}
	if !equalStrings(bookNames(ctxBody), wantNames) {
		t.Fatalf("context books = %v, want %v", bookNames(ctxBody), wantNames)
	}

	var adj BookView
	session.call(http.MethodGet, bookPath("book-next", book4.ID), nil, http.StatusOK, &adj)
	if adj.ID != book5.ID {
		t.Fatalf("book-next(第4局) = %q, want 第5局 惨败.cbz", adj.Name)
	}
	session.call(http.MethodGet, bookPath("book-next", book5.ID), nil, http.StatusOK, &adj)
	if adj.ID != book160.ID {
		t.Fatalf("book-next(第5局) = %q, want 第160局 5决.cbz", adj.Name)
	}
	session.call(http.MethodGet, bookPath("book-prev", book160.ID), nil, http.StatusOK, &adj)
	if adj.ID != book5.ID {
		t.Fatalf("book-prev(第160局) = %q, want 第5局 惨败.cbz", adj.Name)
	}

	continuePath := "/api/series/" + strconv.FormatInt(series.ID, 10) + "/continue"
	var cont struct {
		NextUnreadBookID int64 `json:"next_unread_book_id"`
	}
	session.call(http.MethodGet, continuePath, nil, http.StatusOK, &cont)
	if cont.NextUnreadBookID != book4.ID {
		t.Fatalf("initial continue next_unread_book_id = %d, want %d (第4局)", cont.NextUnreadBookID, book4.ID)
	}
	session.call(http.MethodPost, bookPath("books", book4.ID)+"/progress", map[string]any{"page": 10}, http.StatusOK, nil)
	session.call(http.MethodGet, continuePath, nil, http.StatusOK, &cont)
	if cont.NextUnreadBookID != book5.ID {
		t.Fatalf("continue after 第4局 next_unread_book_id = %d, want %d (第5局)", cont.NextUnreadBookID, book5.ID)
	}
}

// TestSeriesOrderRoutesCompositeVolumeAndChapter guards series context, adjacent-book navigation,
// and continue reading when titles carry both volume and chapter numbers.
func TestSeriesOrderRoutesCompositeVolumeAndChapter(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, v3c22 := seedBookFixture(t, store, root, "Lib", "Series", "第3巻 第22話.cbz", 10)
	v2c1 := seedBookInSeries(t, store, series, lib.ID, "第2卷 第1话.cbz", 10)
	v3c21 := seedBookInSeries(t, store, series, lib.ID, "第3巻 第21話.cbz", 10)
	v1c2 := seedBookInSeries(t, store, series, lib.ID, "第1卷 第2话.cbz", 10)
	v1c1 := seedBookInSeries(t, store, series, lib.ID, "第1卷 第1话.cbz", 10)
	mkTestUser(t, store, "reader", database.RoleRegular)
	session := newRouteServer(t, c).signIn("reader")

	ctxBody := readSeriesContext(t, session, series.ID)
	wantNames := []string{
		"第1卷 第1话.cbz",
		"第1卷 第2话.cbz",
		"第2卷 第1话.cbz",
		"第3巻 第21話.cbz",
		"第3巻 第22話.cbz",
	}
	if !equalStrings(bookNames(ctxBody), wantNames) {
		t.Fatalf("context books = %v, want %v", bookNames(ctxBody), wantNames)
	}

	var adj BookView
	session.call(http.MethodGet, bookPath("book-next", v1c2.ID), nil, http.StatusOK, &adj)
	if adj.ID != v2c1.ID {
		t.Fatalf("book-next(第1卷 第2话) = %q, want 第2卷 第1话.cbz", adj.Name)
	}
	session.call(http.MethodGet, bookPath("book-next", v3c21.ID), nil, http.StatusOK, &adj)
	if adj.ID != v3c22.ID {
		t.Fatalf("book-next(第3巻 第21話) = %q, want 第3巻 第22話.cbz", adj.Name)
	}
	session.call(http.MethodGet, bookPath("book-prev", v3c21.ID), nil, http.StatusOK, &adj)
	if adj.ID != v2c1.ID {
		t.Fatalf("book-prev(第3巻 第21話) = %q, want 第2卷 第1话.cbz", adj.Name)
	}

	continuePath := "/api/series/" + strconv.FormatInt(series.ID, 10) + "/continue"
	var cont struct {
		NextUnreadBookID int64 `json:"next_unread_book_id"`
	}
	session.call(http.MethodGet, continuePath, nil, http.StatusOK, &cont)
	if cont.NextUnreadBookID != v1c1.ID {
		t.Fatalf("initial continue next_unread_book_id = %d, want %d (第1卷 第1话)", cont.NextUnreadBookID, v1c1.ID)
	}
	session.call(http.MethodPost, bookPath("books", v1c1.ID)+"/progress", map[string]any{"page": 10}, http.StatusOK, nil)
	session.call(http.MethodGet, continuePath, nil, http.StatusOK, &cont)
	if cont.NextUnreadBookID != v1c2.ID {
		t.Fatalf("continue after 第1卷 第1话 next_unread_book_id = %d, want %d (第1卷 第2话)", cont.NextUnreadBookID, v1c2.ID)
	}
}

// serveReaderSeriesViews answers req through the reader family's typed /api/series routes without
// the session gate, as an anonymous reader. Tests of other families use it to read what the series
// context reports; the context's own tests sign in through the full route table.
func serveReaderSeriesViews(c *apiFixture, req *http.Request) *httptest.ResponseRecorder {
	r := chi.NewRouter()
	r.Route("/api/series", c.reader.mountSeriesViews)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}
