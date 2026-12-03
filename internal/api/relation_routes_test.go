// Series relations and franchise graphs as the browser reads and writes them: through the full route
// table, signed in. Views, success statuses and refusals (code, both languages).

package api

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"yomifolio/internal/database"
)

// relationRoutes serves the fixture's route table with an administrator signed in.
func relationRoutes(t *testing.T) (*apiFixture, *routeSession) {
	t.Helper()
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "curator", database.RoleAdmin)
	return c, newRouteServer(t, c).signIn("curator")
}

func seriesPath(id int64, rest string) string {
	return "/api/series/" + strconv.FormatInt(id, 10) + rest
}

func TestCreatingARelationSaysWhetherItWasCreatedOrAlreadyThere(t *testing.T) {
	c, admin := relationRoutes(t)
	_, ids := seedFranchiseSeries(t, c.store, 2)

	var created SeriesRelationCreation
	admin.call(http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{"target_series_id": ids[1], "relation_type": "spinoff"}, http.StatusCreated, &created)
	if created.Outcome != SeriesRelationCreated || created.ID <= 0 {
		t.Fatalf("created=%+v", created)
	}

	// The pair is related already, from the other side: no second row, the same relation answered.
	var again SeriesRelationCreation
	admin.call(http.MethodPost, seriesPath(ids[1], "/relations"), map[string]any{"target_series_id": ids[0], "relation_type": "sequel"}, http.StatusCreated, &again)
	if again.Outcome != SeriesRelationExists || again.ID != created.ID {
		t.Fatalf("again=%+v created=%+v", again, created)
	}
}

func TestASeriesListsItsRelationsFromItsOwnSide(t *testing.T) {
	c, admin := relationRoutes(t)
	_, ids := seedFranchiseSeries(t, c.store, 3)
	admin.call(http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{"target_series_id": ids[1], "relation_type": "spinoff"}, http.StatusCreated, nil)

	var source, target, isolated []SeriesRelation
	admin.call(http.MethodGet, seriesPath(ids[0], "/relations"), nil, http.StatusOK, &source)
	admin.call(http.MethodGet, seriesPath(ids[1], "/relations"), nil, http.StatusOK, &target)
	if len(source) != 1 || source[0].TargetSeriesID != ids[1] || source[0].RelationType != "spinoff" {
		t.Fatalf("source side=%+v", source)
	}
	if len(target) != 1 || target[0].TargetSeriesID != ids[0] || target[0].RelationType != "parent_story" || target[0].ID != source[0].ID {
		t.Fatalf("target side=%+v", target)
	}
	if body := admin.call(http.MethodGet, seriesPath(ids[2], "/relations"), nil, http.StatusOK, &isolated); strings.TrimSpace(string(body)) != "[]" {
		t.Fatalf("a series without relations answers %s, want []", body)
	}
}

func TestEditingAndDeletingARelationAnswerIt(t *testing.T) {
	c, admin := relationRoutes(t)
	_, ids := seedFranchiseSeries(t, c.store, 2)
	var created SeriesRelationCreation
	admin.call(http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{"target_series_id": ids[1]}, http.StatusCreated, &created)
	path := "/api/relations/" + strconv.FormatInt(created.ID, 10)

	var edited SeriesRelationRef
	admin.call(http.MethodPut, path, map[string]any{"relation_type": "prequel"}, http.StatusOK, &edited)
	var relations []SeriesRelation
	admin.call(http.MethodGet, seriesPath(ids[0], "/relations"), nil, http.StatusOK, &relations)
	if edited.ID != created.ID || len(relations) != 1 || relations[0].RelationType != "prequel" {
		t.Fatalf("edited=%+v relations=%+v", edited, relations)
	}

	var deleted SeriesRelationRef
	admin.call(http.MethodDelete, path, nil, http.StatusOK, &deleted)
	admin.call(http.MethodGet, seriesPath(ids[0], "/relations"), nil, http.StatusOK, &relations)
	if deleted.ID != created.ID || len(relations) != 0 {
		t.Fatalf("deleted=%+v relations=%+v", deleted, relations)
	}

	// Deleting or editing it again is not a success: the page would show a relation that is not there.
	for _, method := range []string{http.MethodDelete, http.MethodPut} {
		answer := admin.refused(method, path, map[string]any{"relation_type": "sequel"}, http.StatusNotFound, "relation_not_found")
		if answer.ZH != "这条关联不存在，可能已被删除。" || answer.EN != "This relation does not exist; it may have been deleted." {
			t.Fatalf("%s a missing relation: %q / %q", method, answer.ZH, answer.EN)
		}
	}
}

