package api

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strconv"
	"testing"
	"time"
	"yomifolio/internal/database"
	"yomifolio/internal/reading"
)

func TestNavigationProjectsTargetForCurrentReader(t *testing.T) {
	c, store, _, _ := newTestController(t)
	lib, series, first := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "01.cbz", 20)
	second, err := store.CreateBook(context.Background(), database.CreateBookParams{Name: "02.cbz", Path: first.Path + "2", LibraryID: lib.ID, SeriesID: series.ID, PageCount: 20, FileModifiedAt: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	user := mkTestUser(t, store, "reader", "regular")
	if _, err = reading.New(store, nil).MarkBooks(context.Background(), reading.MarkBooksInput{BookIDs: []int64{first.ID, second.ID}, IsRead: true}); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		route      string
		from, want int64
	}{{"book-next", first.ID, second.ID}, {"book-prev", second.ID, first.ID}} {
		t.Run(test.route, func(t *testing.T) {
			rec := c.serve(c.signedIn(t, user, httptest.NewRequest(http.MethodGet, "/api/"+test.route+"/"+strconv.FormatInt(test.from, 10), nil)))
			var got BookView
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			if rec.Code != 200 || got.ID != test.want || got.IsRead || got.LastReadPage != nil {
				t.Fatalf("navigation leaked global: %d %+v", rec.Code, got)
			}
		})
	}
}

func TestReadingProjectionHTTPAndProtocolMatrix(t *testing.T) {
	for _, pages := range []int64{0, 20} {
		t.Run(strconv.FormatInt(pages, 10), func(t *testing.T) { readingProjectionMatrix(t, pages) })
	}
}

