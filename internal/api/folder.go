package api

import (
	"math"
	"net/http"

	"yomifolio/internal/database"
	"yomifolio/internal/reading"
)

type FolderItem struct {
	Name      string `json:"name"`
	Directory bool   `json:"directory"`
	BookID    int64  `json:"book_id"`
	SeriesID  int64  `json:"series_id"`
}

type FolderPage struct {
	EmptyLibrary EmptyLibraryState `json:"empty_library,omitempty"`
	Page         int               `json:"page,omitempty"`
	FocusBookID  int64             `json:"focus_book_id,omitempty"`
	Folder       string            `json:"folder,omitempty"`
	Items        []FolderItem      `json:"items"`
	Total        int               `json:"total"`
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
	var seriesID int64
	if r.URL.Query().Has("locateSeries") {
		seriesID, err = requiredQueryInt(r, "locateSeries", 1, math.MaxInt64)
		if err != nil || folder != "" || page != 1 {
			return out, errInvalidQuery
		}
	}
	result, err := reading.BrowseFolder(r.Context(), c.store, id, folder, seriesID, page, limit)
	if err == reading.ErrFolderOffline {
		return out, &storageFailure{class: errStorageOffline, cause: err}
	}
	if err == reading.ErrSeriesNotFound {
		return out, errSeriesNotFound
	}
	if err != nil {
		return out, err
	}
	out.Page, out.FocusBookID, out.Folder = result.Page, result.FocusBookID, result.Folder
	rows, total := result.Items, result.Total
	out.Total = total
	if total == 0 {
		out.EmptyLibrary, err = c.emptyLibraryState(r.Context(), id)
		if err != nil {
			return out, err
		}
	}
	out.Items = make([]FolderItem, len(rows))
	for i, row := range rows {
		out.Items[i] = FolderItem{Name: row.Name, Directory: row.Directory, BookID: row.BookID, SeriesID: row.SeriesID}
	}
	return out, nil
}
