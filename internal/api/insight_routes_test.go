package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"reflect"
	"sort"
	"strconv"
	"testing"
	"time"

	"yomifolio/internal/database"
	"yomifolio/internal/reading"
	"yomifolio/internal/recommendation"
)

// fieldsOf lists the fields of a JSON object answer.
func fieldsOf(answer map[string]any) []string {
	fields := make([]string, 0, len(answer))
	for field := range answer {
		fields = append(fields, field)
	}
	sort.Strings(fields)
	return fields
}

// readPage reports page of book as the session reader.
func readPage(t *testing.T, session *routeSession, bookID, page int64) {
	t.Helper()
	session.call(http.MethodPost, progressPath(bookID), map[string]int64{"page": page}, http.StatusOK, nil)
}

// dashboardOf is the session reader's dashboard overview.
func dashboardOf(t *testing.T, session *routeSession) DashboardStats {
	t.Helper()
	var stats DashboardStats
	session.call(http.MethodGet, "/api/stats/dashboard", nil, http.StatusOK, &stats)
	return stats
}

// heatmapOf is the session reader's activity per day over the last weeks.
func heatmapOf(t *testing.T, session *routeSession, query string) []ActivityDay {
	t.Helper()
	var days []ActivityDay
	session.call(http.MethodGet, "/api/stats/activity-heatmap"+query, nil, http.StatusOK, &days)
	return days
}

func TestDashboardOverviewCountsTheLibraryAndTheReadersOwnReading(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, first := seedBookFixture(t, store, t.TempDir(), "LibA", "SeriesA", "book-a.cbz", 12)
	_, _, second := seedBookFixture(t, store, t.TempDir(), "LibB", "SeriesB", "book-b.cbz", 8)
	server := newRouteServer(t, c)
	alice, _ := readerAt(t, server, store, "alice")
	bob, _ := readerAt(t, server, store, "bob")
	readPage(t, alice, first.ID, 5)
	readPage(t, alice, second.ID, 8)

	answer := answerOf(t, alice.call(http.MethodGet, "/api/stats/dashboard", nil, http.StatusOK, nil))
	if want := []string{"active_days_7", "library_sizes", "read_books", "total_books", "total_pages", "total_series"}; !reflect.DeepEqual(fieldsOf(answer), want) {
		t.Fatalf("the overview answers %v, want %v", fieldsOf(answer), want)
	}
	if sizes, ok := answer["library_sizes"].([]any); !ok || len(sizes) != 0 {
		t.Fatalf("reader sees storage %v", answer["library_sizes"])
	}
	mkTestUser(t, store, "owner", database.RoleAdmin)
	answer = answerOf(t, server.signIn("owner").call(http.MethodGet, "/api/stats/dashboard", nil, http.StatusOK, nil))
	if sizes, ok := answer["library_sizes"].([]any); !ok || len(sizes) != 2 {
		t.Fatalf("the overview lists library sizes %v, want one per library", answer["library_sizes"])
	}
	got := dashboardOf(t, alice)
	if got.TotalSeries != 2 || got.TotalBooks != 2 || got.TotalPages != 20 || got.ReadBooks != 2 || got.ActiveDays7 != 1 {
		t.Fatalf("alice's overview is %+v, want 2 series, 2 books, 20 pages, 2 read and 1 active day", got)
	}
	if got := dashboardOf(t, bob); got.TotalBooks != 2 || got.ReadBooks != 0 || got.ActiveDays7 != 0 {
		t.Fatalf("bob's overview is %+v: the library is shared, alice's reading is not", got)
	}
}

func TestDashboardActiveDaysMatchTheHeatmap(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 30)
	server := newRouteServer(t, c)
	alice, _ := readerAt(t, server, store, "alice")
	bob, _ := readerAt(t, server, store, "bob")
	readPage(t, alice, book.ID, 7)

	since := database.DayKeyDaysAgo(7)
	for name, session := range map[string]*routeSession{"alice": alice, "bob": bob} {
		days := 0
		for _, day := range heatmapOf(t, session, "?weeks=16") {
			if day.Date >= since {
				days++
			}
		}
		if got := dashboardOf(t, session).ActiveDays7; got != days {
			t.Fatalf("%s's active_days_7 is %d but the heatmap has %d days in the last week", name, got, days)
		}
	}
}

