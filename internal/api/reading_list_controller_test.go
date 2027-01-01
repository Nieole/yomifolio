package api

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
	"yomifolio/internal/organize"
	"yomifolio/internal/reading"

	"github.com/go-chi/chi/v5"

	"yomifolio/internal/database"
)

// readingListRoutes serves the fixture's route table with an administrator signed in.
func readingListRoutes(t *testing.T) (*apiFixture, *routeSession, string) {
	t.Helper()
	c, store, _, root := newTestController(t)
	mkTestUser(t, store, "curator", database.RoleAdmin)
	return c, newRouteServer(t, c).signIn("curator"), root
}

func listPath(id int64, rest string) string {
	return "/api/reading-lists/" + strconv.FormatInt(id, 10) + rest
}

func TestReadingListLifecycle(t *testing.T) {
	c, admin, rootDir := readingListRoutes(t)
	_, seriesA, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	_, seriesB, _ := seedBookFixture(t, c.store, rootDir, "Library B", "Series Beta", "Beta 01.cbz", 10)

	var created ReadingListView
	admin.call(http.MethodPost, "/api/reading-lists/", map[string]any{"name": " Cosmic Order ", "description": "main + side stories"}, http.StatusCreated, &created)
	if created.ID <= 0 || created.Name != "Cosmic Order" || created.Description != "main + side stories" {
		t.Fatalf("created=%+v", created)
	}

	var itemA, itemB ReadingListMembership
	admin.call(http.MethodPost, listPath(created.ID, "/items"), map[string]any{"series_id": seriesA.ID, "note": "start here"}, http.StatusCreated, &itemA)
	admin.call(http.MethodPost, listPath(created.ID, "/items"), map[string]any{"series_id": seriesB.ID}, http.StatusCreated, &itemB)
	if itemA.ReadingListID != created.ID || itemA.SeriesID != seriesA.ID || itemA.Note != "start here" || itemB.SeriesID != seriesB.ID {
		t.Fatalf("added %+v and %+v", itemA, itemB)
	}

	var reordered ReadingListRef
	admin.call(http.MethodPost, listPath(created.ID, "/items/reorder"), map[string]any{"item_ids": []int64{itemB.ID, itemA.ID}}, http.StatusOK, &reordered)
	if reordered.ID != created.ID {
		t.Fatalf("reordered=%+v", reordered)
	}

	var items []ReadingListItemView
	admin.call(http.MethodGet, listPath(created.ID, "/items"), nil, http.StatusOK, &items)
	if len(items) != 2 || items[0].SeriesID != seriesB.ID || items[1].SeriesID != seriesA.ID {
		t.Fatalf("unexpected item order: %+v", items)
	}
	if got := items[1]; got.ID != itemA.ID || got.NextBookID <= 0 || got.Note != "start here" || got.SeriesName != "Series Alpha" || got.TotalBooks != 1 {
		t.Fatalf("unexpected item details: %+v", got)
	}

	var removed ReadingListItemRef
	admin.call(http.MethodDelete, listPath(created.ID, "/items/"+strconv.FormatInt(itemB.ID, 10)), nil, http.StatusOK, &removed)
	if removed.ID != itemB.ID {
		t.Fatalf("removed=%+v", removed)
	}

	var edited ReadingListView
	admin.call(http.MethodPut, listPath(created.ID, ""), map[string]any{"name": "Renamed", "description": ""}, http.StatusOK, &edited)
	if edited.ID != created.ID || edited.Name != "Renamed" {
		t.Fatalf("edited=%+v", edited)
	}

	var lists []ReadingListSummary
	admin.call(http.MethodGet, "/api/reading-lists/", nil, http.StatusOK, &lists)
	if len(lists) != 1 || lists[0].ID != created.ID || lists[0].Name != "Renamed" || lists[0].ItemCount != 1 {
		t.Fatalf("expected one list with one item, got %+v", lists)
	}

	var deleted ReadingListRef
	admin.call(http.MethodDelete, listPath(created.ID, ""), nil, http.StatusOK, &deleted)
	if body := admin.call(http.MethodGet, "/api/reading-lists/", nil, http.StatusOK, nil); deleted.ID != created.ID || strings.TrimSpace(string(body)) != "[]" {
		t.Fatalf("deleted=%+v, lists after delete %s", deleted, body)
	}
}

