// The settings page's KOReader routes through Host.SetupRoutes: the sync settings saved over the
// version they were read at, the device accounts, the diagnostics and the related runs.

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"yomifolio/internal/database"
)

// koreaderAdmin is the settings page's KOReader section in one administrator session.
type koreaderAdmin struct {
	*routeSession
	c *apiFixture
}

func openKOReaderAdmin(t *testing.T) koreaderAdmin {
	t.Helper()
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	return koreaderAdmin{routeSession: newRouteServer(t, c).signIn("admin"), c: c}
}

// read reads the KOReader settings and the version a save of them names in If-Match.
func (a koreaderAdmin) read() (KOReaderSystemResponse, string) {
	a.t.Helper()
	resp, body := a.do(http.MethodGet, "/api/system/koreader", "", nil)
	if resp.StatusCode != http.StatusOK {
		a.t.Fatalf("read KOReader settings: %d %s", resp.StatusCode, body)
	}
	var view KOReaderSystemResponse
	decodeJSON(a.t, body, &view)
	return view, resp.Header.Get("ETag")
}

func TestKOReaderSettingsSaveOverTheVersionTheyWereReadAt(t *testing.T) {
	admin := openKOReaderAdmin(t)
	view, version := admin.read()
	if version == "" || view.BasePath != "/koreader" {
		t.Fatalf("read %+v at version %q", view, version)
	}
	form := map[string]any{"enabled": true, "base_path": "/sync", "allow_registration": false, "match_mode": "file_path", "path_ignore_extension": true}

	admin.refused(http.MethodPost, "/api/system/koreader", form, http.StatusPreconditionRequired, "version_required")

	resp, body := admin.with("If-Match", version).do(http.MethodPost, "/api/system/koreader", "", form)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("save: %d %s", resp.StatusCode, body)
	}
	var saved KOReaderSystemResponse
	decodeJSON(t, body, &saved)
	if !saved.Enabled || saved.BasePath != "/sync" || saved.MatchMode != "file_path" || !saved.PathIgnoreExtension {
		t.Fatalf("save answered %+v", saved)
	}
	next := resp.Header.Get("ETag")
	if next == "" || next == version {
		t.Fatalf("a save answers the version it wrote as the ETag, got %q after %q", next, version)
	}
	if _, current := admin.read(); current != next {
		t.Fatalf("read version %q after the save answered %q", current, next)
	}

	stale := admin.with("If-Match", version).refused(http.MethodPost, "/api/system/koreader", form, http.StatusConflict, "version_changed")
	if stale.ZH == "" || stale.EN == "" {
		t.Fatalf("version changed reads %q / %q", stale.ZH, stale.EN)
	}
}

func TestKOReaderSettingsRefusedByValidationNameTheFieldsInTheInterfaceLanguage(t *testing.T) {
	admin := openKOReaderAdmin(t)
	_, version := admin.read()
	form := map[string]any{"enabled": true, "base_path": "relative", "match_mode": "bogus"}

	answer := admin.with("If-Match", version).refused(http.MethodPost, "/api/system/koreader", form, http.StatusUnprocessableEntity, "config_invalid")
	if answer.ZH != "设置没有通过校验，请按字段提示修改。" || answer.EN != "The settings did not pass validation; correct the fields marked." {
		t.Fatalf("config_invalid reads %q / %q", answer.ZH, answer.EN)
	}
	issues := map[string]string{}
	for _, raw := range answer.Body["validation"].(map[string]any)["issues"].([]any) {
		issue := raw.(map[string]any)
		issues[issue["field"].(string)] = issue["message"].(string)
	}
	if issues["koreader.base_path"] != "同步路径必须以 / 开头。" || issues["koreader.match_mode"] != "匹配模式必须是 binary_hash 或 file_path。" {
		t.Fatalf("zh-CN field issues %v", issues)
	}
	resp, body := admin.with("If-Match", version).do(http.MethodPost, "/api/system/koreader", "en-US", form)
	var english struct {
		Validation struct {
			Issues []struct{ Field, Message string } `json:"issues"`
		} `json:"validation"`
	}
	decodeJSON(t, body, &english)
	if resp.StatusCode != http.StatusUnprocessableEntity || len(english.Validation.Issues) != 2 || english.Validation.Issues[0].Message != "The sync path must start with /." {
		t.Fatalf("en-US field issues %d %s", resp.StatusCode, body)
	}
}