func TestDashboardStatsAreCachedUntilTheLibraryOrTheReadingChanges(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 12)
	counting := &countingStore{Store: store}
	c.reader.store = counting
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")

	first, second := dashboardOf(t, session), dashboardOf(t, session)
	if counting.structuralStatsCalls != 1 || counting.volatileStatsCalls != 1 {
		t.Fatalf("two reads queried the structural stats %d and the reading stats %d times, want once each", counting.structuralStatsCalls, counting.volatileStatsCalls)
	}
	if !reflect.DeepEqual(first, second) {
		t.Fatalf("the cached overview changed: %+v then %+v", first, second)
	}

	c.handleScannerBatchEvent(1, "batch_inserted")
	dashboardOf(t, session)
	if counting.structuralStatsCalls != 2 {
		t.Fatalf("a scanned batch left the structural stats cached: %d queries", counting.structuralStatsCalls)
	}

	readPage(t, session, book.ID, 5)
	structural := counting.structuralStatsCalls
	if got := dashboardOf(t, session); got.ReadBooks != 1 {
		t.Fatalf("after reading a page the overview is %+v, want 1 read book", got)
	}
	if counting.structuralStatsCalls != structural {
		t.Fatalf("a progress report requeried the structural stats: %d then %d", structural, counting.structuralStatsCalls)
	}
}

// failedReaderFacts cannot read the reader's facts.
type failedReaderFacts struct{ database.Store }

func (failedReaderFacts) GetUserReadBooksCount(context.Context, int64) (int64, error) {
	return 0, errors.New("reader facts unavailable")
}
func (failedReaderFacts) GetUserTopReadingTags(context.Context, int64, int64) ([]database.GetTopReadingTagsRow, error) {
	return nil, errors.New("preferences unavailable")
}

func TestInsightsThatCannotReadTheReaderAreAnInternalFailure(t *testing.T) {
	c, store, _, _ := newTestController(t)
	c.reader.store = failedReaderFacts{store}
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	for _, path := range []string{"/api/stats/dashboard", "/api/stats/recommendations?refresh=true"} {
		answer := session.refused(http.MethodGet, path, nil, http.StatusInternalServerError, "internal")
		if _, leaked := answer.Body["error"]; leaked {
			t.Fatalf("GET %s answered the failure's text: %v", path, answer.Body)
		}
	}
}

func TestReadingStatsAreTheReadersOwn(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, series, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 10)
	server := newRouteServer(t, c)
	alice, _ := readerAt(t, server, store, "alice")
	bob, _ := readerAt(t, server, store, "bob")
	readPage(t, alice, book.ID, 3)
	alice.call(http.MethodPost, readingTimePath(book.ID), map[string]int{"seconds": 120}, http.StatusOK, nil)
	year, month := database.CurrentPeriod()
	period := "/api/stats/period?year=" + strconv.Itoa(year) + "&month=" + strconv.Itoa(month)

	var streak ReadingStreak
	alice.call(http.MethodGet, "/api/stats/streak", nil, http.StatusOK, &streak)
	if streak != (ReadingStreak{Current: 1, Longest: 1}) {
		t.Fatalf("alice's streak is %+v, want 1 day", streak)
	}
	var readingTime ReadingTimeStats
	alice.call(http.MethodGet, "/api/stats/reading-time?limit=10", nil, http.StatusOK, &readingTime)
	wantTop := []BookReadingTime{{BookID: book.ID, BookName: book.Name, BookTitle: book.Title.String, SeriesID: series.ID, SeriesName: series.Name, TotalSeconds: 120}}
	if readingTime.TotalSeconds != 120 || !reflect.DeepEqual(readingTime.Top, wantTop) {
		t.Fatalf("alice's reading time is %+v, want 120 seconds all in %q", readingTime, book.Name)
	}
	var review PeriodStats
	alice.call(http.MethodGet, period, nil, http.StatusOK, &review)
	if review.Pages != 3 || review.ReadSeconds != 120 || review.ActiveDays != 1 || review.BooksTouched != 1 || !reflect.DeepEqual(review.TopSeries, []PeriodTopSeries{{SeriesID: series.ID, SeriesName: series.Name, Pages: 3}}) {
		t.Fatalf("alice's month is %+v", review)
	}
	if days := heatmapOf(t, alice, ""); len(days) != 1 || days[0].PageCount != 3 {
		t.Fatalf("alice's heatmap is %+v, want one day of 3 pages", days)
	}

	for path, want := range map[string]string{
		"/api/stats/streak":           `{"current":0,"longest":0}`,
		"/api/stats/reading-time":     `{"total_seconds":0,"top":[]}`,
		period:                        `{"pages":0,"read_seconds":0,"active_days":0,"books_touched":0,"books_completed":0,"top_series":[]}`,
		"/api/stats/activity-heatmap": `[]`,
	} {
		if got := string(bob.call(http.MethodGet, path, nil, http.StatusOK, nil)); got != want+"\n" {
			t.Fatalf("bob reads %s as %s, want %s", path, got, want)
		}
	}
}

