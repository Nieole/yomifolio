// Relocation and restoration through the real route table: what each route answers, and each
// refusal in both interface languages.

package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

// refusedInBothLanguages asserts a refusal names its failure in zh-CN and in en-US, in different words.
func refusedInBothLanguages(t *testing.T, answer refusalAnswer) {
	t.Helper()
	if answer.ZH == "" || answer.EN == "" || answer.ZH == answer.EN {
		t.Fatalf("refusal texts zh=%q en=%q", answer.ZH, answer.EN)
	}
}

func TestRelocationRoutesRefuseWhatTheyCannotFind(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Library", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)

	for _, path := range []string{
		"/api/relocation-plans/999",
		"/api/relocation-plans/999/details",
		"/api/relocation-operations/999",
		fmt.Sprintf("/api/libraries/%d/relocation-plans/latest", lib.ID),
	} {
		refusedInBothLanguages(t, admin.refused(http.MethodGet, path, nil, http.StatusNotFound, "relocation_not_found"))
	}
	refusedInBothLanguages(t, admin.refused(http.MethodPost, "/api/libraries/999/relocation-plans", map[string]string{"target_root": t.TempDir()}, http.StatusNotFound, "relocation_not_found"))
}

func TestRelocationRoutesRefuseMalformedRequests(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Library", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	plans := fmt.Sprintf("/api/libraries/%d/relocation-plans", lib.ID)

	refusedInBothLanguages(t, admin.refused(http.MethodPost, plans, map[string]string{"source_root": lib.Path}, http.StatusBadRequest, "relocation_target_required"))
	admin.refused(http.MethodPost, plans, "{", http.StatusBadRequest, "invalid_body")
	admin.refused(http.MethodGet, "/api/relocation-plans/0", nil, http.StatusBadRequest, "invalid_id")

	plan := startRelocationPreview(t, c, lib.ID, t.TempDir())
	for _, query := range []string{"kind=bogus", "offset=first", "limit=all"} {
		admin.refused(http.MethodGet, fmt.Sprintf("/api/relocation-plans/%d/details?%s", plan.ID, query), nil, http.StatusBadRequest, "invalid_query")
	}
}

func TestRelocationConfirmationRefusesUnacceptedAnomaliesAndRestorationChecks(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Library", "Series", "missing.cbz", 1)
	admin := libraryAdmin(t, c)
	plan := startRelocationPreview(t, c, lib.ID, t.TempDir())
	if plan.AnomalyCount == 0 {
		t.Fatalf("fixture plan has no anomaly: %+v", plan)
	}

	commit := fmt.Sprintf("/api/relocation-plans/%d/commit", plan.ID)
	refusedInBothLanguages(t, admin.refused(http.MethodPost, commit, map[string]bool{}, http.StatusConflict, "relocation_anomalies_require_confirmation"))

	acceptRelocationAnomalies(t, c, plan.ID)
	check := startRestorationCheck(t, c, lib.ID)
	refusedInBothLanguages(t, admin.refused(http.MethodPost, fmt.Sprintf("/api/relocation-plans/%d/commit", check.ID), map[string]bool{"accept_anomalies": true}, http.StatusConflict, "relocation_plan_not_ready"))
}

func TestRelocationCheckRefusesWhileAnotherIsQueued(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Library", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	admin.call(http.MethodPost, "/api/system/tasks/pause-all", nil, http.StatusOK, nil)
	plans := fmt.Sprintf("/api/libraries/%d/relocation-plans", lib.ID)
	target := map[string]string{"target_root": t.TempDir()}

	admin.call(http.MethodPost, plans, target, http.StatusAccepted, nil)
	refusedInBothLanguages(t, admin.refused(http.MethodPost, plans, target, http.StatusConflict, "relocation_check_queued"))
}

func TestRestorationRoutesRefuseUnprotectedLibrariesAndOtherLibrariesChecks(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Library", "Series", "book.cbz", 1)
	other, _, _ := seedBookFixture(t, store, root, "Other", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)

	refusedInBothLanguages(t, admin.refused(http.MethodPost, fmt.Sprintf("/api/libraries/%d/relocation-restoration/checks", lib.ID), nil, http.StatusConflict, "relocation_plan_not_ready"))

	foreign := startRelocationPreview(t, c, other.ID, t.TempDir())
	release := map[string]any{"plan_id": foreign.ID, "confirm_release": true, "accept_loss_risk": true, "scan_mode": "none", "scan_interval": 60, "scan_formats": "cbz"}
	refusedInBothLanguages(t, admin.refused(http.MethodPost, fmt.Sprintf("/api/libraries/%d/relocation-restoration/release", lib.ID), release, http.StatusNotFound, "restoration_check_not_found"))
}

func TestRelocationRestorationAnswersTheProtectionWithoutItsFactsDigest(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Library", "Series", "missing.cbz", 1)
	admin := libraryAdmin(t, c)
	restoration := fmt.Sprintf("/api/libraries/%d/relocation-restoration", lib.ID)

	var unprotected map[string]any
	admin.call(http.MethodGet, restoration, nil, http.StatusOK, &unprotected)
	if unprotected["protection"] != nil || unprotected["accepted"] != nil || unprotected["check"] != nil {
		t.Fatalf("unprotected library answered %+v", unprotected)
	}

	op := acceptRelocationAnomalies(t, c, startRelocationPreview(t, c, lib.ID, t.TempDir()).ID)
	var state map[string]any
	admin.call(http.MethodGet, restoration, nil, http.StatusOK, &state)
	protection, _ := state["protection"].(map[string]any)
	if protection["operation_id"] != float64(op.ID) || protection["library_id"] != float64(lib.ID) || protection["anomaly_count"] != float64(1) || protection["scan_mode"] != "none" {
		t.Fatalf("protection answered %+v", state["protection"])
	}
	if _, leaked := protection["facts_digest"]; leaked {
		t.Fatalf("protection leaks its facts digest: %+v", protection)
	}
	accepted, _ := state["accepted"].(map[string]any)
	if accepted["id"] != float64(op.PlanID) || state["check"] != nil {
		t.Fatalf("restoration state %+v", state)
	}
	if plan, _ := accepted["protection"].(map[string]any); plan == nil || plan["operation_id"] != float64(op.ID) {
		t.Fatalf("accepted plan does not carry the protection: %+v", accepted)
	} else if _, leaked := plan["facts_digest"]; leaked {
		t.Fatalf("plan protection leaks its facts digest: %+v", plan)
	}
}

// asAdmin answers one request with an optional JSON body through the fixture's full route table, as
// the fixture's signed-in administrator.
func asAdmin(t *testing.T, c *apiFixture, method, path string, body []byte) *httptest.ResponseRecorder {
	t.Helper()
	return adminRoutesOf(t, c).do(method, path, "", string(body))
}