func decodeJSON(t *testing.T, body []byte, out any) {
	t.Helper()
	if err := json.Unmarshal(body, out); err != nil {
		t.Fatalf("decode %s: %v", body, err)
	}
}

func TestKOReaderAccountsAreCreatedRotatedToggledAndDeleted(t *testing.T) {
	admin := openKOReaderAdmin(t)

	var none []KOReaderAccountResponse
	if body := admin.call(http.MethodGet, "/api/system/koreader/accounts", nil, http.StatusOK, &none); string(body) != "[]\n" {
		t.Fatalf("no accounts answered %s", body)
	}
	var created KOReaderAccountResponse
	admin.call(http.MethodPost, "/api/system/koreader/accounts", map[string]string{"username": " reader "}, http.StatusCreated, &created)
	if created.ID <= 0 || created.Username != "reader" || created.SyncKey == "" || !created.Enabled {
		t.Fatalf("created %+v", created)
	}

	var toggled KOReaderAccountResponse
	admin.call(http.MethodPost, fmt.Sprintf("/api/system/koreader/accounts/%d/toggle", created.ID), map[string]bool{"enabled": false}, http.StatusOK, &toggled)
	if toggled.ID != created.ID || toggled.Enabled {
		t.Fatalf("toggled %+v", toggled)
	}
	var rotated KOReaderAccountResponse
	admin.call(http.MethodPost, fmt.Sprintf("/api/system/koreader/accounts/%d/rotate-key", created.ID), nil, http.StatusOK, &rotated)
	if rotated.SyncKey == "" || rotated.SyncKey == created.SyncKey {
		t.Fatalf("rotated %+v after %+v", rotated, created)
	}
	var listed []KOReaderAccountResponse
	admin.call(http.MethodGet, "/api/system/koreader/accounts", nil, http.StatusOK, &listed)
	if len(listed) != 1 || listed[0].SyncKey != rotated.SyncKey || listed[0].Enabled {
		t.Fatalf("listed %+v", listed)
	}
	if listed[0].LatestError != nil {
		t.Fatalf("the administrator's own changes read as a sync error: %+v", listed[0])
	}

	var deleted struct{ Message string }
	admin.call(http.MethodDelete, fmt.Sprintf("/api/system/koreader/accounts/%d", created.ID), nil, http.StatusOK, &deleted)
	if deleted.Message != "KOReader 账号已删除" {
		t.Fatalf("deleted %+v", deleted)
	}
	if body := admin.call(http.MethodGet, "/api/system/koreader/accounts", nil, http.StatusOK, nil); string(body) != "[]\n" {
		t.Fatalf("after deleting the last account: %s", body)
	}
}

