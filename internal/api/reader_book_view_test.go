package api

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"yomifolio/internal/database"
)

func TestBookReaderEndpointsRejectInvalidSubject(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, series, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "01.cbz", 20)
	for _, test := range []struct {
		name    string
		handler http.HandlerFunc
		param   string
		id      int64
	}{
		{"detail", c.reader.getBookInfo, "bookId", book.ID},
		{"next", c.reader.getNextBook, "bookId", book.ID},
		{"previous", c.reader.getPrevBook, "bookId", book.ID},
		{"series", c.reader.getBooksBySeries, "seriesId", series.ID},
	} {
		t.Run(test.name, func(t *testing.T) {
			req := withUserContext(requestWithRouteParam(http.MethodGet, "/", nil, test.param, strconv.FormatInt(test.id, 10)), database.User{ID: -1})
			rec := httptest.NewRecorder()
			test.handler(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("invalid subject became reader: %d %s", rec.Code, rec.Body.String())
			}
		})
	}
}
