package api

import (
	"net/http"

	"yomifolio/internal/catalogsearch"
	"yomifolio/internal/seriescontext"
	"yomifolio/internal/seriesreview"
)

// readerRefusals answers the reader family's use case refusals.
var readerRefusals = refusalTable{
	{err: seriescontext.ErrMissing, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: errSeriesNotFound, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: errIdentificationFilterDenied, status: http.StatusForbidden, code: "admin_required", message: "auth.admin_required"},
	{err: seriesreview.ErrRating, status: http.StatusBadRequest, code: "invalid_rating", message: "review.rating_range"},
	{err: catalogsearch.ErrCursor, status: http.StatusBadRequest, code: "invalid_search_cursor", message: "search.cursor_invalid"},
	{err: catalogsearch.ErrTarget, status: http.StatusBadRequest, code: "invalid_query", message: "request.invalid_query"},
	{err: catalogsearch.ErrLimit, status: http.StatusBadRequest, code: "invalid_query", message: "request.invalid_query"},
}

// readerMessages are the texts of the reader family's own refusals.
var readerMessages = map[string]map[string]string{
	"zh-CN": {
		"review.rating_range":   "评分需在 0 到 5 之间。",
		"search.cursor_invalid": "搜索游标已失效，请重新搜索。",
	},
	"en-US": {
		"review.rating_range":   "Rating must be between 0 and 5.",
		"search.cursor_invalid": "Search cursor is invalid; search again.",
	},
}
