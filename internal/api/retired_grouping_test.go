package api

import (
	"errors"
	"strconv"
	"strings"
	"testing"

	"yomifolio/internal/database"
)

func TestRetiredGrouping(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)
	for _, route := range []struct{ method, path string }{
		{"POST", "/api/libraries/1/ai-grouping"},
		{"GET", "/api/ai-grouping/reviews"},
		{"POST", "/api/ai-grouping/reviews/1/apply"},
		{"POST", "/api/ai-grouping/reviews/1/reject"},
		{"PUT", "/api/ai-grouping/reviews/1/collections/1"},
		{"POST", "/api/ai-grouping/reviews/1/collections/1/apply"},
		{"POST", "/api/ai-grouping/reviews/1/collections/1/reject"},
	} {
		if r := admin.serve(route.method, route.path); r.Code != 404 {
			t.Errorf("%s %s returned %d, want 404", route.method, route.path, r.Code)
		}
	}
}

func TestRetiredGroupingHistory(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Library", "One", "01.cbz", 12)
	if _, err := store.(*database.SqlStore).DB().Exec("INSERT INTO ai_grouping_reviews(library_id,status) VALUES (?, 'pending')", lib.ID); err != nil {
		t.Fatal(err)
	}
	seed := taskSeed{Key: "ai_grouping_library_" + strconv.FormatInt(lib.ID, 10), Identity: libraryTask("ai_grouping", lib.ID, variantSole)}
	seedTask(t, c.taskEngine, seed)
	if _, err := trySeedTask(t, c.taskEngine, seed); !errors.Is(err, errSeededRunQueued) {
		t.Fatal(err)
	}
	after := restartController(t, c, store, root)
	if err := after.runtime.RecoverRuns(t.Context()); err != nil {
		t.Fatal(err)
	}
	admin := adminRoutesOf(t, after)
	var summary ReviewInboxSummary
	body := admin.call("GET", "/api/reviews/inbox/summary", 200, &summary)
	if summary.Counts.Total != 0 || strings.Contains(string(body), "ai_grouping") {
		t.Errorf("retired reviews included in %s", body)
	}
	runs := runsForKey(t, after, seed.Key)
	if len(runs) != 2 {
		t.Fatalf("history: %+v", runs)
	}
	for _, r := range runs {
		if r.Status != "interrupted" || r.Retryable || r.CanResume || r.CanCancel || r.CanPause {
			t.Errorf("still actionable: %+v", r)
		}
	}
	for _, action := range []string{"retry", "enable", "disable"} {
		admin.refused("POST", "/api/system/tasks/"+strconv.FormatInt(runs[0].TaskID, 10)+"/"+action, 409, "task_not_retryable")
	}
}