func TestHeatmapCoversTheWeeksAskedForOrSixteen(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 10)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	readPage(t, session, book.ID, 4)
	for _, query := range []string{"", "?weeks=", "?weeks=1", "?weeks=52"} {
		if days := heatmapOf(t, session, query); len(days) != 1 || days[0].PageCount != 4 {
			t.Fatalf("the heatmap for %q is %+v, want today's 4 pages", query, days)
		}
	}
}

func TestInsightQueryParametersOutOfRangeAreRefused(t *testing.T) {
	c, store, _, _ := newTestController(t)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	for _, path := range []string{
		"/api/stats/activity-heatmap?weeks=abc", "/api/stats/activity-heatmap?weeks=0", "/api/stats/activity-heatmap?weeks=53",
		"/api/stats/reading-time?limit=abc", "/api/stats/reading-time?limit=0", "/api/stats/reading-time?limit=101",
		"/api/stats/period?year=abc", "/api/stats/period?year=0", "/api/stats/period?year=10000",
		"/api/stats/period?year=2026&month=abc", "/api/stats/period?month=-1", "/api/stats/period?year=2026&month=13",
		"/api/stats/recent-read?limit=abc", "/api/stats/recent-read?limit=0", "/api/stats/recent-read?limit=501",
	} {
		t.Run(path, func(t *testing.T) {
			answer := session.refused(http.MethodGet, path, nil, http.StatusBadRequest, "invalid_query")
			if answer.ZH != "参数无效：查询参数的取值不对。" || answer.EN != "Invalid parameter: a query parameter has an invalid value." {
				t.Fatalf("messages zh=%q en=%q", answer.ZH, answer.EN)
			}
		})
	}
	for _, path := range []string{"/api/stats/reading-time?limit=100", "/api/stats/period?year=2026&month=0", "/api/stats/period?year=2026&month=12", "/api/stats/recent-read?limit=500"} {
		session.call(http.MethodGet, path, nil, http.StatusOK, nil)
	}
}

