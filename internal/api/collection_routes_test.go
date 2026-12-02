package api

import (
	"context"
	"database/sql"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"yomifolio/internal/database"
)

// collectionRoutes serves the fixture's route table with an administrator signed in.
func collectionRoutes(t *testing.T) (*apiFixture, *routeSession, string) {
	t.Helper()
	c, store, _, root := newTestController(t)
	mkTestUser(t, store, "curator", database.RoleAdmin)
	return c, newRouteServer(t, c).signIn("curator"), root
}

func collectionPath(id int64, rest string) string {
	return "/api/collections/" + strconv.FormatInt(id, 10) + rest
}

func TestCollectionLifecycle(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	_, series, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)

	var created CreatedCollection
	admin.call(http.MethodPost, "/api/collections/", map[string]any{"name": "  Favorites  ", "description": " picked "}, http.StatusCreated, &created)
	if created.ID <= 0 || created.Name != "Favorites" {
		t.Fatalf("created=%+v", created)
	}

	var added CollectionMembersAdded
	twice := []int64{series.ID, series.ID}
	admin.call(http.MethodPost, collectionPath(created.ID, "/series"), map[string]any{"series_ids": twice}, http.StatusCreated, &added)
	// INSERT OR IGNORE: a series named twice in one request joins once, and added counts what joined.
	if added.Added != 1 {
		t.Fatalf("added=%+v", added)
	}

	var collections []CollectionSummary
	admin.call(http.MethodGet, "/api/collections/", nil, http.StatusOK, &collections)
	if len(collections) != 1 || collections[0].ID != created.ID || collections[0].Name != "Favorites" || collections[0].Description != "picked" || collections[0].SeriesCount != 1 || collections[0].SourceType != "manual" {
		t.Fatalf("collections=%+v", collections)
	}

	var members []map[string]any
	admin.call(http.MethodGet, collectionPath(created.ID, "/series"), nil, http.StatusOK, &members)
	if len(members) != 1 || members[0]["series_id"] != float64(series.ID) || members[0]["series_name"] != "Series Alpha" {
		t.Fatalf("members=%+v", members)
	}
	if cover, present := members[0]["cover_path"]; !present || cover != nil {
		t.Fatalf("a member without a cover answers cover_path null, got %#v", members[0])
	}

	var updated CollectionRef
	admin.call(http.MethodPut, collectionPath(created.ID, ""), map[string]any{"name": "Updated", "description": "refined"}, http.StatusOK, &updated)
	if updated.ID != created.ID {
		t.Fatalf("updated=%+v", updated)
	}
	var name string
	var description sql.NullString
	if err := c.store.(*database.SqlStore).DB().QueryRowContext(context.Background(), "SELECT name, description FROM collections WHERE id = ?", created.ID).Scan(&name, &description); err != nil {
		t.Fatal(err)
	}
	if name != "Updated" || description.String != "refined" {
		t.Fatalf("renamed to %q %+v", name, description)
	}

	var removed CollectionMemberRef
	admin.call(http.MethodDelete, collectionPath(created.ID, "/series/"+strconv.FormatInt(series.ID, 10)), nil, http.StatusOK, &removed)
	if removed.CollectionID != created.ID || removed.SeriesID != series.ID {
		t.Fatalf("removed=%+v", removed)
	}

	var deleted CollectionRef
	admin.call(http.MethodDelete, collectionPath(created.ID, ""), nil, http.StatusOK, &deleted)
	if body := admin.call(http.MethodGet, "/api/collections/", nil, http.StatusOK, nil); deleted.ID != created.ID || strings.TrimSpace(string(body)) != "[]" {
		t.Fatalf("deleted=%+v, collections after delete %s", deleted, body)
	}
}

