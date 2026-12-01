// The administrator's diagnostics routes through Host.SetupRoutes: what the LLM connection test, the
// health report, the directory browser and the log viewer refuse, and the shapes they answer.

package api

import (
	"encoding/json"
	"net/http"
	"net/url"
	"path/filepath"
	"testing"

	"yomifolio/internal/database"
)

func newDiagnosticsSession(t *testing.T) *routeSession {
	t.Helper()
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	return newRouteServer(t, c).signIn("admin")
}

func TestLLMConnectionTestRefusesAnAddressThatIsNotHTTP(t *testing.T) {
	admin := newDiagnosticsSession(t)

	answer := admin.refused(http.MethodPost, "/api/system/test-llm", map[string]string{"provider": "ollama", "base_url": "file:///etc/passwd", "model": "fake"}, http.StatusBadRequest, "llm_target_unsupported")

	if answer.ZH != "LLM 地址只能用 http 或 https。" || answer.EN != "The LLM address must use http or https." {
		t.Fatalf("unsupported target reads %q / %q", answer.ZH, answer.EN)
	}
}

func TestLLMConnectionTestFailureSaysWhatToCheckWithoutTheInternalError(t *testing.T) {
	admin := newDiagnosticsSession(t)

	answer := admin.refused(http.MethodPost, "/api/system/test-llm", map[string]string{"provider": "ollama", "base_url": "http://127.0.0.1:1", "model": "fake"}, http.StatusInternalServerError, "llm_test_failed")

	if answer.ZH != "LLM 没有正常答复测试请求；请检查地址、协议模式、模型名和密钥，具体原因记在服务端日志里。" || answer.EN != "The LLM did not answer the test request; check the address, API mode, model and key. The server log has the reason." {
		t.Fatalf("test failure reads %q / %q", answer.ZH, answer.EN)
	}
}

func TestHealthReportRefusesAQueryItCannotRead(t *testing.T) {
	admin := newDiagnosticsSession(t)

	for _, query := range []string{"library_id=bad", "limit=0", "limit=many"} {
		admin.refused(http.MethodGet, "/api/health/report?"+query, nil, http.StatusBadRequest, "invalid_query")
	}
}

func TestDirectoryBrowserRefusesAPathThatIsNotADirectory(t *testing.T) {
	admin := newDiagnosticsSession(t)
	missing := filepath.Join(t.TempDir(), "missing")

	answer := admin.refused(http.MethodGet, "/api/browse-dirs?path="+url.QueryEscape(missing), nil, http.StatusBadRequest, "not_a_directory")

	if answer.ZH != "这个路径不存在，或者不是目录。" || answer.EN != "The path does not exist or is not a directory." {
		t.Fatalf("not a directory reads %q / %q", answer.ZH, answer.EN)
	}
}

func TestLogViewerAnswersAnEmptyListingBeforeAnyLogIsWritten(t *testing.T) {
	admin := newDiagnosticsSession(t)

	body := admin.call(http.MethodGet, "/api/system/logs", nil, http.StatusOK, nil)

	var logs struct {
		Items   []json.RawMessage `json:"items"`
		Summary struct {
			Total   int            `json:"total"`
			ByLevel map[string]int `json:"by_level"`
		} `json:"summary"`
	}
	if err := json.Unmarshal(body, &logs); err != nil {
		t.Fatalf("logs answered %s: %v", body, err)
	}
	if logs.Items == nil || len(logs.Items) != 0 || logs.Summary.Total != 0 || logs.Summary.ByLevel == nil {
		t.Fatalf("logs answered %s", body)
	}
}
