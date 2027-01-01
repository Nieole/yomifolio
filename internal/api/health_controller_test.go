// 本文件是业务回归测试，属于后端 HTTP API 层，负责把前端请求转换为数据库、扫描器、图片处理和元数据服务调用。
// 它通过自动化断言保护对应业务场景在扫描、读取、展示或配置变更后仍保持兼容。
// 维护时应让用例名称、测试数据和断言结果直接反映真实用户流程，而不是只覆盖实现细节。

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"yomifolio/internal/database"
)

func TestGetHealthReport(t *testing.T) {
	controller, store, _, _ := newTestController(t)
	if _, err := store.(*database.SqlStore).DB().ExecContext(context.Background(), `INSERT INTO koreader_progress (username, document, progress, percentage, device, device_id, book_id) VALUES ('reader', 'missing.cbz', '{}', 0.5, 'device', 'id', NULL)`); err != nil {
		t.Fatalf("insert unmatched progress failed: %v", err)
	}

	rec := controller.serveAsAdmin(t, httptest.NewRequest(http.MethodGet, "/api/health/report?limit=5", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected health report 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	var report HealthReport
	if err := json.NewDecoder(rec.Body).Decode(&report); err != nil {
		t.Fatalf("decode health report failed: %v", err)
	}
	if report.Limit != 5 {
		t.Fatalf("expected limit 5, got %d", report.Limit)
	}
	if len(report.Summary) == 0 {
		t.Fatal("expected health report summary")
	}
	for _, item := range report.Summary {
		if item.Type == "unmatched_koreader" {
			t.Fatalf("expected disabled KOReader health report to skip unmatched KOReader, got %+v", report.Summary)
		}
	}

}

// An issue that has no book, or whose scope never ran, answers those as null rather than leaving them
// out; a regular account still sees the issue's path (hostPathExemptTypes).
func TestHealthReportAnswersWhatAnIssueLacksAsNull(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	mkTestUser(t, store, "reader", database.RoleRegular)
	if _, err := store.(*database.SqlStore).DB().ExecContext(context.Background(), `INSERT INTO libraries(id,name,path) VALUES(1,'Library','/srv/manga'); INSERT INTO series(id,library_id,name,path) VALUES(7,1,'Alpha','/srv/manga/Alpha')`); err != nil {
		t.Fatalf("seed: %v", err)
	}
	server := newRouteServer(t, c)

	for _, user := range []string{"admin", "reader"} {
		var report struct {
			Issues []map[string]any `json:"issues"`
		}
		server.signIn(user).call(http.MethodGet, "/api/health/report?type=missing_metadata", nil, http.StatusOK, &report)
		if len(report.Issues) != 1 {
			t.Fatalf("%s: issues %v", user, report.Issues)
		}
		issue := report.Issues[0]
		for field, want := range map[string]any{"library_id": float64(1), "series_id": float64(7), "book_id": nil, "last_run_id": nil, "book_name": "", "path": "/srv/manga/Alpha"} {
			got, present := issue[field]
			if !present || got != want {
				t.Fatalf("%s: %s = %v (present %v), want %v in %v", user, field, got, present, want, issue)
			}
		}
	}
}

func TestHealthScope(t *testing.T) {
	c, store, _, root := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	mkTestUser(t, store, "reader", database.RoleRegular)
	cfg := c.currentConfig()
	cfg.KOReader.Enabled = true
	c.config.Replace(&cfg)
	north, _, _ := seedBookFixture(t, store, root, "North", "Alpha", "01.cbz", 1)
	seedBookFixture(t, store, root, "South", "Beta", "02.cbz", 2)
	if _, err := store.(*database.SqlStore).DB().ExecContext(t.Context(), `
UPDATE books SET file_hash='same', quick_hash='same', page_count=library_id-1;
INSERT INTO koreader_progress (username, document, progress, percentage, device, device_id, book_id) VALUES ('other', 'missing.cbz', '{}', 0.5, 'device', 'id', NULL)`); err != nil {
		t.Fatal(err)
	}
	server := newRouteServer(t, c)
	admin := server.signIn("admin")
	var report HealthReport
	admin.call(http.MethodGet, fmt.Sprintf("/api/health/report?library_id=%d", north.ID), nil, http.StatusOK, &report)
	if len(report.Summary) != 4 || len(report.Issues) == 0 {
		t.Fatalf("missing library checks: %+v", report)
	}
	for _, issue := range report.Issues {
		if issue.LibraryID == nil || *issue.LibraryID != north.ID {
			t.Fatalf("outside North: %+v", issue)
		}
	}
	admin.call(http.MethodGet, "/api/health/report?scope=site", nil, http.StatusOK, &report)
	if len(report.Summary) != 3 || len(report.Issues) != 5 {
		t.Fatalf("want two duplicate pairs and one sync issue: %+v", report)
	}
	reader := server.signIn("reader")
	reader.refused(http.MethodGet, "/api/health/report?scope=site", nil, http.StatusBadRequest, "invalid_query")
	admin.refused(http.MethodGet, "/api/health/report?scope=site&library_id=1", nil, http.StatusBadRequest, "invalid_query")
	reader.call(http.MethodGet, "/api/health/report", nil, http.StatusOK, &report)
	for _, issue := range report.Issues {
		if issue.Type == "unmatched_koreader" || issue.Type == "duplicate_file_hash" || issue.Type == "duplicate_quick_hash" {
			t.Fatalf("reader saw global issue: %+v", issue)
		}
	}
	for _, path := range []string{"/api/system/rebuild-file-identities", "/api/system/koreader/reconcile", "/api/series/1/rescan", "/api/series/1/scrape"} {
		reader.refused(http.MethodPost, path, nil, http.StatusForbidden, "admin_required")
	}
}
