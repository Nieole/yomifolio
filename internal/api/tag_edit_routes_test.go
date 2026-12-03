// Renaming, merging and deleting tags across the library, as the tag settings page does: through the
// full route table, signed in as an administrator.

package api

import (
	"net/http"
	"testing"
)

// taggedSeries saves tags on a fresh series and answers their IDs by name.
func taggedSeries(t *testing.T, tags ...string) (*apiFixture, *routeSession, map[string]int64) {
	t.Helper()
	c, admin, series := seriesEditRoutes(t)
	admin.call(http.MethodPut, "/api/series/info/"+itoa(series.ID), map[string]any{"tags": tags}, http.StatusOK, nil)
	var all []TagUsageView
	admin.call(http.MethodGet, "/api/tags/all", nil, http.StatusOK, &all)
	ids := map[string]int64{}
	for _, tag := range all {
		ids[tag.Name] = tag.ID
	}
	return c, admin, ids
}

func tagNames(t *testing.T, admin *routeSession) map[string]int64 {
	t.Helper()
	var all []TagUsageView
	admin.call(http.MethodGet, "/api/tags/all", nil, http.StatusOK, &all)
	names := map[string]int64{}
	for _, tag := range all {
		names[tag.Name] = tag.SeriesCount
	}
	return names
}

func TestRenamingATagAnswersItUnderItsNewName(t *testing.T) {
	_, admin, ids := taggedSeries(t, "Old")

	var renamed TagView
	admin.call(http.MethodPatch, "/api/tags/"+itoa(ids["Old"]), map[string]string{"name": "  New  "}, http.StatusOK, &renamed)
	if renamed != (TagView{ID: ids["Old"], Name: "New"}) {
		t.Fatalf("renamed=%+v", renamed)
	}
	if names := tagNames(t, admin); names["New"] != 1 || names["Old"] != 0 {
		t.Fatalf("tags after rename=%v", names)
	}
}

func TestRenamingATagIsRefusedForAnEmptyOrTakenName(t *testing.T) {
	_, admin, ids := taggedSeries(t, "Drama", "Comedy")
	admin.refused(http.MethodPatch, "/api/tags/"+itoa(ids["Drama"]), map[string]string{"name": "  "}, http.StatusBadRequest, "tag_name_required")
	taken := admin.refused(http.MethodPatch, "/api/tags/"+itoa(ids["Drama"]), map[string]string{"name": "Comedy"}, http.StatusConflict, "tag_name_taken")
	if taken.ZH == taken.EN || taken.ZH == "" {
		t.Fatalf("taken=%+v", taken)
	}
	admin.refused(http.MethodPatch, "/api/tags/0", map[string]string{"name": "x"}, http.StatusBadRequest, "invalid_id")
}

func TestMergingATagMovesItsSeriesToTheTarget(t *testing.T) {
	_, admin, ids := taggedSeries(t, "Source", "Target")

	var merged TagMerge
	admin.call(http.MethodPost, "/api/tags/"+itoa(ids["Source"])+"/merge", map[string]int64{"target_id": ids["Target"]}, http.StatusOK, &merged)
	if merged != (TagMerge{SourceID: ids["Source"], TargetID: ids["Target"]}) {
		t.Fatalf("merged=%+v", merged)
	}
	if names := tagNames(t, admin); len(names) != 1 || names["Target"] != 1 {
		t.Fatalf("tags after merge=%v", names)
	}
	admin.refused(http.MethodPost, "/api/tags/"+itoa(ids["Target"])+"/merge", map[string]int64{"target_id": 0}, http.StatusBadRequest, "invalid_body")
}

func TestDeletingATagTakesItOffEverySeries(t *testing.T) {
	_, admin, ids := taggedSeries(t, "Gone", "Kept")

	var deleted TagRef
	admin.call(http.MethodDelete, "/api/tags/"+itoa(ids["Gone"]), nil, http.StatusOK, &deleted)
	if deleted.ID != ids["Gone"] {
		t.Fatalf("deleted=%+v", deleted)
	}
	if names := tagNames(t, admin); len(names) != 1 || names["Kept"] != 1 {
		t.Fatalf("tags after delete=%v", names)
	}
}