func readingProjectionMatrix(t *testing.T, pageCount int64) {
	c, store, _, _ := newTestController(t)
	lib, series, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", pageCount)
	owner := mkTestUser(t, store, "owner", "regular")
	other := mkTestUser(t, store, "other", "regular")
	ctx := context.Background()
	service := reading.New(store, nil)
	at := time.Date(2026, 10, 20, 10, 0, 0, 0, time.UTC)
	if _, err := service.MarkBooks(ctx, reading.MarkBooksInput{BookIDs: []int64{book.ID}, IsRead: true, OccurredAt: &at}); err != nil {
		t.Fatal(err)
	}
	run := func(handler http.HandlerFunc, user database.User, param string, id int64, url string) []byte {
		t.Helper()
		rec := httptest.NewRecorder()
		handler(rec, withUserContext(requestWithRouteParam(http.MethodGet, url, nil, param, strconv.FormatInt(id, 10)), user))
		if rec.Code != 200 {
			t.Fatalf("GET %s: %d %s", url, rec.Code, rec.Body.String())
		}
		return rec.Body.Bytes()
	}
	// throughRoutes reads one of the reader family's typed routes as user, signed in through the full route table.
	throughRoutes := func(user database.User, path string) []byte {
		t.Helper()
		rec := c.serve(c.signedIn(t, user, httptest.NewRequest(http.MethodGet, path, nil)))
		if rec.Code != 200 {
			t.Fatalf("GET %s: %d %s", path, rec.Code, rec.Body.String())
		}
		return rec.Body.Bytes()
	}
	stages := []struct {
		name      string
		page      int64
		mark      bool
		clear     bool
		wantPage  int64
		completed bool
		recent    int
	}{
		{name: "no record"},
		{name: "forward", page: 12, wantPage: 12, recent: 1},
		{name: "backward", page: 3, wantPage: 3, recent: 1},
		{name: "same page new time", page: 3, wantPage: 3, recent: 1},
		{name: "completed", mark: true, wantPage: pageCount, completed: true, recent: 1},
		{name: "cleared", clear: true},
	}
	for i, stage := range stages {
		t.Run(stage.name, func(t *testing.T) {
			when := at.Add(time.Duration(i) * time.Hour)
			if stage.page > 0 {
				if _, err := service.RecordPosition(ctx, reading.Position{UserID: owner.ID, BookID: book.ID, Page: stage.page, OccurredAt: &when}); err != nil {
					t.Fatal(err)
				}
			}
			if stage.mark || stage.clear {
				if _, err := service.MarkBooks(ctx, reading.MarkBooksInput{UserID: owner.ID, BookIDs: []int64{book.ID}, IsRead: stage.mark, OccurredAt: &when}); err != nil {
					t.Fatal(err)
				}
			}
			// Global compatibility progress must not leak into the other authenticated subject.
			for _, user := range []database.User{owner, other} {
				wantPage, wantCompleted, wantRecent := stage.wantPage, stage.completed, stage.recent
				if user.ID == other.ID {
					wantPage = 0
					wantCompleted = false
					wantRecent = 0
				}
				activityBefore, activityErr := store.GetUserActivityHeatmap(ctx, user.ID, "-365 days")
				if activityErr != nil {
					t.Fatal(activityErr)
				}
				secondsBefore, timeErr := store.GetUserTotalReadingTime(ctx, user.ID)
				if timeErr != nil {
					t.Fatal(timeErr)
				}
				before, found, err := store.GetUserBookProgress(ctx, user.ID, book.ID)
				if err != nil {
					t.Fatal(err)
				}
				var detail BookView
				if err = json.Unmarshal(throughRoutes(user, "/api/book-info/"+strconv.FormatInt(book.ID, 10)), &detail); err != nil {
					t.Fatal(err)
				}
				var listed struct {
					Books []BookView `json:"books"`
				}
				if err = json.Unmarshal(throughRoutes(user, "/api/series/"+strconv.FormatInt(series.ID, 10)+"/context"), &listed); err != nil {
					t.Fatal(err)
				}
				books := listed.Books
				var summary SeriesContinue
				if err = json.Unmarshal(throughRoutes(user, "/api/series/"+strconv.FormatInt(series.ID, 10)+"/continue"), &summary); err != nil {
					t.Fatal(err)
				}
				if len(books) != 1 || !reflect.DeepEqual(books[0].LastReadPage, detail.LastReadPage) || books[0].IsRead != detail.IsRead || pageOf(detail.LastReadPage) != wantPage || detail.IsRead != (wantCompleted && pageCount == 0) || summary.ReadPages != wantPage || (summary.ReadBooks == 1) != wantCompleted {
					t.Fatalf("subject=%d detail=%+v list=%+v summary=%+v", user.ID, detail, books, summary)
				}
				if wantCompleted && summary.NextUnreadBookID != nil {
					t.Fatalf("all read must preserve fallback: %+v", summary)
				}
				var mihon []MihonBookResponse
				if err = json.Unmarshal(run(c.reader.mihonSeriesBooks, user, "seriesId", series.ID, "/"), &mihon); err != nil {
					t.Fatal(err)
				}
				if len(mihon) != 1 || mihon[0].LastReadPage != wantPage {
					t.Fatalf("mihon=%+v", mihon)
				}
				recentRead := (&typedRoute{status: http.StatusOK, serve: func(_ http.ResponseWriter, r *http.Request) (any, error) { return c.reader.getRecentReadAll(r) }}).ServeHTTP
				wantCards := wantRecent
				if wantCompleted {
					wantCards = 0
				}
				for _, endpoint := range []struct {
					handler http.HandlerFunc
					want    int
				}{{recentRead, wantCards}, {c.reader.mihonContinueReading, wantRecent}} {
					var items []json.RawMessage
					if err = json.Unmarshal(run(endpoint.handler, user, "", 0, "/?limit=10"), &items); err != nil {
						t.Fatal(err)
					}
					if len(items) != endpoint.want {
						t.Fatalf("recent subject=%d: %s", user.ID, items)
					}
				}
				var feed OPDSFeed
				if err = xml.Unmarshal(run(c.reader.opdsContinueReading, user, "", 0, "/?limit=10"), &feed); err != nil {
					t.Fatal(err)
				}
				if len(feed.Entries) != wantRecent {
					t.Fatalf("OPDS recent=%+v", feed.Entries)
				}
				feed = OPDSFeed{}
				if err = xml.Unmarshal(run(c.reader.opdsSeriesBooks, user, "seriesId", series.ID, "/"), &feed); err != nil {
					t.Fatal(err)
				}
				if len(feed.Entries) != 1 {
					t.Fatalf("OPDS books=%+v", feed.Entries)
				}
				var search SeriesPage
				if err = json.Unmarshal(throughRoutes(user, "/api/series/search?libraryId="+strconv.FormatInt(lib.ID, 10)), &search); err != nil {
					t.Fatal(err)
				}
				if len(search.Items) != 1 || search.Items[0].ReadPages != wantPage {
					t.Fatalf("search=%+v", search.Items)
				}
				activityAfter, activityErr := store.GetUserActivityHeatmap(ctx, user.ID, "-365 days")
				if activityErr != nil || !reflect.DeepEqual(activityBefore, activityAfter) {
					t.Fatalf("reads changed activity: before=%+v after=%+v err=%v", activityBefore, activityAfter, activityErr)
				}
				secondsAfter, timeErr := store.GetUserTotalReadingTime(ctx, user.ID)
				if timeErr != nil || secondsBefore != secondsAfter {
					t.Fatalf("reads changed duration: before=%d after=%d err=%v", secondsBefore, secondsAfter, timeErr)
				}
				after, afterFound, err := store.GetUserBookProgress(ctx, user.ID, book.ID)
				if err != nil || found != afterFound || before != after {
					t.Fatalf("reads changed position: before=%+v after=%+v err=%v", before, after, err)
				}
			}
		})
	}
}

// pageOf reads a book view's last read page, zero when the reader has none.
func pageOf(page *int64) int64 {
	if page == nil {
		return 0
	}
	return *page
}
