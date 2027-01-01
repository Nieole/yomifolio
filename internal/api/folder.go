package api

import (
	"math"
	"net/http"

	"yomifolio/internal/database"
)

type FolderItem struct {
	Name      string `json:"name"`
	Directory bool   `json:"directory"`
	BookID    int64  `json:"book_id"`
	SeriesID  int64  `json:"series_id"`
}

type FolderPage struct {
	Items []FolderItem `json:"items"`
	Total int          `json:"total"`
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
	rows, total, err := c.store.BrowseFolder(r.Context(), id, folder, int(limit), int(pageOffset(page, limit)))
	if err != nil {
		return out, err
	}
	if folder != "" && total == 0 {
		return out, errBookNotFound
	}
	out.Total = total
	out.Items = make([]FolderItem, len(rows))
	for i, row := range rows {
		out.Items[i] = FolderItem{Name: row.Name, Directory: row.Directory, BookID: row.BookID, SeriesID: row.SeriesID}
	}
	return out, nil
}
