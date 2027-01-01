// The task center's routes as the browser reads them: through the full route table, signed in as an
// administrator. Views, success statuses and refusals (code, both languages) of the runs family.

package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

// adminRoutes answers requests through the fixture's full route table (Host.SetupRoutes) with an
// administrator signed in, into a recorder.
type adminRoutes struct {
	t       testing.TB
	router  http.Handler
	cookies []*http.Cookie
	csrf    string
}

// signedInAdmins keeps one signed-in administrator per fixture, so a test may ask for it again.
var signedInAdmins sync.Map // *apiFixture -> *adminRoutes

// adminRoutesOf signs an administrator ("operator", created unless the store already has it) in
// against the fixture's route table, built on the first call; later calls in the same test return
// the same session.
func adminRoutesOf(t *testing.T, c *apiFixture) *adminRoutes {
	t.Helper()
	if signedIn, ok := signedInAdmins.Load(c); ok {
		return signedIn.(*adminRoutes)
	}
	if _, err := c.store.GetUserByUsername(t.Context(), "operator"); err != nil {
		mkTestUser(t, c.store, "operator", database.RoleAdmin)
	}
	router := chi.NewRouter()
	c.SetupRoutes(router)
	a := &adminRoutes{t: t, router: router}
	login := a.do(http.MethodPost, "/api/auth/login", "", `{"username":"operator","password":"password1"}`)
	if login.Code != http.StatusOK {
		t.Fatalf("operator login: %d %s", login.Code, login.Body)
	}
	var auth struct {
		CSRF string `json:"csrf_token"`
	}
	_ = json.Unmarshal(login.Body.Bytes(), &auth)
	a.cookies, a.csrf = login.Result().Cookies(), auth.CSRF
	signedInAdmins.Store(c, a)
	t.Cleanup(func() { signedInAdmins.Delete(c) })
	return a
}

// do answers one request in the interface language locale ("" sends none) with an optional JSON body.
func (a *adminRoutes) do(method, path, locale, body string) *httptest.ResponseRecorder {
	a.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if locale != "" {
		req.Header.Set("X-App-Locale", locale)
	}
	for _, cookie := range a.cookies {
		req.AddCookie(cookie)
	}
	if a.csrf != "" {
		req.Header.Set("X-CSRF-Token", a.csrf)
	}
	rec := httptest.NewRecorder()
	a.router.ServeHTTP(rec, req)
	return rec
}

// serve answers one request without a body.
func (a *adminRoutes) serve(method, path string) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(method, path, "", "")
}

// call answers one request, asserts its status and decodes its JSON body into out when out is non-nil.
func (a *adminRoutes) call(method, path string, want int, out any) []byte {
	a.t.Helper()
	rec := a.serve(method, path)
	if rec.Code != want {
		a.t.Fatalf("%s %s: %d want %d %s", method, path, rec.Code, want, rec.Body)
	}
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			a.t.Fatalf("%s %s: %v %s", method, path, err, rec.Body)
		}
	}
	return rec.Body.Bytes()
}

