package api

import (
	"fmt"
	"net/http"

	"yomifolio/internal/catalogsearch"
	"yomifolio/internal/database"
	"yomifolio/internal/reading"
	"yomifolio/internal/seriescontext"
	"yomifolio/internal/seriesreview"
)

// errBookNotFound is what a reader use case on one book answers when the book does not exist.
var errBookNotFound = reading.ErrBookNotFound

// readerRefusals answers the reader family's use case refusals. A mark that fails part way names the
// books it did commit, so the page shows those as marked and retries the rest.
var readerRefusals = refusalTable{
	{err: reading.ErrFolderNotFound, status: http.StatusNotFound, code: "folder_not_found", message: "folder.not_found"},
	{err: database.ErrLibraryNotFound, status: http.StatusNotFound, code: "library_not_found", message: "library.not_found"},
	{err: seriescontext.ErrMissing, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: errSeriesNotFound, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: errIdentificationFilterDenied, status: http.StatusForbidden, code: "admin_required", message: "auth.admin_required"},
	{err: seriesreview.ErrRating, status: http.StatusBadRequest, code: "invalid_rating", message: "review.rating_range"},
	{err: catalogsearch.ErrCursor, status: http.StatusBadRequest, code: "invalid_search_cursor", message: "search.cursor_invalid"},
	{err: catalogsearch.ErrTarget, status: http.StatusBadRequest, code: "invalid_query", message: "request.invalid_query"},
	{err: catalogsearch.ErrLimit, status: http.StatusBadRequest, code: "invalid_query", message: "request.invalid_query"},
	{err: errBookNotFound, status: http.StatusNotFound, code: "book_not_found", message: "book.not_found"},
	{err: reading.ErrNoNextBook, status: http.StatusNotFound, code: "no_next_book", message: "book.no_next"},
	{err: reading.ErrNoPreviousBook, status: http.StatusNotFound, code: "no_previous_book", message: "book.no_previous"},
	{err: reading.ErrBookmarkNotFound, status: http.StatusNotFound, code: "bookmark_not_found", message: "reading.bookmark_not_found"},
	{err: reading.ErrMarkLimit, status: http.StatusBadRequest, code: "read_marks_over_limit", message: "reading.marks_over_limit"},
	{status: http.StatusInternalServerError, code: "read_marks_incomplete", message: "reading.marks_incomplete", detail: detailOf(func(e *readMarksIncompleteError) ReadMarksIncomplete {
		return ReadMarksIncomplete{CommittedBookIDs: e.committed}
	})},
}

// readerMessages are the texts of the reader family's own refusals.
var readerMessages = map[string]map[string]string{
	"zh-CN": {
		"book.no_next":               "这已经是系列里的最后一本了。",
		"book.no_previous":           "这已经是系列里的第一本了。",
		"review.rating_range":        "评分需在 0 到 5 之间。",
		"search.cursor_invalid":      "搜索游标已失效，请重新搜索。",
		"reading.marks_over_limit":   fmt.Sprintf("一次最多标记 %d 本书或 %d 个系列。", reading.MaxMarkBooks, reading.MaxMarkSeries),
		"reading.marks_incomplete":   "标记阅读状态没有全部完成：列出的书已经标好，其余的请重试。",
		"reading.bookmark_not_found": "书签不存在。",
	},
	"en-US": {
		"book.no_next":               "This is the last book in the series.",
		"book.no_previous":           "This is the first book in the series.",
		"review.rating_range":        "Rating must be between 0 and 5.",
		"search.cursor_invalid":      "Search cursor is invalid; search again.",
		"reading.marks_over_limit":   fmt.Sprintf("Mark at most %d books or %d series at a time.", reading.MaxMarkBooks, reading.MaxMarkSeries),
		"reading.marks_incomplete":   "Marking the read state did not finish: the listed books are marked; try again for the rest.",
		"reading.bookmark_not_found": "Bookmark not found.",
	},
}
