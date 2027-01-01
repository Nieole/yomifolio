package api

import (
	"math"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"yomifolio/internal/database"
)

type FolderItem struct {
	Name      string `json:"name"`
	Directory bool   `json:"directory"`
	BookID    int64  `json:"book_id"`
	SeriesID  int64  `json:"series_id"`
}

type FolderPage struct {
	Page        int          `json:"page,omitempty"`
	FocusBookID int64        `json:"focus_book_id,omitempty"`
	Folder      string       `json:"folder,omitempty"`
	Items       []FolderItem `json:"items"`
	Total       int          `json:"total"`
}

func (c *ReaderHTTP) browseFolder(r *http.Request) (FolderPage, error) {
	var out FolderPage
	id, err := requiredQueryInt(r, "libraryId", 1, math.MaxInt64)
	if err != nil {
		return out, err
	}
	folder := r.URL.Query().Get("folder")
	if !database.ValidFolder(folder) {
		return out, errInvalidQuery
	}
	limit, err := parseQueryInt(r, "limit", 60, 1, maxSeriesPageLimit)
	if err != nil {
		return out, err
	}
	page, err := parseQueryInt(r, "page", 1, 1, maxPageNumber)
	if err != nil {
		return out, err
	}
	if r.URL.Query().Has("locateSeries") {
		seriesID, err := requiredQueryInt(r, "locateSeries", 1, math.MaxInt64)
		if err != nil || folder != "" || page != 1 {
			return out, errInvalidQuery
		}
		folder, out.FocusBookID, err = c.seriesFolder(r, id, seriesID)
		if err != nil {
			return out, err
		}
		out.Folder = folder
	}
	count := limit
	if out.FocusBookID != 0 {
		count = math.MaxInt
	}
	rows, total, err := c.store.BrowseFolder(r.Context(), id, folder, count, int(pageOffset(page, limit)))
	if err != nil {
		return out, err
	}
	if folder != "" && total == 0 {
		return out, errBookNotFound
	}
	if out.FocusBookID != 0 {
		i := slices.IndexFunc(rows, func(row database.FolderEntry) bool { return !row.Directory && row.BookID == out.FocusBookID })
		if i < 0 {
			return out, errBookNotFound
		}
		out.Page = i/limit + 1
		first := (out.Page - 1) * limit
		rows = rows[first:min(first+limit, total)]
	}
	out.Total = total
	out.Items = make([]FolderItem, len(rows))
	for i, row := range rows {
		out.Items[i] = FolderItem{Name: row.Name, Directory: row.Directory, BookID: row.BookID, SeriesID: row.SeriesID}
	}
	return out, nil
}

func (c *ReaderHTTP) seriesFolder(r *http.Request, libraryID, seriesID int64) (string, int64, error) {
	ctx := r.Context()
	series, err := seriesFound(c.store.GetSeries(ctx, seriesID))
	if err != nil {
		return "", 0, err
	}
	if series.LibraryID != libraryID {
		return "", 0, errSeriesNotFound
	}
	library, err := c.store.GetLibrary(ctx, libraryID)
	if err != nil {
		return "", 0, err
	}
	books, err := c.store.ListBooksBySeries(ctx, seriesID)
	if err != nil {
		return "", 0, err
	}
	if len(books) == 0 || books[0].LibraryID != libraryID || !filepath.IsAbs(library.Path) {
		return "", 0, errBookNotFound
	}
	path := books[0].Path
	rel, err := filepath.Rel(library.Path, path)
	rel = filepath.ToSlash(rel)
	if err != nil || filepath.Clean(path) != path || !database.ValidFolder(rel) {
		return "", 0, errBookNotFound
	}
	folder, _, nested := strings.Cut(rel, "/")
	if nested && filepath.Join(library.Path, folder) != series.Path {
		return "", 0, errBookNotFound
	}
	root, err := os.OpenRoot(library.Path)
	if err != nil {
		return "", 0, errBookNotFound
	}
	defer root.Close()
	if info, err := root.Stat(filepath.FromSlash(rel)); err != nil || !info.Mode().IsRegular() {
		return "", 0, errBookNotFound
	}
	if !nested {
		return "", books[0].ID, nil
	}
	return folder, 0, nil
}
