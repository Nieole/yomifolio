package api

import (
	"errors"
	"fmt"
	"net/http"

	"yomifolio/internal/reading"
	"yomifolio/internal/seriescontext"
)

// errBookNotFound is what a reader use case on one book answers when the book does not exist.
var errBookNotFound = errors.New("book not found")

// readerRefusals answers the reader family's use case refusals. A mark that fails part way names the
// books it did commit, so the page shows those as marked and retries the rest.
var readerRefusals = refusalTable{
	{err: seriescontext.ErrMissing, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: errBookNotFound, status: http.StatusNotFound, code: "book_not_found", message: "book.not_found"},
	{err: reading.ErrBookmarkNotFound, status: http.StatusNotFound, code: "bookmark_not_found", message: "reading.bookmark_not_found"},
	{err: reading.ErrMarkLimit, status: http.StatusBadRequest, code: "read_marks_over_limit", message: "reading.marks_over_limit"},
	{status: http.StatusInternalServerError, code: "read_marks_incomplete", message: "reading.marks_incomplete", detail: detailOf(func(e *readMarksIncompleteError) ReadMarksIncomplete {
		return ReadMarksIncomplete{CommittedBookIDs: e.committed}
	})},
}

// readerMessages are the texts of the reader family's own refusals.
var readerMessages = map[string]map[string]string{
	"zh-CN": {
		"reading.marks_over_limit":   fmt.Sprintf("一次最多标记 %d 本书或 %d 个系列。", reading.MaxMarkBooks, reading.MaxMarkSeries),
		"reading.marks_incomplete":   "标记阅读状态没有全部完成：列出的书已经标好，其余的请重试。",
		"reading.bookmark_not_found": "书签不存在。",
	},
	"en-US": {
		"reading.marks_over_limit":   fmt.Sprintf("Mark at most %d books or %d series at a time.", reading.MaxMarkBooks, reading.MaxMarkSeries),
		"reading.marks_incomplete":   "Marking the read state did not finish: the listed books are marked; try again for the rest.",
		"reading.bookmark_not_found": "Bookmark not found.",
	},
}
