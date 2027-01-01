// What the series page and the duplicates panel do to book files: ComicInfo write-back, covers,
// listing duplicates and removing books. Through the full route table, signed in as an administrator.

package api

import (
	"bytes"
	"context"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

// bookFileRoutes serves the route table with an administrator signed in, over a series whose book
// is a real one-page cbz.
func bookFileRoutes(t *testing.T) (*apiFixture, *routeSession, database.Series, database.Book) {
	t.Helper()
	c, store, _, rootDir := newTestController(t)
	mkTestUser(t, store, "curator", database.RoleAdmin)
	_, series, book := seedBookFixture(t, store, rootDir, "Lib", "Series Alpha", "Alpha 01.cbz", 1)
	if err := os.MkdirAll(filepath.Dir(book.Path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := writeTestCBZ(book.Path, map[string][]byte{"001.png": png1x1}); err != nil {
		t.Fatal(err)
	}
	return c, newRouteServer(t, c).signIn("curator"), series, book
}

func booksPath(id int64, rest string) string { return "/api/books/" + itoa(id) + rest }

func TestWritingABooksComicInfoWritesItIntoItsArchive(t *testing.T) {
	_, admin, _, book := bookFileRoutes(t)

	var written ComicInfoWritten
	admin.call(http.MethodPost, booksPath(book.ID, "/comicinfo"), nil, http.StatusOK, &written)
	if written.BookID != book.ID {
		t.Fatalf("written=%+v", written)
	}
	if data, err := os.ReadFile(book.Path); err != nil || !bytes.Contains(data, []byte("ComicInfo.xml")) {
		t.Fatalf("the archive holds no ComicInfo.xml after the write: %v", err)
	}
}

func TestWritingABooksComicInfoIsRefusedForAnArchiveItCannotWrite(t *testing.T) {
	c, admin, series, book := bookFileRoutes(t)

	rar, err := c.store.CreateBook(context.Background(), database.CreateBookParams{SeriesID: series.ID, LibraryID: book.LibraryID, Name: "Alpha 02.cbr", Path: filepath.Join(series.Path, "Alpha 02.cbr"), PageCount: 1})
	if err != nil {
		t.Fatal(err)
	}
	unsupported := admin.refused(http.MethodPost, booksPath(rar.ID, "/comicinfo"), nil, http.StatusUnsupportedMediaType, "comicinfo_unsupported")
	if unsupported.ZH == unsupported.EN {
		t.Fatalf("unsupported=%+v", unsupported)
	}

	if err := writeTestCBZ(book.Path, map[string][]byte{"001.png": png1x1, "ComicInfo.xml": []byte("<ComicInfo><Title>broken")}); err != nil {
		t.Fatal(err)
	}
	admin.refused(http.MethodPost, booksPath(book.ID, "/comicinfo"), nil, http.StatusUnsupportedMediaType, "comicinfo_not_mergeable")
	admin.refused(http.MethodPost, "/api/books/999999/comicinfo", nil, http.StatusNotFound, "book_not_found")
}

func TestWritingASeriesComicInfoStartsAWriteOfEveryBook(t *testing.T) {
	_, admin, series, book := bookFileRoutes(t)

	var start ComicInfoWriteStart
	admin.call(http.MethodPost, seriesPath(series.ID, "/comicinfo"), ComicInfoWriteRequest{Targets: []ComicInfoTarget{{ID: book.ID, Name: book.Name}}}, http.StatusAccepted, &start)
	if start.RunID <= 0 || start.Total != 1 || start.TaskKey == "" {
		t.Fatalf("start=%+v", start)
	}
	admin.refused(http.MethodPost, "/api/series/999999/comicinfo", ComicInfoWriteRequest{}, http.StatusNotFound, "series_not_found")
}

func TestSettingACoverFromAPageAnswersTheNewCover(t *testing.T) {
	_, admin, _, book := bookFileRoutes(t)

	var cover BookCover
	admin.call(http.MethodPost, booksPath(book.ID, "/cover"), map[string]int{"page": 1}, http.StatusOK, &cover)
	if cover.CoverPath == "" {
		t.Fatalf("cover=%+v", cover)
	}
	admin.refused(http.MethodPost, booksPath(book.ID, "/cover"), map[string]int{"page": 0}, http.StatusBadRequest, "invalid_body")
	admin.refused(http.MethodPost, "/api/books/999999/cover", map[string]int{"page": 1}, http.StatusNotFound, "book_not_found")
}

// upload posts a multipart form with file (named name) to the book's cover upload, once per
// interface language, and answers the zh-CN status and body.
func upload(t *testing.T, admin *routeSession, bookID int64, field string, data []byte) (int, []byte) {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	if field != "" {
		part, err := form.CreateFormFile(field, "cover.png")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequest(http.MethodPost, admin.base+booksPath(bookID, "/cover/upload"), &body)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.Header.Set("X-CSRF-Token", admin.csrf)
	resp, err := admin.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	answer, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, answer
}

func TestUploadingACoverAnswersTheNewCoverOrSaysWhatIsWrongWithTheFile(t *testing.T) {
	_, admin, _, book := bookFileRoutes(t)

	status, body := upload(t, admin, book.ID, "file", png1x1)
	if status != http.StatusOK || !strings.Contains(string(body), `"cover_path":"`) {
		t.Fatalf("upload=%d %s", status, body)
	}
	for _, tc := range []struct {
		name   string
		field  string
		data   []byte
		status int
		code   string
	}{
		{"not an image", "file", []byte("plain text, not a picture"), http.StatusUnsupportedMediaType, "cover_not_image"},
		{"no file", "", nil, http.StatusBadRequest, "cover_file_missing"},
		{"too large", "file", bytes.Repeat([]byte{0}, maxCoverUploadBytes+1), http.StatusRequestEntityTooLarge, "cover_too_large"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			status, body := upload(t, admin, book.ID, tc.field, tc.data)
			if status != tc.status || !strings.Contains(string(body), `"code":"`+tc.code+`"`) || !strings.Contains(string(body), `"error":"`) {
				t.Fatalf("upload=%d %s, want %d %s", status, body, tc.status, tc.code)
			}
		})
	}
	admin.refused(http.MethodPost, booksPath(book.ID, "/cover/upload"), "not a form", http.StatusBadRequest, "cover_upload_invalid")
}

// duplicatePair adds a second copy of book to its series and gives both the same file hash.
func duplicatePair(t *testing.T, c *apiFixture, series database.Series, book database.Book) database.Book {
	t.Helper()
	copyPath := filepath.Join(series.Path, "Alpha 01 copy.cbz")
	if err := writeTestCBZ(copyPath, map[string][]byte{"001.png": png1x1}); err != nil {
		t.Fatal(err)
	}
	twin, err := c.store.CreateBook(context.Background(), database.CreateBookParams{SeriesID: series.ID, LibraryID: book.LibraryID, Name: "Alpha 01 copy.cbz", Path: copyPath, Size: 1024, PageCount: 1})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.store.(*database.SqlStore).DB().ExecContext(context.Background(), `UPDATE books SET file_hash = 'same-bytes' WHERE id IN (?, ?)`, book.ID, twin.ID); err != nil {
		t.Fatal(err)
	}
	return twin
}

func TestDuplicatesListBooksWithTheSameBytesWithTheirHashPathAndSize(t *testing.T) {
	c, admin, series, book := bookFileRoutes(t)
	twin := duplicatePair(t, c, series, book)

	var duplicates DuplicateGroups
	admin.call(http.MethodGet, "/api/books/duplicates", nil, http.StatusOK, &duplicates)
	if len(duplicates.Groups) != 1 || duplicates.Groups[0].FileHash != "same-bytes" || len(duplicates.Groups[0].Books) != 2 {
		t.Fatalf("duplicates=%+v", duplicates)
	}
	first := duplicates.Groups[0].Books[0]
	if first.ID != book.ID || first.Path != book.Path || first.Size != book.Size || first.SeriesName != "Series Alpha" || duplicates.Groups[0].Books[1].ID != twin.ID {
		t.Fatalf("books=%+v", duplicates.Groups[0].Books)
	}

	if body := admin.call(http.MethodGet, "/api/books/duplicates?unused=1", nil, http.StatusOK, nil); strings.Contains(string(body), "null") {
		t.Fatalf("duplicates answer null somewhere: %s", body)
	}
}

// TestDuplicatesHideHostPathsFromNonAdministrators: authGate keeps readers off the list, and the
// view's path is a host path the one response exit blanks for anyone who is not an administrator,
// so a route mounted without the gate still never shows one.
func TestDuplicatesHideHostPathsFromNonAdministrators(t *testing.T) {
	c, _, series, book := bookFileRoutes(t)
	duplicatePair(t, c, series, book)
	mkTestUser(t, c.store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	if resp, body := reader.do(http.MethodGet, "/api/books/duplicates", "", nil); resp.StatusCode != http.StatusForbidden || strings.Contains(string(body), book.Path) {
		t.Fatalf("a reader's duplicates=%d %s", resp.StatusCode, body)
	}

	ungated := chi.NewRouter()
	ungated.Route("/api/books", c.families.removal.mountBookRemoval)
	rec := httptest.NewRecorder()
	ungated.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/books/duplicates", nil))
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), book.Path) || !strings.Contains(rec.Body.String(), `"file_hash":"same-bytes"`) {
		t.Fatalf("ungated duplicates=%d %s", rec.Code, rec.Body.String())
	}
}

func TestRemovingBooksDeletesTheirRecordsAndCountsWhatHappened(t *testing.T) {
	c, admin, series, book := bookFileRoutes(t)
	twin := duplicatePair(t, c, series, book)

	var removed BookRemoval
	admin.call(http.MethodPost, "/api/books/remove", map[string]any{"book_ids": []int64{twin.ID, 999999}}, http.StatusOK, &removed)
	if removed != (BookRemoval{Removed: 1, Trashed: 0, Failed: 1}) {
		t.Fatalf("removed=%+v", removed)
	}
	if _, err := c.store.GetBook(context.Background(), twin.ID); err == nil {
		t.Fatal("the removed book's record is still there")
	}
	if _, err := os.Stat(twin.Path); err != nil {
		t.Fatalf("removing without the trash touched the file: %v", err)
	}

	admin.call(http.MethodPost, "/api/books/remove", map[string]any{"book_ids": []int64{}}, http.StatusOK, &removed)
	if removed != (BookRemoval{}) {
		t.Fatalf("removing nothing=%+v", removed)
	}
	admin.refused(http.MethodPost, "/api/books/remove", "{", http.StatusBadRequest, "invalid_body")
}

func TestRemovingBooksWaitsForTheirLibrary(t *testing.T) {
	c, admin, _, book := bookFileRoutes(t)
	release, err := c.acquireLibraryExclusive(context.Background(), book.LibraryID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()

	busy := admin.refused(http.MethodPost, "/api/books/remove", map[string]any{"book_ids": []int64{book.ID}}, http.StatusServiceUnavailable, "library_unavailable")
	if busy.Header.Get("Retry-After") == "" {
		t.Fatalf("busy=%+v", busy)
	}
	if _, err := c.store.GetBook(context.Background(), book.ID); err != nil {
		t.Fatalf("a refused removal deleted the book: %v", err)
	}
}

func TestSeriesWriteRefusesUnconfirmedBook(t *testing.T) {
	c, admin, series, book := bookFileRoutes(t)
	_, err := c.store.CreateBook(t.Context(), database.CreateBookParams{SeriesID: series.ID, LibraryID: book.LibraryID, Name: "new.cbz", Path: filepath.Join(series.Path, "new.cbz"), PageCount: 1})
	if err != nil {
		t.Fatal(err)
	}
	admin.refused(http.MethodPost, seriesPath(series.ID, "/comicinfo"), map[string]any{"targets": []map[string]any{{"id": book.ID, "name": book.Name}}}, http.StatusConflict, "comicinfo_targets_changed")
	if data, err := os.ReadFile(book.Path); err != nil || bytes.Contains(data, []byte("ComicInfo.xml")) {
		t.Fatalf("unexpected write: %v", err)
	}
}

func TestRemovalDoesNotOverwriteAnExistingTrashFile(t *testing.T) {
	c, admin, _, book := bookFileRoutes(t)
	trash := filepath.Join(filepath.Dir(c.currentConfig().Database.Path), "trash")
	if err := os.MkdirAll(trash, 0755); err != nil {
		t.Fatal(err)
	}
	previous := filepath.Join(trash, itoa(book.ID)+"-"+book.Name)
	if err := os.WriteFile(previous, []byte("previous"), 0600); err != nil {
		t.Fatal(err)
	}
	var outcome BookRemoval
	admin.call(http.MethodPost, "/api/books/remove", BookRemovalRequest{BookIDs: []int64{book.ID}, MoveToTrash: true}, http.StatusOK, &outcome)
	if data, err := os.ReadFile(previous); err != nil || string(data) != "previous" {
		t.Fatalf("unselected trash file changed: %v", err)
	}
	if outcome != (BookRemoval{Failed: 1}) {
		t.Fatalf("removal=%+v", outcome)
	}
	if _, err := c.store.GetBook(t.Context(), book.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(book.Path); err != nil {
		t.Fatal(err)
	}
}