func TestContinueReadingSeparatesReaderSpecificSequels(t *testing.T) {
	c, store, _, dir := newTestController(t)
	ctx := context.Background()
	lib, finished, last := seedBookFixture(t, store, dir, "Lib", "Finished", "finished.cbz", 6)
	newSeries := func(name string) database.Series {
		t.Helper()
		series, err := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(lib.Path, name), NameInitial: database.SeriesInitial("", name)})
		if err != nil {
			t.Fatal(err)
		}
		return series
	}
	untitled, sequel := newSeries("Reading"), newSeries("Sequel")
	reading := createSeriesBook(t, store, lib, untitled, "reading-01.cbz")
	sequelBook := createSeriesBook(t, store, lib, sequel, "sequel-01.cbz")
	for _, series := range []database.Series{finished, untitled, sequel} {
		if err := store.UpdateSeriesStatistics(ctx, database.UpdateSeriesStatisticsParams{SeriesID: series.ID, SeriesID_2: series.ID, SeriesID_3: series.ID, ID: series.ID}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := store.CreateSeriesRelation(ctx, database.CreateSeriesRelationParams{SourceSeriesID: finished.ID, TargetSeriesID: sequel.ID, RelationType: "sequel"}); err != nil {
		t.Fatal(err)
	}
	server := newRouteServer(t, c)
	session, _ := readerAt(t, server, store, "reader")
	other, _ := readerAt(t, server, store, "other")
	readPage(t, session, last.ID, last.PageCount)
	readPage(t, session, reading.ID, 7)

	data := session.call(http.MethodGet, "/api/stats/recent-read?limit=10", nil, http.StatusOK, nil)
	var items []map[string]any
	if err := json.Unmarshal(data, &items); err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 {
		t.Fatalf("continue reading lists %s, want only the book being read", data)
	}
	book := items[0]
	if book["book_id"] != float64(reading.ID) || book["book_title"] != nil || book["last_read_page"] != float64(7) || book["page_count"] != float64(reading.PageCount) || book["last_read_at"] == nil {
		t.Fatalf("the book being read is listed as %v", book)
	}
	for _, field := range []string{"is_sequel_suggestion", "relation_type", "source_series_name"} {
		if _, present := book[field]; present {
			t.Fatalf("the book being read carries %s: %v", field, book)
		}
	}
	var recs []map[string]any
	session.call(http.MethodGet, "/api/stats/recommendations", nil, http.StatusOK, &recs)
	if len(recs) != 1 || recs[0]["series_id"] != float64(sequel.ID) || recs[0]["source_series_name"] != "Finished" || recs[0]["relation_type"] != "sequel" {
		t.Fatalf("expected sequel with source, got %v", recs)
	}
	other.call(http.MethodGet, "/api/stats/recommendations", nil, http.StatusOK, &recs)
	if len(recs) != 0 {
		t.Fatalf("other reader saw %v", recs)
	}
	var history struct{ Items []map[string]any }
	session.call(http.MethodGet, "/api/series/recent-read?libraryId="+strconv.FormatInt(lib.ID, 10), nil, http.StatusOK, &history)
	if len(history.Items) != 2 {
		t.Fatalf("want both series in history, got %v", history)
	}

	// Unavailable personalized suggestions cannot take down local recommendations or reading.
	c.reader.store = failedReaderFacts{store}
	session.call(http.MethodGet, "/api/stats/recommendations?refresh=true", nil, http.StatusOK, &recs)
	if len(recs) != 1 || recs[0]["series_id"] != float64(sequel.ID) {
		t.Fatalf("missing local sequel: %v", recs)
	}
	readPage(t, session, sequelBook.ID, 3)
	session.refused(http.MethodGet, "/api/stats/recommendations?refresh=true", nil, http.StatusInternalServerError, "internal")
	var limited []ContinueReadingItem
	session.call(http.MethodGet, "/api/stats/recent-read?limit=1", nil, http.StatusOK, &limited)
	if len(limited) != 1 || limited[0].BookID != sequelBook.ID || limited[0].LastReadPage == nil || *limited[0].LastReadPage != 3 {
		t.Fatalf("want latest book despite unavailable recommendations, got %+v", limited)
	}
}

func TestRecommendationsAnswerTheReadersPicks(t *testing.T) {
	c, store, _, _ := newTestController(t)
	server := newRouteServer(t, c)
	session, user := readerAt(t, server, store, "reader")
	c.recommendations.StoreAt(c.recommendations.SnapshotGen(), recommendation.Key("zh-CN", user.ID), []recommendation.Item{{SeriesID: 99, Reason: "Cached reason", Title: "Cached title", CoverPath: "cached.webp"}})

	want := []Recommendation{{SeriesID: 99, Reason: "Cached reason", Title: "Cached title", CoverPath: "cached.webp"}}
	for _, path := range []string{"/api/stats/recommendations", "/api/recommendations"} {
		var got []Recommendation
		session.call(http.MethodGet, path, nil, http.StatusOK, &got)
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("GET %s answered %+v, want %+v", path, got, want)
		}
	}
	other, _ := readerAt(t, server, store, "other")
	if data := other.call(http.MethodGet, "/api/stats/recommendations", nil, http.StatusOK, nil); string(data) != "[]\n" {
		t.Fatalf("a reader with nothing to pick from is recommended %s, want []", data)
	}
}