// refused asks once per interface language, asserts both answers carry status and code, and returns
// the zh-CN and en-US messages.
func (a *adminRoutes) refused(method, path string, status int, code string) (zh, en string) {
	a.t.Helper()
	for _, locale := range []string{"zh-CN", "en-US"} {
		rec := a.do(method, path, locale, "")
		var answer struct {
			Code  string `json:"code"`
			Error string `json:"error"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil || rec.Code != status || answer.Code != code {
			a.t.Fatalf("%s %s (%s): %d %s want %d code %q", method, path, locale, rec.Code, rec.Body, status, code)
		}
		if locale == "zh-CN" {
			zh = answer.Error
		} else {
			en = answer.Error
		}
	}
	return zh, en
}

// serveRunsFamily answers one request through the runs family's routes alone, for rigs that
// assemble a task engine without the rest of the host.
func serveRunsFamily(runs *runsHTTP, method, path string) *httptest.ResponseRecorder {
	r := chi.NewRouter()
	r.Route("/api", runs.mountRuns)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	return rec
}

func TestTaskCenterListsAreArraysWhenNothingRan(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)

	for _, path := range []string{"/api/system/tasks", "/api/system/tasks/summary"} {
		if body := admin.call(http.MethodGet, path, http.StatusOK, nil); string(body) != "[]\n" {
			t.Errorf("%s answered %s, want []", path, body)
		}
	}
	var live map[string]any
	admin.call(http.MethodGet, "/api/system/tasks/live", http.StatusOK, &live)
	if runs, ok := live["runs"].([]any); !ok || len(runs) != 0 {
		t.Errorf("live frame %v, want runs []", live)
	}
}

func TestRunRoutesRefuseARunThatDoesNotExist(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)

	for _, route := range []struct{ method, path string }{
		{http.MethodPost, "/api/system/runs/4242/pause"},
		{http.MethodPost, "/api/system/runs/4242/resume"},
		{http.MethodPost, "/api/system/runs/4242/cancel"},
		{http.MethodGet, "/api/system/runs/4242"},
		{http.MethodGet, "/api/system/runs/4242/events"},
		{http.MethodGet, "/api/system/runs/4242/samples"},
	} {
		zh, en := admin.refused(route.method, route.path, http.StatusNotFound, "run_not_found")
		if zh != "这次运行不存在。" || en != "Run not found." {
			t.Errorf("%s %s: %q / %q", route.method, route.path, zh, en)
		}
		admin.refused(route.method, strings.Replace(route.path, "4242", "abc", 1), http.StatusBadRequest, "invalid_id")
		admin.refused(route.method, strings.Replace(route.path, "4242", "0", 1), http.StatusBadRequest, "invalid_id")
	}
}

func TestTaskRoutesRefuseATaskThatDoesNotExist(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)

	for _, action := range []string{"retry", "disable", "enable"} {
		zh, en := admin.refused(http.MethodPost, "/api/system/tasks/424242/"+action, http.StatusNotFound, "task_not_found")
		if zh != "任务不存在。" || en != "Task not found." {
			t.Errorf("%s: %q / %q", action, zh, en)
		}
		admin.refused(http.MethodPost, "/api/system/tasks/scan_series_5/"+action, http.StatusBadRequest, "invalid_id")
	}
}

func TestRunControlsAnswerTheRunTheyActedOn(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)
	seedTask(t, c.taskEngine, taskSeed{Key: "rebuild_index", Identity: systemTask("rebuild_index", variantSole), Total: 1, CanCancel: true, CanPause: true})
	runID := currentTask(t, c.taskEngine, "rebuild_index").RunID
	path := "/api/system/runs/" + strconv.FormatInt(runID, 10)

	zh, en := admin.refused(http.MethodPost, path+"/resume", http.StatusConflict, "run_not_paused")
	if zh != "这次运行没有暂停。" || en != "The run is not paused." {
		t.Errorf("resume a running run: %q / %q", zh, en)
	}
	for _, action := range []string{"pause", "resume", "cancel"} {
		var answer RunControl
		admin.call(http.MethodPost, path+"/"+action, http.StatusOK, &answer)
		if answer.RunID != runID {
			t.Errorf("%s answered %+v, want run %d", action, answer, runID)
		}
	}
}

func TestDisablingATaskAnswersItsAutomaticLaunchState(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)
	seedTask(t, c.taskEngine, taskSeed{Key: "scan_library_1", Identity: libraryTask("scan_library", 1, variantSole), Total: 1, Terminal: "failed"})
	taskID := taskIDForKey(t, c.taskEngine, "scan_library_1")
	path := "/api/system/tasks/" + strconv.FormatInt(taskID, 10)

	var disabled, enabled TaskAutoLaunch
	admin.call(http.MethodPost, path+"/disable", http.StatusOK, &disabled)
	admin.call(http.MethodPost, path+"/enable", http.StatusOK, &enabled)
	if disabled != (TaskAutoLaunch{TaskID: taskID, Disabled: true}) || enabled != (TaskAutoLaunch{TaskID: taskID}) {
		t.Fatalf("disable %+v enable %+v", disabled, enabled)
	}
}

func TestRetryQueuesTheTaskOrSaysWhyItCannot(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)

	// Running for the first time: nothing finished yet to run again.
	seedTask(t, c.taskEngine, taskSeed{Key: "scan_series_5", Identity: seriesTask("scan_series", 5, variantSole), Total: 1})
	running := strconv.FormatInt(taskIDForKey(t, c.taskEngine, "scan_series_5"), 10)
	zh, en := admin.refused(http.MethodPost, "/api/system/tasks/"+running+"/retry", http.StatusNotFound, "no_retryable_run")
	if zh != "这个任务还没有跑完过的运行，没有可以重试的。" || en != "This task has no finished run to retry." {
		t.Errorf("no finished run: %q / %q", zh, en)
	}

	// A type nobody can launch again.
	seedTask(t, c.taskEngine, taskSeed{Key: "mystery", Identity: systemTask("mystery", variantSole), Total: 1, Terminal: "failed"})
	mystery := strconv.FormatInt(taskIDForKey(t, c.taskEngine, "mystery"), 10)
	zh, en = admin.refused(http.MethodPost, "/api/system/tasks/"+mystery+"/retry", http.StatusConflict, "task_not_retryable")
	if zh != "这类任务不能重试。" || en != "This task cannot be retried." {
		t.Errorf("not retryable: %q / %q", zh, en)
	}

	// A finished run is launched again: the retry is queued behind the running one.
	seedTask(t, c.taskEngine, taskSeed{Key: "scan_series_7", Identity: seriesTask("scan_series", 7, variantSole), Total: 1, Terminal: "failed"})
	finished := taskIDForKey(t, c.taskEngine, "scan_series_7")
	var queued TaskRetry
	admin.call(http.MethodPost, "/api/system/tasks/"+strconv.FormatInt(finished, 10)+"/retry", http.StatusAccepted, &queued)
	if queued.TaskID != finished {
		t.Fatalf("retry answered %+v, want task %d", queued, finished)
	}
}

func TestBulkControlsAndClearingAnswerTheirCounts(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)
	seedTask(t, c.taskEngine, taskSeed{Key: "scan_library_1", Identity: libraryTask("scan_library", 1, variantSole), Total: 10, CanPause: true})
	seedTask(t, c.taskEngine, taskSeed{Key: "rebuild_index", Identity: systemTask("rebuild_index", variantSole), Total: 1, Terminal: "completed"})

	if body := admin.call(http.MethodPost, "/api/system/tasks/pause-all", http.StatusOK, nil); string(body) != `{"paused":1}`+"\n" {
		t.Errorf("pause-all %s", body)
	}
	if body := admin.call(http.MethodPost, "/api/system/tasks/resume-all", http.StatusOK, nil); string(body) != `{"resumed":1}`+"\n" {
		t.Errorf("resume-all %s", body)
	}
	if body := admin.call(http.MethodDelete, "/api/system/tasks?status=completed", http.StatusOK, nil); string(body) != `{"removed":1}`+"\n" {
		t.Errorf("clear %s", body)
	}
}

func TestRunLinkKeepsOriginalAttempt(t *testing.T) {
	c, _, _, _ := newTestController(t)
	admin := adminRoutesOf(t, c)
	seed := taskSeed{Key: "scan_library_1", Identity: libraryTask("scan_library", 1, variantSole), Total: 1, Terminal: "failed"}
	seedTask(t, c.taskEngine, seed)
	var runs []RunSnapshot
	admin.call(http.MethodGet, "/api/system/tasks", http.StatusOK, &runs)
	first := runs[0]
	seed.Terminal = "completed"
	seedTask(t, c.taskEngine, seed)
	var got RunSnapshot
	admin.call(http.MethodGet, "/api/system/runs/"+strconv.FormatInt(first.RunID, 10), http.StatusOK, &got)
	if got.RunID != first.RunID || got.TaskID != first.TaskID || got.Status != "failed" {
		t.Fatalf("lost original failure: %+v", got)
	}
}
