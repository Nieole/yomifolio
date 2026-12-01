// The administrator's diagnostics routes through Host.SetupRoutes: what the LLM connection test, the
// health report, the directory browser and the log viewer refuse, and the shapes they answer.

package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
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

// fakeLLM serves an LLM endpoint that answers every request with status and body.
func fakeLLM(t *testing.T, status int, body string) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	return srv.URL
}

// failingLLM is an LLM client whose connection test fails with err.
type failingLLM struct {
	metadata.AIProvider
	err error
}

func (f failingLLM) TestLLM(context.Context, string) (string, error) { return "", f.err }

func TestLLMConnectionTestSaysWhyItFailedWithoutTheUpstreamText(t *testing.T) {
	for _, tc := range []struct {
		name     string
		provider string
		baseURL  func(t *testing.T) string
		sources  ExternalSources
		code     string
		zh, en   string
	}{
		{
			name: "the service refuses the key", provider: "ollama",
			baseURL: func(t *testing.T) string {
				return fakeLLM(t, http.StatusUnauthorized, `{"error":"invalid api key sk-kaboom"}`)
			},
			code: "llm_auth_failed",
			zh:   "LLM 服务拒绝了这个密钥：请检查 API Key 是否正确、能否使用这个模型。",
			en:   "The LLM service rejected the key: check that the API key is correct and may use this model.",
		},
		{
			name: "Ollama has not pulled the model", provider: "ollama",
			baseURL: func(t *testing.T) string {
				return fakeLLM(t, http.StatusNotFound, `{"error":"model \"fake\" not found, try pulling it first"}`)
			},
			code: "llm_model_not_found",
			zh:   "LLM 服务上找不到这个模型：请检查模型名；用 Ollama 时要先拉取模型。",
			en:   "The LLM service has no such model: check the model name; with Ollama, pull the model first.",
		},
		{
			name: "OpenAI does not know the model", provider: "openai",
			baseURL: func(t *testing.T) string {
				return fakeLLM(t, http.StatusNotFound, `{"error":{"message":"The model fake does not exist or you do not have access to it.","type":"invalid_request_error","code":"model_not_found"}}`)
			},
			code: "llm_model_not_found",
			zh:   "LLM 服务上找不到这个模型：请检查模型名；用 Ollama 时要先拉取模型。",
			en:   "The LLM service has no such model: check the model name; with Ollama, pull the model first.",
		},
		{
			name: "nothing listens at the address", provider: "ollama",
			baseURL: func(*testing.T) string { return "http://127.0.0.1:1" },
			code:    "llm_unreachable",
			zh:      "连不上 LLM 服务，或等它答复超时：请检查地址，确认服务在运行、网络可达。",
			en:      "Could not reach the LLM service, or it did not answer in time: check the address and that the service is running and reachable.",
		},
		{
			name: "the service fails", provider: "ollama",
			baseURL: func(t *testing.T) string { return fakeLLM(t, http.StatusBadGateway, `kaboom`) },
			code:    "llm_upstream_error",
			zh:      "LLM 服务答复了错误或读不懂的内容：请检查地址和协议模式是否对应这个服务，详情记在服务端日志里。",
			en:      "The LLM service answered with an error or something unreadable: check that the address and API mode match the service. The server log has the details.",
		},
		{
			name: "the answer is not the provider's response", provider: "ollama",
			baseURL: func(t *testing.T) string { return fakeLLM(t, http.StatusOK, `<html>kaboom</html>`) },
			code:    "llm_upstream_error",
			zh:      "LLM 服务答复了错误或读不懂的内容：请检查地址和协议模式是否对应这个服务，详情记在服务端日志里。",
			en:      "The LLM service answered with an error or something unreadable: check that the address and API mode match the service. The server log has the details.",
		},
		{
			name: "the client fails some other way", provider: "ollama",
			baseURL: func(*testing.T) string { return "http://llm.invalid" },
			sources: ExternalSources{AI: func(string, string, string, string, string, string, int) metadata.AIProvider {
				return failingLLM{err: errors.New("kaboom")}
			}},
			code: "llm_test_failed",
			zh:   "LLM 没有正常答复测试请求；请检查地址、协议模式、模型名和密钥，具体原因记在服务端日志里。",
			en:   "The LLM did not answer the test request; check the address, API mode, model and key. The server log has the reason.",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, store, _, _ := newTestController(t)
			mkTestUser(t, store, "admin", database.RoleAdmin)
			c.admin.sources = tc.sources
			admin := newRouteServer(t, c).signIn("admin")

			answer := admin.refused(http.MethodPost, "/api/system/test-llm", map[string]string{"provider": tc.provider, "base_url": tc.baseURL(t), "model": "fake"}, http.StatusInternalServerError, tc.code)

			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("%s reads %q / %q", tc.code, answer.ZH, answer.EN)
			}
			if body := fmt.Sprint(answer.Body); strings.Contains(body, "kaboom") || strings.Contains(body, "pulling") || strings.Contains(body, "127.0.0.1") {
				t.Fatalf("the refusal carries the upstream text: %s", body)
			}
		})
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
