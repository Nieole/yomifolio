package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
	"yomifolio/internal/testfixture"
)

// progressPath is the browser's single progress report route for book.
func progressPath(bookID int64) string {
	return "/api/books/" + strconv.FormatInt(bookID, 10) + "/progress"
}

// answerOf decodes a JSON object answer.
func answerOf(t *testing.T, data []byte) map[string]any {
	t.Helper()
	var answer map[string]any
	if err := json.Unmarshal(data, &answer); err != nil {
		t.Fatalf("decode %s: %v", data, err)
	}
	return answer
}

// readerAt creates a regular account name and signs it in on server.
func readerAt(t *testing.T, server *routeServer, store database.Store, name string) (*routeSession, database.User) {
	t.Helper()
	user := mkTestUser(t, store, name, database.RoleRegular)
	return server.signIn(name), user
}

// positionOf is user's stored position in book; Valid is false on its page when the reader has none.
func positionOf(t *testing.T, store database.Store, user database.User, bookID int64) database.UserBookProgress {
	t.Helper()
	progress, _, err := store.GetUserBookProgress(context.Background(), user.ID, bookID)
	if err != nil {
		t.Fatalf("GetUserBookProgress: %v", err)
	}
	return progress
}

// reportPageAs reports page of book through the reader family's typed /api/books routes alone, as
// user or, when user is nil, as the reader without a session: the setup other families' tests read
// progress back from.
func reportPageAs(t *testing.T, c *apiFixture, user *database.User, bookID, page int64) {
	t.Helper()
	r := chi.NewRouter()
	r.Route("/api/books", c.reader.mountBookViews)
	req := httptest.NewRequest(http.MethodPost, progressPath(bookID), strings.NewReader(`{"page":`+strconv.FormatInt(page, 10)+`}`))
	if user != nil {
		req = withUserContext(req, *user)
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("report page %d of book %d: %d %s", page, bookID, rec.Code, rec.Body.String())
	}
}

// reportOutcome posts one progress report and returns the outcome it answered.
func reportOutcome(t *testing.T, session *routeSession, bookID int64, report any) string {
	t.Helper()
	var answer ProgressReportResult
	session.call(http.MethodPost, progressPath(bookID), report, http.StatusOK, &answer)
	return string(answer.Outcome)
}

func TestProgressReportAnswersWhetherItMovedThePosition(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 20)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	report := map[string]any{"page": 6, "updated_at": "2026-10-20T10:00:00Z", "fact_id": "page-6"}

	first := answerOf(t, session.call(http.MethodPost, progressPath(book.ID), report, http.StatusOK, nil))
	if want := map[string]any{"outcome": "updated"}; !reflect.DeepEqual(first, want) {
		t.Fatalf("first report answered %v, want %v", first, want)
	}
	replay := answerOf(t, session.call(http.MethodPost, progressPath(book.ID), report, http.StatusOK, nil))
	if want := map[string]any{"outcome": "unchanged"}; !reflect.DeepEqual(replay, want) {
		t.Fatalf("replayed report answered %v, want %v", replay, want)
	}
}

func TestProgressReportRefusals(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 10)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")
	cases := []struct {
		name, path string
		body       any
		status     int
		code       string
		zh, en     string
	}{
		{"a book ID that is not a number", "/api/books/abc/progress", map[string]int{"page": 3}, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"a book ID that is not positive", "/api/books/0/progress", map[string]int{"page": 3}, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"a body that is not JSON", progressPath(book.ID), "not json", http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
		{"a book that does not exist", "/api/books/999999/progress", map[string]int{"page": 3}, http.StatusNotFound, "book_not_found", "书不存在。", "Book not found."},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			answer := session.refused(http.MethodPost, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("messages zh=%q en=%q, want %q and %q", answer.ZH, answer.EN, tc.zh, tc.en)
			}
		})
	}
	if progress := positionOf(t, store, user, book.ID); progress.LastReadPage.Valid {
		t.Fatalf("a refused report stored a position: %+v", progress)
	}
}

