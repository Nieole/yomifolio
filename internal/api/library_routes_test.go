// Library administration through the real route table: what each route answers, and each refusal in
// both interface languages.

package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

// libraryAdmin signs an administrator in against the fixture's full route table.
func libraryAdmin(t *testing.T, c *apiFixture) *routeSession {
	t.Helper()
	mkTestUser(t, c.store, "library-admin", database.RoleAdmin)
	return newRouteServer(t, c).signIn("library-admin")
}

// adminRouter is the fixture's full route table served in process with an administrator signed in,
// so a test can hold or cancel a request's context and still read what the route answered.
type adminRouter struct {
	t       *testing.T
	router  chi.Router
	cookies []*http.Cookie
	csrf    string
}

func signedInRouter(t *testing.T, c *apiFixture) *adminRouter {
	t.Helper()
	mkTestUser(t, c.store, "router-admin", database.RoleAdmin)
	router := chi.NewRouter()
	c.SetupRoutes(router)
	login := httptest.NewRecorder()
	router.ServeHTTP(login, httptest.NewRequest(http.MethodPost, "/api/auth/login", strings.NewReader(`{"username":"router-admin","password":"password1"}`)))
	if login.Code != http.StatusOK {
		t.Fatalf("login: %d %s", login.Code, login.Body.String())
	}
	var session authSessionResponse
	if err := json.Unmarshal(login.Body.Bytes(), &session); err != nil {
		t.Fatal(err)
	}
	return &adminRouter{t: t, router: router, cookies: login.Result().Cookies(), csrf: session.CSRFToken}
}

// serve answers req as the signed-in administrator.
func (a *adminRouter) serve(req *http.Request) *httptest.ResponseRecorder {
	for _, cookie := range a.cookies {
		req.AddCookie(cookie)
	}
	req.Header.Set("X-CSRF-Token", a.csrf)
	rec := httptest.NewRecorder()
	a.router.ServeHTTP(rec, req)
	return rec
}

// send answers a request with an optional JSON body as the signed-in administrator.
func (a *adminRouter) send(method, path string, body []byte) *httptest.ResponseRecorder {
	return a.serve(httptest.NewRequest(method, path, bytes.NewReader(body)))
}

// protectLibrary records relocation protection for the library as an accepted relocation leaves it.
func protectLibrary(t *testing.T, store database.Store, libraryID int64) {
	t.Helper()
	if _, err := store.DB().Exec(`INSERT INTO library_relocation_protection (library_id,operation_id,plan_id,facts_digest,anomaly_count,scan_mode,scan_interval,scan_formats) VALUES (?,1,1,'accepted',1,'watch',60,'cbz')`, libraryID); err != nil {
		t.Fatal(err)
	}
}

func TestLibraryListAnswersNumericIDsAndRelocationProtection(t *testing.T) {
	c, store, _, root := newTestController(t)
	plain, _, _ := seedBookFixture(t, store, root, "Plain", "Series", "book.cbz", 1)
	protected, _, _ := seedBookFixture(t, store, root, "Protected", "Series", "book.cbz", 1)
	protectLibrary(t, store, protected.ID)
	admin := libraryAdmin(t, c)

	var listed []map[string]any
	admin.call(http.MethodGet, "/api/libraries", nil, http.StatusOK, &listed)
	if len(listed) != 2 {
		t.Fatalf("listed %d libraries: %+v", len(listed), listed)
	}
	for i, want := range []struct {
		lib       database.Library
		protected bool
	}{{plain, false}, {protected, true}} {
		got := listed[i]
		if got["id"] != float64(want.lib.ID) || got["name"] != want.lib.Name || got["path"] != want.lib.Path || got["relocation_protected"] != want.protected {
			t.Fatalf("library %d answered %+v, want %+v protected=%v", i, got, want.lib, want.protected)
		}
		if _, isText := got["created_at"].(string); !isText && got["created_at"] != nil {
			t.Fatalf("created_at is %#v, want a time or null", got["created_at"])
		}
	}
}

