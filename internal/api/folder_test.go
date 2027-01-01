package api

import (
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"yomifolio/internal/database"
)

func TestFolderBrowse(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, s, b := seedBookFixture(t, store, root, "North", "Prism", "A/01.cbz", 5)
	seedBookFixture(t, store, root, "South", "Other", "A/01.cbz", 5)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	path := "/api/books/folder?libraryId=" + strconv.FormatInt(lib.ID, 10) + "&folder="
	for folder, name := range map[string]string{"": "Prism", "Prism": "A", "Prism/A": "01.cbz"} {
		var page map[string]any
		reader.call(http.MethodGet, path+folder, nil, 200, &page)
		assertKeys(t, "folder", page, "items", "total")
		if page["total"] != float64(1) {
			t.Fatal(page)
		}
		item := page["items"].([]any)[0].(map[string]any)
		assertKeys(t, "entry", item, "name", "directory", "book_id", "series_id")
		if item["name"] != name || item["directory"] != (name != "01.cbz") || item["book_id"] != float64(b.ID) || item["series_id"] != float64(s.ID) {
			t.Fatal(item)
		}
	}
	for _, bad := range []string{"../South", "/etc", "Prism/../Other", "Prism//A", "C:/Windows", "..\\South"} {
		reader.call(http.MethodGet, path+url.QueryEscape(bad), nil, 400, nil)
	}
	var refusal map[string]any
	reader.call(http.MethodGet, path+"Other", nil, 404, &refusal)
	if refusal["code"] != "folder_not_found" {
		t.Fatal(refusal)
	}
	reader.call(http.MethodGet, "/api/books/folder?libraryId=999", nil, 404, nil)
}

func TestFolderLocate(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, s, b := seedBookFixture(t, store, root, "North", "Prism", "Vol/A/01.cbz", 5)
	_, other, _ := seedBookFixture(t, store, root, "South", "Prism", "Vol/A/01.cbz", 5)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	path := "/api/books/folder?libraryId=" + strconv.FormatInt(lib.ID, 10) + "&locateSeries="
	target := path + strconv.FormatInt(s.ID, 10)
	reader.call(http.MethodGet, "/api/books/folder?libraryId=99999&locateSeries="+strconv.FormatInt(s.ID, 10), nil, 404, nil)
	reader.call(http.MethodGet, path+strconv.FormatInt(other.ID, 10), nil, 404, nil)
	reader.call(http.MethodGet, target, nil, 404, nil)
	if err := os.MkdirAll(filepath.Dir(b.Path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(b.Path, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	var page map[string]any
	reader.call(http.MethodGet, target, nil, 200, &page)
	if page["folder"] != "Prism" || page["items"].([]any)[0].(map[string]any)["name"] != "Vol" {
		t.Fatal(page)
	}
	if err := os.Remove(b.Path); err != nil {
		t.Fatal(err)
	}
	next := filepath.Join(filepath.Dir(b.Path), "02.cbz")
	if _, err := store.CreateBook(t.Context(), database.CreateBookParams{SeriesID: s.ID, LibraryID: lib.ID, Path: next, Name: "02.cbz"}); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(next, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	var located FolderPage
	reader.call(http.MethodGet, target, nil, 200, &located)
	if located.Folder != "Prism" {
		t.Fatal(located)
	}

}

func TestFolderLocateRoot(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, s, b := seedBookFixture(t, store, root, "North", "Z", "../Z.cbz", 5)
	other, err := store.CreateSeries(t.Context(), database.CreateSeriesParams{LibraryID: lib.ID, Name: "A", Path: filepath.Join(lib.Path, "A")})
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.CreateBook(t.Context(), database.CreateBookParams{SeriesID: other.ID, LibraryID: lib.ID, Path: filepath.Join(lib.Path, "A", "02.cbz"), Name: "02.cbz"})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(b.Path, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")
	target := "/api/books/folder?limit=1&libraryId=" + strconv.FormatInt(lib.ID, 10) + "&locateSeries=" + strconv.FormatInt(s.ID, 10)
	var page map[string]any
	reader.call(http.MethodGet, target, nil, 200, &page)
	if page["page"] != float64(2) || page["focus_book_id"] != float64(b.ID) || page["items"].([]any)[0].(map[string]any)["name"] != "Z.cbz" {
		t.Fatal(page)
	}
}

func TestFolderLocateOffline(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, s, _ := seedBookFixture(t, store, root, "North", "Prism", "01.cbz", 5)
	if err := os.MkdirAll(lib.Path, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(lib.Path, lib.Path+".offline"); err != nil {
		t.Fatal(err)
	}
	reader, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	var refusal map[string]any
	data := reader.call("GET", fmt.Sprintf("/api/books/folder?libraryId=%d&locateSeries=%d", lib.ID, s.ID), nil, 503, &refusal)
	if refusal["code"] != "storage_offline" || strings.Contains(string(data), filepath.Base(root)) {
		t.Fatal(refusal)
	}
}