func TestKOReaderAccountRefusalsReadInTheInterfaceLanguage(t *testing.T) {
	admin := openKOReaderAdmin(t)
	admin.call(http.MethodPost, "/api/system/koreader/accounts", map[string]string{"username": "reader"}, http.StatusCreated, nil)

	for _, tc := range []struct {
		name, method, path string
		body               any
		status             int
		code, zh, en       string
	}{
		{name: "blank username", method: http.MethodPost, path: "/api/system/koreader/accounts", body: map[string]string{"username": "  "}, status: http.StatusUnprocessableEntity, code: "koreader_username_required", zh: "用户名不能为空。", en: "Username cannot be empty."},
		{name: "taken username", method: http.MethodPost, path: "/api/system/koreader/accounts", body: map[string]string{"username": "reader"}, status: http.StatusConflict, code: "koreader_username_taken", zh: "KOReader 用户名已存在", en: "KOReader username already exists"},
		{name: "rotate a missing account", method: http.MethodPost, path: "/api/system/koreader/accounts/999/rotate-key", status: http.StatusNotFound, code: "koreader_account_not_found", zh: "KOReader 账号不存在。", en: "KOReader account not found."},
		{name: "toggle a missing account", method: http.MethodPost, path: "/api/system/koreader/accounts/999/toggle", body: map[string]bool{"enabled": true}, status: http.StatusNotFound, code: "koreader_account_not_found", zh: "KOReader 账号不存在。", en: "KOReader account not found."},
		{name: "delete a missing account", method: http.MethodDelete, path: "/api/system/koreader/accounts/999", status: http.StatusNotFound, code: "koreader_account_not_found", zh: "KOReader 账号不存在。", en: "KOReader account not found."},
		{name: "reset missing progress", method: http.MethodDelete, path: "/api/system/koreader/progress/999", status: http.StatusNotFound, code: "koreader_progress_not_found", zh: "这条 KOReader 进度记录不存在。", en: "KOReader progress record not found."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			session := *admin.routeSession
			session.t = t
			answer := session.refused(tc.method, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("%s reads %q / %q", tc.code, answer.ZH, answer.EN)
			}
		})
	}
	admin.refused(http.MethodPost, "/api/system/koreader/accounts", "{", http.StatusBadRequest, "invalid_body")
	admin.refused(http.MethodPost, "/api/system/koreader/accounts/0/toggle", map[string]bool{"enabled": true}, http.StatusBadRequest, "invalid_id")
	admin.refused(http.MethodDelete, "/api/system/koreader/progress/abc", nil, http.StatusBadRequest, "invalid_id")
}

func TestKOReaderRunsAnswerTheNoticeThePageShows(t *testing.T) {
	cases := []struct{ path, zh, en string }{
		{"/api/system/koreader/rebuild-hashes", "KOReader 索引重建已启动", "KOReader index rebuild started"},
		{"/api/system/koreader/apply-matching", "KOReader 匹配规则应用任务已启动", "KOReader match-rule apply task started"},
		{"/api/system/koreader/reconcile", "未匹配同步记录重关联已启动", "Reconcile of unmatched sync records started"},
	}
	for _, tc := range cases {
		t.Run(tc.path, func(t *testing.T) {
			admin := openKOReaderAdmin(t)
			for locale, want := range map[string]string{"zh-CN": tc.zh, "en-US": tc.en} {
				resp, body := admin.do(http.MethodPost, tc.path, locale, nil)
				var notice MaintenanceNotice
				if err := json.Unmarshal(body, &notice); err != nil || resp.StatusCode != http.StatusAccepted || notice.Message != want {
					t.Errorf("%s: %d %s, want 202 with %q", locale, resp.StatusCode, body, want)
				}
			}
		})
	}
}

