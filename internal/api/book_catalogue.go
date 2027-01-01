package api

import (
	"math"
	"net/http"
	"strings"

	"yomifolio/internal/database"
)

type BookCatalogueItem struct {
	ID          int64  `json:"id"`
	SeriesID    int64  `json:"series_id"`
	LibraryID   int64  `json:"library_id"`
	LibraryName string `json:"library_name"`
	SeriesName  string `json:"series_name"`
	Name        string `json:"name"`
	Title       string `json:"title"`
	Volume      string `json:"volume"`
}
type BookCataloguePage struct {
	Items []BookCatalogueItem `json:"items"`
	Total int                 `json:"total"`
}

func (c *ReaderHTTP) searchBooksPaged(r *http.Request) (BookCataloguePage, error) {
	var out BookCataloguePage
	libID, err := requiredQueryInt(r, "libraryId", 0, math.MaxInt64)
	if err != nil {
		return out, err
	}
	limit, err := parseQueryInt(r, "limit", 30, 1, maxSeriesPageLimit)
	if err != nil {
		return out, err
	}
	page, err := parseQueryInt(r, "page", 1, 1, maxPageNumber)
	if err != nil {
		return out, err
	}
	dir, err := parseQueryChoice(r, "dir", "asc", "desc")
	if err != nil {
		return out, err
	}
	filters := database.BookFilters{LibraryID: libID, Keyword: strings.TrimSpace(r.URL.Query().Get("q")), Descending: dir == "desc"}
	filters.Metric, err = parseQueryChoice(r, "metric", "started", "unread", "touched", "completed")
	if err != nil {
		return out, err
	}
	filters.UserID = c.currentUserID(r)
	if filters.Metric == "touched" || filters.Metric == "completed" {
		year, err := requiredQueryInt(r, "year", 1, 9999)
		if err != nil {
			return out, err
		}
		filters.Year = int(year)
		filters.Month, err = parseQueryInt(r, "month", 0, 0, 12)
		if err != nil {
			return out, err
		}
	} else if r.URL.Query().Has("year") || r.URL.Query().Has("month") {
		return out, errInvalidQuery
	}
	rows, total, err := c.store.SearchBooksPaged(r.Context(), filters, int(limit), int(pageOffset(page, limit)))
	if err != nil {
		return out, err
	}
	out.Total = total
	out.Items = make([]BookCatalogueItem, len(rows))
	for i, b := range rows {
		out.Items[i] = BookCatalogueItem{ID: b.ID, SeriesID: b.SeriesID, LibraryID: b.LibraryID, Name: b.Name, Title: b.Title, SeriesName: b.SeriesName, LibraryName: b.LibraryName, Volume: b.Volume}
	}
	return out, nil
}