func TestLibraryCreateAnswersTheSavedLibraryAndItsInitialScan(t *testing.T) {
	c, store, _, _ := newTestController(t)
	admin := libraryAdmin(t, c)
	path := t.TempDir()

	var saved map[string]any
	admin.call(http.MethodPost, "/api/libraries", map[string]any{"name": "Managed", "path": path, "scan_mode": "none", "scan_formats": "cbz"}, http.StatusCreated, &saved)
	id, _ := saved["id"].(float64)
	if saved["name"] != "Managed" || saved["path"] != path || saved["saved"] != true || saved["refresh_requested"] != true || saved["watching"] != "disabled" {
		t.Fatalf("lost saved facts: %+v", saved)
	}
	if warnings, isList := saved["warnings"].([]any); !isList || len(warnings) != 0 {
		t.Fatalf("warnings = %#v, want an empty list", saved["warnings"])
	}
	scan, _ := saved["initial_scan"].(map[string]any)
	runID, _ := scan["run_id"].(float64)
	if scan["admitted"] != true || runID == 0 {
		t.Fatalf("initial scan admission = %+v", saved["initial_scan"])
	}
	if _, err := store.GetLibrary(context.Background(), int64(id)); err != nil {
		t.Fatalf("saved library %v: %v", id, err)
	}
	if snapshot, err := c.runtime.Engine.SnapshotOf(context.Background(), int64(runID)); err != nil || snapshot.Run.ID != int64(runID) {
		t.Fatalf("admission did not name the actual run: %+v %v", snapshot, err)
	}
}

func TestLibrarySaveRefusesInvalidSettingsFieldByField(t *testing.T) {
	c, store, _, root := newTestController(t)
	existing, _, _ := seedBookFixture(t, store, root, "Existing", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)

	issues := func(body map[string]any) []any {
		list, _ := body["issues"].([]any)
		return list
	}
	create := map[string]any{"name": "", "path": existing.Path, "scan_mode": "none", "scan_formats": "cbz"}
	answer := admin.refused(http.MethodPost, "/api/libraries", create, http.StatusUnprocessableEntity, "library_invalid")
	if answer.ZH == "" || answer.EN == "" || answer.ZH == answer.EN {
		t.Fatalf("refusal texts zh=%q en=%q", answer.ZH, answer.EN)
	}
	wantZH := []any{
		map[string]any{"field": "name", "message": "名称不能为空。"},
		map[string]any{"field": "path", "message": "这个目录已经被其他资源库使用。"},
	}
	if got := issues(answer.Body); !reflect.DeepEqual(got, wantZH) {
		t.Fatalf("zh-CN issues = %#v", got)
	}
	_, data := admin.do(http.MethodPost, "/api/libraries", "en-US", create)
	var english map[string]any
	if err := json.Unmarshal(data, &english); err != nil {
		t.Fatal(err)
	}
	wantEN := []any{
		map[string]any{"field": "name", "message": "Name cannot be empty."},
		map[string]any{"field": "path", "message": "This directory is already used by another library."},
	}
	if got := issues(english); !reflect.DeepEqual(got, wantEN) {
		t.Fatalf("en-US issues = %#v", got)
	}

	// An empty path is a missing field, not a root change that needs relocation.
	update := map[string]any{"name": "Existing", "path": "", "scan_mode": "none", "scan_formats": "cbz"}
	answer = admin.refused(http.MethodPut, fmt.Sprintf("/api/libraries/%d", existing.ID), update, http.StatusUnprocessableEntity, "library_invalid")
	if got := issues(answer.Body); !reflect.DeepEqual(got, []any{map[string]any{"field": "path", "message": "路径不能为空。"}}) {
		t.Fatalf("update issues = %#v", got)
	}
}

func TestLibrarySaveNamesTheWorkHoldingABusyLibrary(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Managed", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	release, err := c.runtime.Engine.AcquireLibraryRead(lib.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()

	moved := map[string]any{"name": "Moved", "path": t.TempDir(), "scan_mode": "none", "scan_formats": "cbz"}
	answer := admin.refused(http.MethodPut, fmt.Sprintf("/api/libraries/%d", lib.ID), moved, http.StatusServiceUnavailable, "library_unavailable")
	if answer.Header.Get("Retry-After") != "1" || answer.ZH != "资料库暂时不可用，请稍后重试。" || answer.EN != "The library is temporarily unavailable. Try again shortly." {
		t.Fatalf("busy answer: %+v zh=%q en=%q", answer.Header, answer.ZH, answer.EN)
	}
	conflicts, _ := answer.Body["conflicts"].([]any)
	if len(conflicts) != 1 || conflicts[0].(map[string]any)["reason"] != "wait_for_reads" {
		t.Fatalf("conflicts = %#v", answer.Body["conflicts"])
	}
}

