package api

import (
	"net/http"

	"yomifolio/internal/reading"
	"yomifolio/internal/seriescontext"
)

// readerRefusals answers the reader family's use case refusals.
var readerRefusals = refusalTable{
	{err: seriescontext.ErrMissing, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: reading.ErrBookNotFound, status: http.StatusNotFound, code: "book_not_found", message: "book.not_found"},
	{err: reading.ErrNoNextBook, status: http.StatusNotFound, code: "no_next_book", message: "book.no_next"},
	{err: reading.ErrNoPreviousBook, status: http.StatusNotFound, code: "no_previous_book", message: "book.no_previous"},
}

// readerMessages are the texts of the reader family's own refusals.
var readerMessages = map[string]map[string]string{
	"zh-CN": {
		"book.no_next":     "这已经是系列里的最后一本了。",
		"book.no_previous": "这已经是系列里的第一本了。",
	},
	"en-US": {
		"book.no_next":     "This is the last book in the series.",
		"book.no_previous": "This is the first book in the series.",
	},
}