func TestProgressReportClampsThePageIntoTheBook(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 10)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")

	reportOutcome(t, session, book.ID, map[string]int{"page": 999})
	if got := positionOf(t, store, user, book.ID).LastReadPage; !got.Valid || got.Int64 != 10 {
		t.Fatalf("page 999 of 10 stored %+v, want 10", got)
	}
	reportOutcome(t, session, book.ID, map[string]int{"page": 0})
	if got := positionOf(t, store, user, book.ID).LastReadPage; !got.Valid || got.Int64 != 1 {
		t.Fatalf("page 0 stored %+v, want 1", got)
	}
}

func TestProgressReportOlderThanTheServerPositionLeavesIt(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 20)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")
	serverAt := time.Now()
	if err := testfixture.UserBookProgress(context.Background(), store, user.ID, book.ID, 12, serverAt); err != nil {
		t.Fatalf("seed server progress: %v", err)
	}

	stale := serverAt.Add(-time.Hour)
	if got := reportOutcome(t, session, book.ID, UpdateProgressRequest{Page: 3, UpdatedAt: &stale}); got != "unchanged" {
		t.Fatalf("an older report answered %q, want unchanged", got)
	}
	if got := positionOf(t, store, user, book.ID).LastReadPage.Int64; got != 12 {
		t.Fatalf("an older report moved the page to %d, want 12", got)
	}
	newer := serverAt.Add(time.Hour)
	if got := reportOutcome(t, session, book.ID, UpdateProgressRequest{Page: 15, UpdatedAt: &newer}); got != "updated" {
		t.Fatalf("a newer report answered %q, want updated", got)
	}
	if got := positionOf(t, store, user, book.ID).LastReadPage.Int64; got != 15 {
		t.Fatalf("a newer report stored page %d, want 15", got)
	}
}

func TestProgressReportsStayWithTheirReader(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 30)
	server := newRouteServer(t, c)
	alice, userA := readerAt(t, server, store, "alice")
	bob, userB := readerAt(t, server, store, "bob")

	reportOutcome(t, alice, book.ID, map[string]int{"page": 5})
	reportOutcome(t, bob, book.ID, map[string]int{"page": 8})

	if got := positionOf(t, store, userA, book.ID).LastReadPage.Int64; got != 5 {
		t.Fatalf("alice's page %d, want 5", got)
	}
	if got := positionOf(t, store, userB, book.ID).LastReadPage.Int64; got != 8 {
		t.Fatalf("bob's page %d, want 8", got)
	}
	if global, _ := store.GetBook(context.Background(), book.ID); global.LastReadPage.Valid {
		t.Fatalf("a reader's report wrote the shared books row: %+v", global.LastReadPage)
	}
}

func TestProgressFactsRefreshSamePageAndLegacyReportsAreThrottled(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 12)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")

	if got := reportOutcome(t, session, book.ID, map[string]int{"page": 6}); got != "updated" {
		t.Fatal(got)
	}
	first := positionOf(t, store, user, book.ID)
	if got := reportOutcome(t, session, book.ID, map[string]int{"page": 6}); got != "unchanged" {
		t.Fatal(got)
	}
	at := first.LastReadAt.Time.Add(time.Second)
	fact := UpdateProgressRequest{Page: 6, UpdatedAt: &at, FactID: "same-page-new-reading"}
	if got := reportOutcome(t, session, book.ID, fact); got != "updated" {
		t.Fatal(got)
	}
	if got := reportOutcome(t, session, book.ID, fact); got != "unchanged" {
		t.Fatal(got)
	}
	if got := positionOf(t, store, user, book.ID); !got.LastReadAt.Time.Equal(at) || got.LastReadPage.Int64 != 6 {
		t.Fatalf("position=%+v", got)
	}
}

func TestOnlinePositionPreservesOccurrenceAndRefreshesSamePage(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 20)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")
	for _, body := range []string{`{"page":5,"updated_at":"2026-10-20T10:00:00Z","fact_id":"first"}`, `{"page":5,"updated_at":"2026-10-20T11:00:00Z","fact_id":"second"}`} {
		session.call(http.MethodPost, progressPath(book.ID), body, http.StatusOK, nil)
	}
	want := time.Date(2026, 10, 20, 11, 0, 0, 0, time.UTC)
	if got := positionOf(t, store, user, book.ID).LastReadAt; !got.Time.Equal(want) {
		t.Fatalf("last_read_at=%v, want %v", got, want)
	}
}