func TestReadingListValidation(t *testing.T) {
	c, admin, rootDir := readingListRoutes(t)
	_, series, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	list, err := c.store.CreateReadingList(context.Background(), database.CreateReadingListParams{Name: "Order", Description: ""})
	if err != nil {
		t.Fatalf("CreateReadingList failed: %v", err)
	}

	for _, tc := range []struct {
		name, method, path string
		body               any
		status             int
		code, zh, en       string
	}{
		{"create requires name", http.MethodPost, "/api/reading-lists/", map[string]any{"name": " "}, http.StatusBadRequest, "reading_list_name_required", "阅读清单的名称不能为空。", "The reading list name cannot be empty."},
		{"rename requires name", http.MethodPut, listPath(list.ID, ""), map[string]any{"name": ""}, http.StatusBadRequest, "reading_list_name_required", "阅读清单的名称不能为空。", "The reading list name cannot be empty."},
		{"route ids are validated", http.MethodGet, "/api/reading-lists/bad/items", nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"add names a series", http.MethodPost, listPath(list.ID, "/items"), map[string]any{"note": "x"}, http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
		{"add requires existing series", http.MethodPost, listPath(list.ID, "/items"), map[string]any{"series_id": 999}, http.StatusNotFound, "series_not_found", "系列不存在。", "Series not found."},
		{"reorder names items", http.MethodPost, listPath(list.ID, "/items/reorder"), map[string]any{"item_ids": []int64{}}, http.StatusBadRequest, "invalid_reading_list_order", "排序要列出 1 到 1000 个清单条目。", "A new order lists 1 to 1000 entries of the list."},
		{"reorder is bounded", http.MethodPost, listPath(list.ID, "/items/reorder"), map[string]any{"item_ids": make([]int64, 1001)}, http.StatusBadRequest, "invalid_reading_list_order", "排序要列出 1 到 1000 个清单条目。", "A new order lists 1 to 1000 entries of the list."},
		{"edit a missing list", http.MethodPut, listPath(999999, ""), map[string]any{"name": "x"}, http.StatusNotFound, "reading_list_not_found", "阅读清单不存在，可能已被删除。", "The reading list does not exist; it may have been deleted."},
		{"delete a missing list", http.MethodDelete, listPath(999999, ""), nil, http.StatusNotFound, "reading_list_not_found", "阅读清单不存在，可能已被删除。", "The reading list does not exist; it may have been deleted."},
		{"members of a missing list", http.MethodGet, listPath(999999, "/items"), nil, http.StatusNotFound, "reading_list_not_found", "阅读清单不存在，可能已被删除。", "The reading list does not exist; it may have been deleted."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			answer := admin.refused(tc.method, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("%q / %q", answer.ZH, answer.EN)
			}
		})
	}

	t.Run("readding updates note instead of duplicating", func(t *testing.T) {
		var first, second ReadingListMembership
		admin.call(http.MethodPost, listPath(list.ID, "/items"), map[string]any{"series_id": series.ID, "note": "old"}, http.StatusCreated, &first)
		admin.call(http.MethodPost, listPath(list.ID, "/items"), map[string]any{"series_id": series.ID, "note": "new"}, http.StatusCreated, &second)
		var items []ReadingListItemView
		admin.call(http.MethodGet, listPath(list.ID, "/items"), nil, http.StatusOK, &items)
		if second.ID != first.ID || second.Note != "new" || len(items) != 1 || items[0].Note != "new" {
			t.Fatalf("expected updated single item, got %+v after %+v", items, second)
		}
	})
}

func jsonBody(raw string) *strings.Reader {
	return strings.NewReader(raw)
}

