package api

import (
	"net/http"
	"net/url"
	"strconv"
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
	reader.call(http.MethodGet, path+"Other", nil, 404, nil)
	reader.call(http.MethodGet, "/api/books/folder?libraryId=999", nil, 404, nil)
}