// TestBookProgressPageClampAcrossEndpoints 守「把用户报的页码夹进本书合法范围」这条边界：
// 页数未知（page_count=0，快速扫描首扫的产物）时不得把页码夹成 1，页数已知时仍夹到上界，
// 小于 1 的页码仍归一化为 1；同一份输入经单本端点与批量端点必须落库同一个页码。
func TestBookProgressPageClampAcrossEndpoints(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")

	cases := []struct {
		name      string
		pageCount int64
		page      int64
		want      int64
	}{
		{"页数未知时页码原样写入", 0, 42, 42},
		{"页数已知时夹到上界", 100, 999, 100},
		{"页数已知时小于 1 的页码夹到 1", 100, 0, 1},
		{"页数未知时小于 1 的页码同样夹到 1", 0, -5, 1},
	}

	for i, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			suffix := strconv.Itoa(i)
			// 两条端点各用一本独立的书，避免同页节流与写入缓存互相干扰。
			_, _, singleBook := seedBookFixture(t, store, rootDir, "LibSingle"+suffix, "Series", "01.cbz", tc.pageCount)
			_, _, bulkBook := seedBookFixture(t, store, rootDir, "LibBulk"+suffix, "Series", "01.cbz", tc.pageCount)

			if got := reportOutcome(t, session, singleBook.ID, map[string]int64{"page": tc.page}); got != "updated" {
				t.Fatalf("单本端点 want updated, got %q", got)
			}
			var bulk struct {
				Updated int
				Results []BulkSyncProgressResultItem
			}
			session.call(http.MethodPost, "/api/books/bulk-progress/sync", BulkSyncProgressRequest{Items: []BulkSyncProgressItem{
				{BookID: bulkBook.ID, Page: tc.page},
			}}, http.StatusOK, &bulk)
			if bulk.Updated != 1 || len(bulk.Results) != 1 || bulk.Results[0].Page != tc.want {
				t.Fatalf("批量端点回报页码 want %d got %+v", tc.want, bulk)
			}

			single := positionOf(t, store, user, singleBook.ID).LastReadPage
			batched := positionOf(t, store, user, bulkBook.ID).LastReadPage
			if !single.Valid || single.Int64 != tc.want {
				t.Errorf("单本端点落库页码 want %d got %+v", tc.want, single)
			}
			if !batched.Valid || batched.Int64 != tc.want {
				t.Errorf("批量端点落库页码 want %d got %+v", tc.want, batched)
			}
		})
	}
}

// TestMihonProgressAnswerKeepsItsProtocolBesideTheBrowserOutcome: the browser's progress report and
// Mihon's are separate answers; the browser's outcome enum leaves Mihon's status sentence and fields
// exactly as the protocol has them.
func TestMihonProgressAnswerKeepsItsProtocolBesideTheBrowserOutcome(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 20)
	cfg := c.currentConfig()
	cfg.Protocols.Mihon.Enabled = true
	c.config.Replace(&cfg)
	server := newRouteServer(t, c)
	session, _ := readerAt(t, server, store, "reader")

	browser := answerOf(t, session.call(http.MethodPost, progressPath(book.ID), map[string]int{"page": 4}, http.StatusOK, nil))
	if want := map[string]any{"outcome": "updated"}; !reflect.DeepEqual(browser, want) {
		t.Fatalf("browser report answered %v, want %v", browser, want)
	}

	mihon := func(page int) map[string]any {
		t.Helper()
		req, err := http.NewRequest(http.MethodPost, server.srv.URL+"/api/mihon/v1/books/"+strconv.FormatInt(book.ID, 10)+"/progress", strings.NewReader(`{"page":`+strconv.Itoa(page)+`}`))
		if err != nil {
			t.Fatal(err)
		}
		req.SetBasicAuth("reader", "password1")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var answer map[string]any
		if err := json.NewDecoder(resp.Body).Decode(&answer); err != nil || resp.StatusCode != http.StatusOK {
			t.Fatalf("mihon progress: %d %v %v", resp.StatusCode, answer, err)
		}
		return answer
	}
	keys := func(answer map[string]any) []string {
		out := make([]string, 0, len(answer))
		for key := range answer {
			out = append(out, key)
		}
		sort.Strings(out)
		return out
	}
	applied := mihon(9)
	if applied["status"] != "Progress updated" || applied["outcome"] != "applied" {
		t.Fatalf("mihon applied report answered %v", applied)
	}
	if want := []string{"authoritative", "fact_id", "outcome", "server_time", "status"}; !reflect.DeepEqual(keys(applied), want) {
		t.Fatalf("mihon answer fields %v, want %v", keys(applied), want)
	}
	if again := mihon(9); again["status"] != "Progress unchanged" || again["outcome"] != "unchanged" {
		t.Fatalf("mihon repeated report answered %v", again)
	}
}