// TestReadingListMissingTargetReturnsNotFound 锁定「目标不存在」在增/删/排三个入口的同一口径：
// 一律 404，而不是 500（把客户端传错的 id 当成服务端故障）或 200（谎称改动已保存）。
func TestReadingListMissingTargetReturnsNotFound(t *testing.T) {
	c, admin, rootDir := readingListRoutes(t)
	store := c.store
	_, series, _ := seedBookFixture(t, store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	list, err := store.CreateReadingList(context.Background(), database.CreateReadingListParams{Name: "Order", Description: ""})
	if err != nil {
		t.Fatalf("CreateReadingList failed: %v", err)
	}
	other, err := store.CreateReadingList(context.Background(), database.CreateReadingListParams{Name: "Other", Description: ""})
	if err != nil {
		t.Fatalf("CreateReadingList other failed: %v", err)
	}
	otherItem, err := store.AddReadingListItem(context.Background(), database.AddReadingListItemParams{
		ReadingListID: other.ID,
		SeriesID:      series.ID,
		Note:          "",
	})
	if err != nil {
		t.Fatalf("AddReadingListItem failed: %v", err)
	}
	itemPath := func(listID, itemID int64) string {
		return listPath(listID, "/items/"+strconv.FormatInt(itemID, 10))
	}

	t.Run("清单不存在时新增条目返回 404 而不是外键兜底的 500", func(t *testing.T) {
		admin.refused(http.MethodPost, listPath(999999, "/items"), map[string]any{"series_id": series.ID}, http.StatusNotFound, "reading_list_not_found")
	})

	t.Run("删除不存在的条目返回 404 而不是谎称删除成功", func(t *testing.T) {
		answer := admin.refused(http.MethodDelete, itemPath(list.ID, 999999), nil, http.StatusNotFound, "reading_list_item_not_found")
		if answer.ZH != "这个系列已不在这份阅读清单里。" || answer.EN != "This series is no longer in the reading list." {
			t.Fatalf("%q / %q", answer.ZH, answer.EN)
		}
	})

	t.Run("删除别的清单的条目返回 404 且不误删", func(t *testing.T) {
		admin.refused(http.MethodDelete, itemPath(list.ID, otherItem.ID), nil, http.StatusNotFound, "reading_list_item_not_found")
		remaining, err := store.ListReadingListItems(context.Background(), other.ID)
		if err != nil {
			t.Fatalf("ListReadingListItems failed: %v", err)
		}
		if len(remaining) != 1 {
			t.Fatalf("expected other list untouched, got %+v", remaining)
		}
	})

	t.Run("重排混进不属于本清单的条目返回 404 且整批回滚", func(t *testing.T) {
		mine, err := store.AddReadingListItem(context.Background(), database.AddReadingListItemParams{
			ReadingListID: list.ID,
			SeriesID:      series.ID,
			Note:          "",
		})
		if err != nil {
			t.Fatalf("AddReadingListItem mine failed: %v", err)
		}
		before := readingListItemSortOrder(t, store, list.ID, mine.ID)
		admin.refused(http.MethodPost, listPath(list.ID, "/items/reorder"), map[string]any{"item_ids": []int64{otherItem.ID, mine.ID}}, http.StatusNotFound, "reading_list_item_not_found")
		if after := readingListItemSortOrder(t, store, list.ID, mine.ID); after != before {
			t.Fatalf("expected rollback to keep sort_order %d, got %d", before, after)
		}
	})
}

// TestReadingListNormalItemFlowStillWorks 是上面那组 404 口径的反向判据：合法的增、删、
// 以及只覆盖清单一部分条目的重排（并发新增会让前端手里的快照少一条）都必须照常成功。
func TestReadingListNormalItemFlowStillWorks(t *testing.T) {
	c, admin, rootDir := readingListRoutes(t)
	store := c.store
	_, seriesA, _ := seedBookFixture(t, store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	_, seriesB, _ := seedBookFixture(t, store, rootDir, "Library B", "Series Beta", "Beta 01.cbz", 10)
	_, seriesC, _ := seedBookFixture(t, store, rootDir, "Library C", "Series Gamma", "Gamma 01.cbz", 8)
	list, err := store.CreateReadingList(context.Background(), database.CreateReadingListParams{Name: "Order", Description: ""})
	if err != nil {
		t.Fatalf("CreateReadingList failed: %v", err)
	}

	added := make([]ReadingListMembership, 0, 3)
	for _, series := range []database.Series{seriesA, seriesB, seriesC} {
		var item ReadingListMembership
		admin.call(http.MethodPost, listPath(list.ID, "/items"), map[string]any{"series_id": series.ID}, http.StatusCreated, &item)
		added = append(added, item)
	}

	t.Run("只重排前两条时未送到的条目保留原序", func(t *testing.T) {
		untouched := readingListItemSortOrder(t, store, list.ID, added[2].ID)
		admin.call(http.MethodPost, listPath(list.ID, "/items/reorder"), map[string]any{"item_ids": []int64{added[1].ID, added[0].ID}}, http.StatusOK, nil)
		if got := readingListItemSortOrder(t, store, list.ID, added[1].ID); got != 10 {
			t.Fatalf("expected first submitted item sort_order 10, got %d", got)
		}
		if got := readingListItemSortOrder(t, store, list.ID, added[2].ID); got != untouched {
			t.Fatalf("expected untouched item to keep sort_order %d, got %d", untouched, got)
		}
	})

	t.Run("删除本清单里真实存在的条目仍返回 200", func(t *testing.T) {
		admin.call(http.MethodDelete, listPath(list.ID, "/items/"+strconv.FormatInt(added[0].ID, 10)), nil, http.StatusOK, nil)
		items, err := store.ListReadingListItems(context.Background(), list.ID)
		if err != nil {
			t.Fatalf("ListReadingListItems failed: %v", err)
		}
		if len(items) != 2 {
			t.Fatalf("expected two remaining items, got %+v", items)
		}
	})
}

// readingListItemSortOrder 取一条阅读列表条目当前的 sort_order，供重排回滚断言比对。
func readingListItemSortOrder(t *testing.T, store database.Store, listID, itemID int64) int64 {
	t.Helper()
	items, err := store.ListReadingListItems(context.Background(), listID)
	if err != nil {
		t.Fatalf("ListReadingListItems failed: %v", err)
	}
	for _, item := range items {
		if item.ID == itemID {
			return item.SortOrder
		}
	}
	t.Fatalf("reading list item %d not found in list %d", itemID, listID)
	return 0
}

func TestReadingListProjectsCurrentBooksWithoutAggregateSnapshot(t *testing.T) {
	controller, store, _, root := newTestController(t)
	user := mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, controller).signIn("reader")
	_, series, book := seedBookFixture(t, store, root, "Library", "Series", "01.cbz", 10)
	ctx := context.Background()
	list, err := store.CreateReadingList(ctx, database.CreateReadingListParams{Name: "Order"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.AddReadingListItem(ctx, database.AddReadingListItemParams{ReadingListID: list.ID, SeriesID: series.ID}); err != nil {
		t.Fatal(err)
	}
	if _, err := reading.New(store, nil).MarkBooks(ctx, reading.MarkBooksInput{UserID: user.ID, BookIDs: []int64{book.ID}, IsRead: true}); err != nil {
		t.Fatal(err)
	}
	var got []ReadingListItemView
	reader.call(http.MethodGet, listPath(list.ID, "/items"), nil, http.StatusOK, &got)
	if len(got) != 1 || got[0].CompletedBooks != 1 || got[0].ReadBooks != 1 || got[0].NextBookID != book.ID {
		t.Fatalf("projection=%+v", got)
	}
	target := strconv.FormatInt(got[0].NextBookID, 10)
	bookRec := controller.serveAsAdmin(t, httptest.NewRequest(http.MethodGet, "/api/book-info/"+target, nil))
	var reopened BookView
	if err := json.Unmarshal(bookRec.Body.Bytes(), &reopened); err != nil {
		t.Fatal(err)
	}
	if bookRec.Code != http.StatusOK || reopened.ID != book.ID || reopened.PageCount != 10 {
		t.Fatalf("reopen=%+v status=%d", reopened, bookRec.Code)
	}
}

func TestReadingListProtocolsKeepIdentityOrderAndPagination(t *testing.T) {
	controller, store, _, root := newTestController(t)
	_, a, _ := seedBookFixture(t, store, root, "A", "Alpha", "01.cbz", 10)
	_, b, _ := seedBookFixture(t, store, root, "B", "Beta", "01.cbz", 10)
	ctx := context.Background()
	lists := organize.NewReadingLists(store)
	list, err := lists.Create(ctx, "Order", "")
	if err != nil {
		t.Fatal(err)
	}
	ia, err := lists.Add(ctx, list.ID, a.ID, "alpha note")
	if err != nil {
		t.Fatal(err)
	}
	ib, err := lists.Add(ctx, list.ID, b.ID, "beta note")
	if err != nil {
		t.Fatal(err)
	}
	if err = lists.Reorder(ctx, list.ID, []int64{ib.ID, ia.ID}); err != nil {
		t.Fatal(err)
	}
	id := strconv.FormatInt(list.ID, 10)
	opds := httptest.NewRecorder()
	controller.reader.opdsReadingListSeries(opds, requestWithRouteParam(http.MethodGet, "/opds/v1.2/reading-lists/"+id+"?page=1&limit=1", nil, "listId", id))
	var feed OPDSFeed
	if err = xml.Unmarshal(opds.Body.Bytes(), &feed); err != nil {
		t.Fatal(err)
	}
	wantID := fmt.Sprintf("urn:manga-manager:opds:reading-list:%d:series:%d", list.ID, b.ID)
	if opds.Code != 200 || len(feed.Entries) != 1 || feed.Entries[0].ID != wantID || feed.Entries[0].Content != "beta note" {
		t.Fatalf("OPDS=%+v status=%d", feed, opds.Code)
	}
	hasNext := false
	for _, link := range feed.Links {
		if link.Rel == "next" {
			hasNext = true
		}
	}
	if !hasNext {
		t.Fatal("missing OPDS next page")
	}
	mihon := httptest.NewRecorder()
	controller.reader.mihonReadingListSeries(mihon, requestWithRouteParam(http.MethodGet, "/api/mihon/v1/reading-lists/"+id+"/series?page=2&limit=1", nil, "listId", id))
	var page MihonSeriesPageResponse
	if err = json.Unmarshal(mihon.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if mihon.Code != 200 || page.Total != 2 || page.Page != 2 || page.HasNext || len(page.Items) != 1 || page.Items[0].ID != a.ID {
		t.Fatalf("Mihon=%+v status=%d", page, mihon.Code)
	}
}

func TestReadingListHTTPDoesNotInheritAnotherReaderOrGlobalCompletion(t *testing.T) {
	controller, store, _, root := newTestController(t)
	_, series, book := seedBookFixture(t, store, root, "Library", "Series", "01.cbz", 10)
	ctx := context.Background()
	mkTestUser(t, store, "isolated", database.RoleRegular)
	reader := newRouteServer(t, controller).signIn("isolated")
	list, err := organize.NewReadingLists(store).Create(ctx, "Order", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = organize.NewReadingLists(store).Add(ctx, list.ID, series.ID, ""); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 10, 20, 10, 0, 0, 0, time.UTC)
	if _, err = reading.New(store, nil).MarkBooks(ctx, reading.MarkBooksInput{BookIDs: []int64{book.ID}, IsRead: true, OccurredAt: &at}); err != nil {
		t.Fatal(err)
	}
	var items []ReadingListItemView
	reader.call(http.MethodGet, listPath(list.ID, "/items"), nil, http.StatusOK, &items)
	if len(items) != 1 || items[0].ReadBooks != 0 || items[0].CompletedBooks != 0 || items[0].NextBookID != book.ID {
		t.Fatalf("isolated=%+v", items)
	}
}

func TestReadingListRoutesKeepSharedListsAdminEditable(t *testing.T) {
	controller, store, _, _ := newTestController(t)
	if list, err := organize.NewReadingLists(store).Create(context.Background(), "public", ""); err != nil || list.ID != 1 {
		t.Fatal(list, err)
	}
	_ = mkTestUser(t, store, "admin", database.RoleAdmin)
	_ = mkTestUser(t, store, "reader", database.RoleRegular)
	router := chi.NewRouter()
	controller.SetupRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()
	client := newAuthClient(t)
	response, body := authDo(t, client, http.MethodPost, server.URL+"/api/auth/login", "", map[string]string{"username": "reader", "password": "password1"})
	if response.StatusCode != 200 {
		t.Fatalf("login=%d", response.StatusCode)
	}
	var session authSessionResponse
	if err := json.Unmarshal(body, &session); err != nil {
		t.Fatal(err)
	}
	for _, action := range []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, "/api/reading-lists/", map[string]string{"name": "Order"}},
		{http.MethodPut, "/api/reading-lists/1", map[string]string{"name": "Changed"}},
		{http.MethodDelete, "/api/reading-lists/1", nil},
		{http.MethodPost, "/api/reading-lists/1/items", map[string]int{"series_id": 1}},
		{http.MethodDelete, "/api/reading-lists/1/items/1", nil},
		{http.MethodPost, "/api/reading-lists/1/items/reorder", map[string][]int{"item_ids": {1}}},
	} {
		response, _ := authDo(t, client, action.method, server.URL+action.path, session.CSRFToken, action.body)
		if response.StatusCode != http.StatusForbidden {
			t.Fatalf("%s %s status=%d", action.method, action.path, response.StatusCode)
		}
	}
	response, _ = authDo(t, client, http.MethodGet, server.URL+"/api/reading-lists/", "", nil)
	if response.StatusCode != 200 {
		t.Fatalf("browse=%d", response.StatusCode)
	}
	admin := newAuthClient(t)
	response, body = authDo(t, admin, http.MethodPost, server.URL+"/api/auth/login", "", map[string]string{"username": "admin", "password": "password1"})
	if response.StatusCode != 200 {
		t.Fatalf("admin login=%d", response.StatusCode)
	}
	if err := json.Unmarshal(body, &session); err != nil {
		t.Fatal(err)
	}
	response, _ = authDo(t, admin, http.MethodPost, server.URL+"/api/reading-lists/", session.CSRFToken, map[string]string{"name": "Order"})
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("admin create=%d", response.StatusCode)
	}
}

func TestReadingListPrivateOwnership(t *testing.T) {
	c, admin, root := readingListRoutes(t)
	_, series, book := seedBookFixture(t, c.store, root, "Library", "Series", "01.cbz", 10)
	user := mkTestUser(t, c.store, "owner", database.RoleRegular)
	mkTestUser(t, c.store, "other", database.RoleRegular)
	server := newRouteServer(t, c)
	owner, other := server.signIn("owner"), server.signIn("other")
	const path = "/api/reading-lists/"
	var list, second ReadingListView
	create := map[string]any{"name": "secret", "private": true}
	owner.call("POST", path, create, 201, &list)
	var member ReadingListMembership
	add := map[string]any{"series_id": series.ID, "note": "private note"}
	owner.call("POST", listPath(list.ID, "/items"), add, 201, &member)
	for _, u := range []*routeSession{other, admin} {
		if got := u.call("GET", path, nil, 200, nil); strings.Contains(string(got), "secret") {
			t.Fatal(string(got))
		}
		u.call("GET", listPath(list.ID, "/items"), nil, 404, nil)
		u.call("PUT", listPath(list.ID, ""), create, 404, nil)
		u.call("POST", listPath(list.ID, "/items"), add, 404, nil)
		u.call("DELETE", listPath(list.ID, fmt.Sprintf("/items/%d", member.ID)), nil, 404, nil)
		u.call("POST", listPath(list.ID, "/items/reorder"), map[string]any{"item_ids": []int64{member.ID}}, 404, nil)
		u.call("DELETE", listPath(list.ID, ""), nil, 404, nil)
	}
	other.call("POST", path, create, 201, &second)
	other.call("POST", listPath(second.ID, "/items/reorder"), map[string]any{"item_ids": []int64{member.ID}}, 404, nil)
	other.call("DELETE", listPath(second.ID, fmt.Sprintf("/items/%d", member.ID)), nil, 404, nil)
	var items []ReadingListItemView
	server.signIn("owner").call("GET", listPath(list.ID, "/items"), nil, 200, &items)
	if len(items) != 1 || items[0].Note != "private note" {
		t.Fatal(items)
	}

	id := strconv.FormatInt(list.ID, 10)
	for _, feed := range []http.HandlerFunc{c.reader.opdsReadingListSeries, c.reader.mihonReadingListSeries} {
		rec := httptest.NewRecorder()
		feed(rec, requestWithRouteParam(http.MethodGet, "/", nil, "listId", id))
		if rec.Code != 404 || strings.Contains(rec.Body.String(), "private note") {
			t.Fatal(rec.Code, rec.Body.String())
		}
	}
	var public ReadingListView
	admin.call("POST", path, map[string]string{"name": "public"}, 201, &public)
	admin.call("POST", listPath(public.ID, "/items"), add, 201, nil)
	if _, err := reading.New(c.store, nil).MarkBooks(context.Background(), reading.MarkBooksInput{UserID: user.ID, BookIDs: []int64{book.ID}, IsRead: true}); err != nil {
		t.Fatal(err)
	}
	owner.call("DELETE", listPath(list.ID, ""), nil, 200, nil)
	owner.call("GET", listPath(public.ID, "/items"), nil, 200, &items)
	if len(items) != 1 || items[0].CompletedBooks != 1 || items[0].NextBookID != book.ID {
		t.Fatal(items)
	}
	other.call("GET", listPath(public.ID, "/items"), nil, 200, &items)
	if len(items) != 1 || items[0].CompletedBooks != 0 || items[0].NextBookID != book.ID {
		t.Fatal(items)
	}
}