func TestRelationWritesRefuseWhatTheyCannotDo(t *testing.T) {
	c, admin := relationRoutes(t)
	_, ids := seedFranchiseSeries(t, c.store, 2)
	var created SeriesRelationCreation
	admin.call(http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{"target_series_id": ids[1]}, http.StatusCreated, &created)
	relation := "/api/relations/" + strconv.FormatInt(created.ID, 10)

	for _, tc := range []struct {
		name, method, path string
		body               any
		status             int
		code, zh, en       string
	}{
		{"self", http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{"target_series_id": ids[0]}, http.StatusUnprocessableEntity, "relation_self", "系列不能和自己建立关联。", "A series cannot be related to itself."},
		{"missing target", http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{"target_series_id": 999999}, http.StatusNotFound, "series_not_found", "系列不存在。", "Series not found."},
		{"no target", http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{}, http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
		{"bad series", http.MethodPost, "/api/series/abc/relations", map[string]any{"target_series_id": ids[1]}, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"empty kind", http.MethodPut, relation, map[string]any{"relation_type": " "}, http.StatusBadRequest, "relation_type_required", "关联类型不能为空。", "The relation type cannot be empty."},
		{"bad relation", http.MethodDelete, "/api/relations/0", nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			answer := admin.refused(tc.method, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("%q / %q", answer.ZH, answer.EN)
			}
		})
	}
}

func TestFranchiseGraphsAnswerOneEdgeShape(t *testing.T) {
	c, admin := relationRoutes(t)
	libraryID, ids := seedFranchiseSeries(t, c.store, 4)
	admin.call(http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{"target_series_id": ids[1], "relation_type": "sequel"}, http.StatusCreated, nil)
	admin.call(http.MethodPost, seriesPath(ids[1], "/relations"), map[string]any{"target_series_id": ids[2], "relation_type": "spinoff"}, http.StatusCreated, nil)

	want := map[[2]int64]string{{ids[0], ids[1]}: "sequel", {ids[1], ids[2]}: "spinoff"}
	edgesOf := func(path string) map[[2]int64]FranchiseRelation {
		t.Helper()
		var edges []FranchiseRelation
		admin.call(http.MethodGet, path, nil, http.StatusOK, &edges)
		out := map[[2]int64]FranchiseRelation{}
		for _, edge := range edges {
			out[[2]int64{edge.SourceSeriesID, edge.TargetSeriesID}] = edge
		}
		return out
	}
	for _, path := range []string{seriesPath(ids[2], "/franchise"), "/api/libraries/" + strconv.FormatInt(libraryID, 10) + "/franchise"} {
		edges := edgesOf(path)
		if len(edges) != len(want) {
			t.Fatalf("%s: %+v", path, edges)
		}
		for pair, kind := range want {
			edge := edges[pair]
			if edge.RelationType != kind || edge.SourceSeriesName == "" || edge.TargetSeriesName == "" || edge.ID <= 0 {
				t.Fatalf("%s: edge %v = %+v", path, pair, edge)
			}
		}
	}

	if body := admin.call(http.MethodGet, seriesPath(ids[3], "/franchise"), nil, http.StatusOK, nil); strings.TrimSpace(string(body)) != "[]" {
		t.Fatalf("an isolated series' franchise answers %s, want []", body)
	}
}