func TestCollectionRefusals(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	_, series, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	alpha := seedManualCollection(t, c, "Alpha")
	beta := seedManualCollection(t, c, "Beta")
	franchise, members := seedFranchiseCollection(t, c, c.store)
	seriesPath := "/series/" + strconv.FormatInt(series.ID, 10)

	const (
		notFoundZH     = "合集不存在，可能已被删除。"
		notFoundEN     = "The collection does not exist; it may have been deleted."
		nameRequiredZH = "合集的名称不能为空。"
		nameRequiredEN = "The collection name cannot be empty."
		nameTakenZH    = "已有同名的合集，请换一个名字。"
		nameTakenEN    = "A collection with this name already exists; choose another name."
		readOnlyZH     = "作品群由系列关系推导而来，不能手动修改。"
		readOnlyEN     = "A franchise is derived from series relations and cannot be edited by hand."
		membersZH      = "一次要加入 1 到 1000 个系列。"
		membersEN      = "An addition lists 1 to 1000 series."
	)
	for _, tc := range []struct {
		name, method, path string
		body               any
		status             int
		code, zh, en       string
	}{
		{"create requires a name", http.MethodPost, "/api/collections/", map[string]any{"name": "   "}, http.StatusBadRequest, "collection_name_required", nameRequiredZH, nameRequiredEN},
		{"rename requires a name", http.MethodPut, collectionPath(beta, ""), map[string]any{"description": "only a description"}, http.StatusBadRequest, "collection_name_required", nameRequiredZH, nameRequiredEN},
		{"create collides with a taken name", http.MethodPost, "/api/collections/", map[string]any{"name": " alpha "}, http.StatusConflict, "collection_name_taken", nameTakenZH, nameTakenEN},
		{"rename collides with a taken name", http.MethodPut, collectionPath(beta, ""), map[string]any{"name": "Alpha"}, http.StatusConflict, "collection_name_taken", nameTakenZH, nameTakenEN},
		{"rename a missing collection", http.MethodPut, collectionPath(999999, ""), map[string]any{"name": "x"}, http.StatusNotFound, "collection_not_found", notFoundZH, notFoundEN},
		{"delete a missing collection", http.MethodDelete, collectionPath(999999, ""), nil, http.StatusNotFound, "collection_not_found", notFoundZH, notFoundEN},
		{"add to a missing collection", http.MethodPost, collectionPath(999999, "/series"), map[string]any{"series_ids": []int64{series.ID}}, http.StatusNotFound, "collection_not_found", notFoundZH, notFoundEN},
		{"remove from a missing collection", http.MethodDelete, collectionPath(999999, seriesPath), nil, http.StatusNotFound, "collection_not_found", notFoundZH, notFoundEN},
		{"remove a series the collection lacks", http.MethodDelete, collectionPath(alpha, seriesPath), nil, http.StatusNotFound, "collection_member_not_found", "这个系列已不在这个合集里。", "This series is no longer in the collection."},
		{"add a missing series", http.MethodPost, collectionPath(alpha, "/series"), map[string]any{"series_ids": []int64{series.ID, 999999}}, http.StatusNotFound, "series_not_found", "系列不存在。", "Series not found."},
		{"add names a series", http.MethodPost, collectionPath(alpha, "/series"), map[string]any{}, http.StatusBadRequest, "invalid_collection_members", membersZH, membersEN},
		{"add is bounded", http.MethodPost, collectionPath(alpha, "/series"), map[string]any{"series_ids": make([]int64, 1001)}, http.StatusBadRequest, "invalid_collection_members", membersZH, membersEN},
		{"rename a franchise", http.MethodPut, collectionPath(franchise, ""), map[string]any{"name": "我起的名字"}, http.StatusForbidden, "collection_read_only", readOnlyZH, readOnlyEN},
		{"delete a franchise", http.MethodDelete, collectionPath(franchise, ""), nil, http.StatusForbidden, "collection_read_only", readOnlyZH, readOnlyEN},
		{"add to a franchise", http.MethodPost, collectionPath(franchise, "/series"), map[string]any{"series_ids": []int64{series.ID}}, http.StatusForbidden, "collection_read_only", readOnlyZH, readOnlyEN},
		{"remove from a franchise", http.MethodDelete, collectionPath(franchise, "/series/"+strconv.FormatInt(members[0], 10)), nil, http.StatusForbidden, "collection_read_only", readOnlyZH, readOnlyEN},
		{"route ids are validated", http.MethodGet, "/api/collections/bad/series", nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"series ids are validated", http.MethodDelete, collectionPath(alpha, "/series/bad"), nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"bodies are validated", http.MethodPut, collectionPath(alpha, ""), "{", http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			answer := admin.refused(tc.method, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("%q / %q", answer.ZH, answer.EN)
			}
		})
	}
}
