package api

import (
	"net/http"

	"yomifolio/internal/bookcontent"
)

// contentRefusals answers the book content routes' own refusals; storage failures and a library
// closed to reads are shared refusals.
var contentRefusals = refusalTable{
	{err: bookcontent.ErrSourceMissing, status: http.StatusNotFound, code: "book_not_found", message: "book.not_found"},
}