func TestReadingDrilldown(t *testing.T) {
	c, store, _, _ := newTestController(t)
	lib, s, a := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "a.cbz", 10)
	b := seedBookInSeries(t, store, s, lib.ID, "c.cbz", 0)
	d := seedBookInSeries(t, store, s, lib.ID, "d.cbz", 10)
	_, _, e := seedBookFixture(t, store, t.TempDir(), "Other", "Series", "e.cbz", 10)
	server := newRouteServer(t, c)
	alice, u := readerAt(t, server, store, "alice")
	bob, _ := readerAt(t, server, store, "bob")
	svc := reading.New(store, nil)
	ctx := context.Background()
	march := time.Date(2025, 3, 31, 12, 0, 0, 0, time.Local)
	april := march.AddDate(0, 0, 1)
	for _, p := range []reading.Position{
		{UserID: u.ID, BookID: a.ID, Page: 10, OccurredAt: &march},
		{UserID: u.ID, BookID: a.ID, Page: 10, OccurredAt: &april},
		{UserID: u.ID, BookID: d.ID, Page: 2, OccurredAt: &march},
	} {
		if _, err := svc.RecordPosition(ctx, p); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := svc.MarkBooks(ctx, reading.MarkBooksInput{UserID: u.ID, BookIDs: []int64{b.ID}, IsRead: true, OccurredAt: &march, OperationID: "manual"}); err != nil {
		t.Fatal(err)
	}
	readPage(t, bob, e.ID, 1)
	check := func(session *routeSession, query string, count int, want ...int64) {
		t.Helper()
		if len(want) != count {
			t.Fatalf("%s source count %d want %v", query, count, want)
		}
		for i := 0; i <= count; i++ {
			var result BookCataloguePage
			session.call(http.MethodGet, fmt.Sprintf("/api/books/search?libraryId=0&limit=1&page=%d&userId=%d&metric=%s", i+1, u.ID, query), nil, http.StatusOK, &result)
			if result.Total != count || (i == count && len(result.Items) != 0) || (i < count && (len(result.Items) != 1 || result.Items[0].ID != want[i])) {
				t.Fatalf("%s page %d got %+v want %v", query, i+1, result, want)
			}
		}
	}
	home := dashboardOf(t, alice)
	check(alice, "started", home.ReadBooks, a.ID, b.ID, d.ID)
	check(alice, "unread", home.TotalBooks-home.ReadBooks, e.ID)
	check(bob, "started", dashboardOf(t, bob).ReadBooks, e.ID)
	for _, tc := range []struct {
		session            *routeSession
		month              int
		touched, completed []int64
	}{
		{alice, 3, []int64{a.ID, b.ID, d.ID}, []int64{b.ID}},
		{alice, 4, []int64{a.ID}, []int64{a.ID}},
		{alice, 0, []int64{a.ID, b.ID, d.ID}, []int64{a.ID, b.ID}},
		{alice, 5, nil, nil}, {bob, 3, nil, nil},
	} {
		var stats PeriodStats
		period := fmt.Sprintf("year=2025&month=%d", tc.month)
		tc.session.call(http.MethodGet, "/api/stats/period?"+period, nil, http.StatusOK, &stats)
		check(tc.session, "completed&"+period, int(stats.BooksCompleted), tc.completed...)
		check(tc.session, "touched&"+period, int(stats.BooksTouched), tc.touched...)
	}
	for _, bad := range []string{"invalid", "completed", "touched&year=2025&month=13", "unread&year=2025"} {
		alice.call(http.MethodGet, "/api/books/search?libraryId=0&metric="+bad, nil, http.StatusBadRequest, nil)
	}
}
func TestContinueReadingAfterSkippingToEnd(t *testing.T) {
	c, store, _, dir := newTestController(t)
	lib, s, first := seedBookFixture(t, store, dir, "North", "Prism", "01.cbz", 10)
	last := seedBookInSeries(t, store, s, lib.ID, "02.cbz", 10)
	reader, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	reader.call("POST", progressPath(first.ID), map[string]any{"page": 4, "updated_at": "2026-10-20T11:00:00Z"}, 200, nil)
	reader.call("POST", progressPath(last.ID), map[string]any{"page": 10, "updated_at": "2026-10-21T11:00:00Z"}, 200, nil)
	var items []map[string]any
	reader.call("GET", "/api/stats/recent-read", nil, 200, &items)
	if len(items) != 1 || items[0]["book_id"] != float64(first.ID) || items[0]["last_read_page"] != float64(4) {
		t.Fatalf("lost partial book: %v", items)
	}
}
