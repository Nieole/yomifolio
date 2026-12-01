package api

import (
	"net/http"

	"yomifolio/internal/seriescontext"
)

// readerRefusals answers the reader family's use case refusals.
var readerRefusals = refusalTable{
	{err: seriescontext.ErrMissing, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
}