// What has not happened yet answers null rather than being left out: an account never used, no sync
// failure, a device whose records name no sync time, a conflict without a progress record or a book.
func TestKOReaderViewsAnswerWhatHasNotHappenedAsNull(t *testing.T) {
	admin := openKOReaderAdmin(t)
	admin.call(http.MethodPost, "/api/system/koreader/accounts", map[string]string{"username": "reader"}, http.StatusCreated, nil)

	var settings map[string]any
	decodeJSON(t, admin.call(http.MethodGet, "/api/system/koreader", nil, http.StatusOK, nil), &settings)
	assertNull(t, "settings", settings, "latest_error")
	var accounts []map[string]any
	decodeJSON(t, admin.call(http.MethodGet, "/api/system/koreader/accounts", nil, http.StatusOK, nil), &accounts)
	if len(accounts) != 1 {
		t.Fatalf("accounts %v", accounts)
	}
	assertNull(t, "account", accounts[0], "last_used_at", "latest_error")

	db := admin.c.store.(*database.SqlStore).DB()
	if _, err := db.ExecContext(context.Background(), `INSERT INTO koreader_progress (username, document, progress, percentage, device, device_id, book_id) VALUES ('reader', 'docA', '1', 0.5, 'Kobo', 'dev-a', NULL)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(context.Background(), `INSERT INTO koreader_sync_events (direction, username, document, status, message) VALUES ('push', 'reader', 'docB', 'auth_failed', 'bad key')`); err != nil {
		t.Fatal(err)
	}
	var diagnostics struct {
		Devices   []map[string]any `json:"devices"`
		Conflicts []map[string]any `json:"conflicts"`
	}
	decodeJSON(t, admin.call(http.MethodGet, "/api/system/koreader/devices", nil, http.StatusOK, nil), &diagnostics)
	if len(diagnostics.Devices) == 0 {
		t.Fatalf("diagnostics %+v", diagnostics)
	}
	for _, device := range diagnostics.Devices {
		for _, key := range []string{"latest_sync_at", "latest_error"} {
			if _, present := device[key]; !present {
				t.Errorf("device leaves out %s: %v", key, device)
			}
		}
	}
	var event map[string]any
	for _, conflict := range diagnostics.Conflicts {
		if conflict["document"] == "docB" {
			event = conflict
		}
	}
	if event == nil {
		t.Fatalf("no conflict for the failed sync: %+v", diagnostics.Conflicts)
	}
	assertNull(t, "conflict", event, "progress_id", "book_id")
}

// assertNull fails unless each key is in object and null.
func assertNull(t *testing.T, what string, object map[string]any, keys ...string) {
	t.Helper()
	for _, key := range keys {
		if value, present := object[key]; !present || value != nil {
			t.Errorf("%s %s = %v (present %v), want null: %v", what, key, value, present, object)
		}
	}
}

func TestKOReaderDiagnosticsAnswerEmptyListsAndNullsRatherThanMissingValues(t *testing.T) {
	admin := openKOReaderAdmin(t)

	resp, body := admin.do(http.MethodGet, "/api/system/koreader", "", nil)
	var settings map[string]any
	decodeJSON(t, body, &settings)
	if stats, _ := settings["stats"].(map[string]any); resp.StatusCode != http.StatusOK || stats == nil || stats["latest_sync_at"] != nil {
		t.Fatalf("before any sync: %d %s", resp.StatusCode, body)
	} else if _, present := stats["latest_sync_at"]; !present {
		t.Fatalf("latest_sync_at is left out rather than null: %s", body)
	}
	if body := admin.call(http.MethodGet, "/api/system/koreader/unmatched", nil, http.StatusOK, nil); string(body) != "[]\n" {
		t.Fatalf("no unmatched progress answered %s", body)
	}
	var empty map[string]any
	decodeJSON(t, admin.call(http.MethodGet, "/api/system/koreader/devices", nil, http.StatusOK, nil), &empty)
	if devices, ok := empty["devices"].([]any); !ok || len(devices) != 0 {
		t.Fatalf("no devices answered %v", empty)
	}
	if conflicts, ok := empty["conflicts"].([]any); !ok || len(conflicts) != 0 {
		t.Fatalf("no conflicts answered %v", empty)
	}

	if _, err := admin.c.store.UpsertKOReaderProgress(context.Background(), database.UpsertKOReaderProgressParams{
		Username: "reader", Document: "/mnt/Unknown/Book.cbz", Progress: "p-1", Percentage: 0.2, Device: "Boox", DeviceID: "DEVICE-1",
		Timestamp: time.Now().Unix(), RawPayload: `{}`,
	}); err != nil {
		t.Fatal(err)
	}
	var synced KOReaderSystemResponse
	admin.call(http.MethodGet, "/api/system/koreader", nil, http.StatusOK, &synced)
	if synced.Stats.LatestSyncAt == nil || synced.Stats.UnmatchedProgressCount != 1 {
		t.Fatalf("after a sync: %+v", synced.Stats)
	}
	if _, err := time.Parse(time.RFC3339, *synced.Stats.LatestSyncAt); err != nil {
		t.Fatalf("latest_sync_at %q: %v", *synced.Stats.LatestSyncAt, err)
	}
}
