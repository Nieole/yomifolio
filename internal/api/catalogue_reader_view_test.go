package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"yomifolio/internal/database"
	"yomifolio/internal/reading"
)

// TestSeriesReaderQueriesRejectInvalidSubject: a reader the session cannot name is refused, never
// answered as the anonymous reader's global progress.
func TestSeriesReaderQueriesRejectInvalidSubject(t *testing.T) {
	c, store, _, _ := newTestController(t)
	lib, series, _ := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "01.cbz", 0)
	library := strconv.FormatInt(lib.ID, 10)
	for name, path := range map[string]string{
		"search":   "/api/series/search?libraryId=" + library,
		"recent":   "/api/series/recent-read?libraryId=" + library,
		"continue": "/api/series/" + strconv.FormatInt(series.ID, 10) + "/continue",
	} {
		t.Run(name, func(t *testing.T) {
			rec := serveReaderViews(c, withUserContext(httptest.NewRequest(http.MethodGet, path, nil), database.User{ID: -1}))
			var body struct {
				Code string `json:"code"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || rec.Code < http.StatusBadRequest || body.Code == "" {
				t.Fatalf("invalid subject=%d %s", rec.Code, rec.Body.String())
			}
		})
	}
}

func TestSeriesSearchPagesOnlyTheCurrentReadersUnknownPageCompletions(t *testing.T) {
	c, store, _, _ := newTestController(t)
	lib, _, first := seedBookFixture(t, store, t.TempDir(), "Lib", "Unselected", "01.cbz", 0)
	owner := mkTestUser(t, store, "owner", "regular")
	other := mkTestUser(t, store, "other", "regular")
	ctx := context.Background()
	ids := make([]int64, 3)
	for i, name := range []string{"reader A", "reader B", "reader C"} {
		series, err := store.CreateSeries(ctx, database.CreateSeriesParams{Name: name, Path: first.Path + name, LibraryID: lib.ID})
		if err != nil {
			t.Fatal(err)
		}
		book, err := store.CreateBook(ctx, database.CreateBookParams{Name: "book", Path: first.Path + name + "/book", LibraryID: lib.ID, SeriesID: series.ID, FileModifiedAt: time.Now()})
		if err != nil {
			t.Fatal(err)
		}
		uid := owner.ID
		if i == 2 {
			uid = other.ID
		}
		if _, err := reading.New(store, nil).MarkBooks(ctx, reading.MarkBooksInput{UserID: uid, BookIDs: []int64{book.ID}, IsRead: true}); err != nil {
			t.Fatal(err)
		}
		if err := store.RefreshSeriesDerivedData(ctx, series.ID); err != nil {
			t.Fatal(err)
		}
		ids[i] = series.ID
	}
	for _, test := range []struct {
		user      database.User
		page      string
		wantID    int64
		wantTotal int
	}{
		{owner, "1", ids[0], 2}, {owner, "2", ids[1], 2}, {other, "1", ids[2], 1},
	} {
		target := "/api/series/search?libraryId=" + strconv.FormatInt(lib.ID, 10) + "&q=reader&readState=completed&limit=1&sortBy=name_asc&page=" + test.page + "&cursor=invalid"
		rec := serveReaderViews(c, withUserContext(httptest.NewRequest(http.MethodGet, target, nil), test.user))
		var result struct {
			Items []SeriesListItem `json:"items"`
			Total int              `json:"total"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if rec.Code != 200 || result.Total != test.wantTotal || len(result.Items) != 1 || result.Items[0].ID != test.wantID || result.Items[0].ReadPages != 0 || result.Items[0].LastReadPage != nil {
			t.Fatalf("reader=%d page=%s status=%d result=%+v", test.user.ID, test.page, rec.Code, result)
		}
	}
}