func TestLibraryClosedForAnotherOperationAnswersNoConflicts(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Managed", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	reservation, err := c.runtime.Engine.ReserveLibrary(context.Background(), lib.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer reservation.Release()

	renamed := map[string]any{"name": "Renamed", "path": lib.Path, "scan_mode": "none", "scan_formats": "cbz"}
	answer := admin.refused(http.MethodPut, fmt.Sprintf("/api/libraries/%d", lib.ID), renamed, http.StatusServiceUnavailable, "library_unavailable")
	if conflicts, isList := answer.Body["conflicts"].([]any); !isList || len(conflicts) != 0 {
		t.Fatalf("conflicts = %#v, want an empty list", answer.Body["conflicts"])
	}
}

func TestLibraryScanAndCleanupAnswerTheRunTheyStarted(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Managed", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)

	var scan map[string]any
	admin.call(http.MethodPost, fmt.Sprintf("/api/libraries/%d/scan", lib.ID), nil, http.StatusAccepted, &scan)
	if runID, _ := scan["run_id"].(float64); runID == 0 || scan["outcome"] != "started" {
		t.Fatalf("scan answered %+v", scan)
	}
	var cleanup map[string]any
	admin.call(http.MethodPost, fmt.Sprintf("/api/libraries/%d/cleanup", lib.ID), nil, http.StatusAccepted, &cleanup)
	if runID, _ := cleanup["run_id"].(float64); runID == 0 || runID == scan["run_id"] {
		t.Fatalf("cleanup answered %+v after scan %+v", cleanup, scan)
	}

	missing := admin.refused(http.MethodPost, "/api/libraries/999/scan", nil, http.StatusNotFound, "library_not_found")
	if missing.ZH != "资料库不存在。" || missing.EN != "Library not found." {
		t.Fatalf("missing library texts zh=%q en=%q", missing.ZH, missing.EN)
	}

	protectLibrary(t, store, lib.ID)
	protected := admin.refused(http.MethodPost, fmt.Sprintf("/api/libraries/%d/cleanup", lib.ID), nil, http.StatusConflict, "relocation_protected")
	if protected.ZH == "" || protected.EN == "" {
		t.Fatalf("protected cleanup texts zh=%q en=%q", protected.ZH, protected.EN)
	}
}

func TestLibrarySaveRefusesRootChangesThatNeedRelocation(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Managed", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	path := fmt.Sprintf("/api/libraries/%d", lib.ID)

	moved := map[string]any{"name": "Moved", "path": t.TempDir(), "scan_mode": "none", "scan_formats": "cbz"}
	required := admin.refused(http.MethodPut, path, moved, http.StatusConflict, "relocation_required")
	if required.ZH != "这个资料库已有记录，改根路径要走迁移，才能保留现有记录。" || required.EN != "This library has records. Change its root through relocation to keep them." {
		t.Fatalf("relocation texts zh=%q en=%q", required.ZH, required.EN)
	}

	protectLibrary(t, store, lib.ID)
	watched := map[string]any{"name": "Managed", "path": lib.Path, "scan_mode": "watch", "scan_formats": "cbz"}
	protected := admin.refused(http.MethodPut, path, watched, http.StatusConflict, "relocation_protected")
	if protected.ZH != "这个资料库处于迁移保护中，保留着缺失的记录；要恢复自动处理，请先显式恢复。" {
		t.Fatalf("protected text zh=%q", protected.ZH)
	}

	admin.refused(http.MethodPut, "/api/libraries/999", watched, http.StatusNotFound, "library_not_found")
}

// Only a missing library answers library_not_found: another lookup that finds no row, under the same
// routes, is an unexpected failure and answers internal.
func TestOnlyAMissingLibraryAnswersLibraryNotFound(t *testing.T) {
	for name, table := range map[string]refusalTable{"library": libraryRefusals, "library deletion": libraryDeleteRefusals, "external library": externalRefusals} {
		t.Run(name, func(t *testing.T) {
			var failure error
			server := newProbeServer(t, func(r chi.Router) {
				jsonRoute(r, http.MethodGet, "/api/probe/library", http.StatusOK, table, func(*http.Request) (probeView, error) {
					return probeView{}, failure
				})
			})
			admin := server.signIn("admin")

			failure = fmt.Errorf("load the library: %w", database.ErrLibraryNotFound)
			admin.refused(http.MethodGet, "/api/probe/library", nil, http.StatusNotFound, "library_not_found")
			failure = fmt.Errorf("load the series: %w", sql.ErrNoRows)
			admin.refused(http.MethodGet, "/api/probe/library", nil, http.StatusInternalServerError, "internal")
		})
	}
}