func TestProgressSyncAnswersEachReportByStatus(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	lib, series, book := seedBookFixture(t, store, rootDir, "Lib", "Series", "01.cbz", 20)
	newer := seedBookInSeries(t, store, series, lib.ID, "02.cbz", 20)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")
	if err := testfixture.UserBookProgress(context.Background(), store, user.ID, newer.ID, 12, time.Date(2026, 10, 21, 0, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	items := []map[string]any{
		{"book_id": book.ID, "page": 5, "updated_at": "2026-10-20T10:00:00Z", "fact_id": "a"},
		{"book_id": book.ID, "page": 5, "updated_at": "2026-10-20T10:00:00Z", "fact_id": "a"},
		{"book_id": newer.ID, "page": 3, "updated_at": "2026-10-20T10:00:00Z", "fact_id": "old"},
		{"book_id": 999999, "page": 3},
		{"book_id": 0, "page": 3},
	}
	answer := answerOf(t, session.call(http.MethodPost, "/api/books/bulk-progress/sync", map[string]any{"items": items}, http.StatusOK, nil))
	want := map[string]any{
		"updated": float64(1),
		"results": []any{
			map[string]any{"book_id": float64(book.ID), "status": "updated", "page": float64(5)},
			map[string]any{"book_id": float64(book.ID), "status": "skipped_unchanged", "page": float64(5)},
			map[string]any{"book_id": float64(newer.ID), "status": "skipped_stale", "page": float64(12)},
			map[string]any{"book_id": float64(999999), "status": "not_found"},
			map[string]any{"book_id": float64(0), "status": "invalid"},
		},
	}
	if !reflect.DeepEqual(answer, want) {
		t.Fatalf("sync answered %v\nwant %v", answer, want)
	}
	if got := positionOf(t, store, user, book.ID).LastReadPage.Int64; got != 5 {
		t.Fatalf("the applied report stored page %d, want 5", got)
	}
	if got := positionOf(t, store, user, newer.ID).LastReadPage.Int64; got != 12 {
		t.Fatalf("the stale report moved the page to %d, want 12", got)
	}

	empty := answerOf(t, session.call(http.MethodPost, "/api/books/bulk-progress/sync", `{"items":[]}`, http.StatusOK, nil))
	if want := map[string]any{"updated": float64(0), "results": []any{}}; !reflect.DeepEqual(empty, want) {
		t.Fatalf("an empty sync answered %v, want %v", empty, want)
	}
}

func TestProgressSyncRefusesABodyThatIsNotJSON(t *testing.T) {
	c, store, _, _ := newTestController(t)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	answer := session.refused(http.MethodPost, "/api/books/bulk-progress/sync", "{bad", http.StatusBadRequest, "invalid_body")
	if answer.ZH != "参数无效：请求内容的格式不对。" || answer.EN != "Invalid parameter: the request body is malformed." {
		t.Fatalf("messages zh=%q en=%q", answer.ZH, answer.EN)
	}
}
