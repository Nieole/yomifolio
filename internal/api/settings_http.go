package api

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application/configuration"
	"yomifolio/internal/config"
)

// mountSettings serves the administrator's system settings: the configuration document, what the
// server supports, the LLM connection test and the diagnostics pages. Every path is administrator-only
// (isAdminOnlyPath), reads included.
func (c *administrationHTTP) mountSettings(r chi.Router) {
	refusals := settingsRefusals
	jsonRoute(r, http.MethodGet, "/system/config", http.StatusOK, refusals, c.getSystemConfig)
	jsonBodyRoute(r, http.MethodPost, "/system/config", http.StatusOK, refusals, c.updateSystemConfig)
	jsonRoute(r, http.MethodGet, "/system/capabilities", http.StatusOK, refusals, c.getSystemCapabilities)
	jsonBodyRoute(r, http.MethodPost, "/system/test-llm", http.StatusOK, refusals, c.testLLMConfig)
	jsonRoute(r, http.MethodGet, "/browse-dirs", http.StatusOK, refusals, c.browseDirs)
	jsonRoute(r, http.MethodGet, "/system/client-connections", http.StatusOK, refusals, c.getClientConnections)
	jsonRoute(r, http.MethodGet, "/system/logs", http.StatusOK, refusals, c.getSystemLogs)
	jsonRoute(r, http.MethodGet, "/system/performance", http.StatusOK, refusals, c.getSystemPerformance)
	jsonRoute(r, http.MethodGet, "/health/report", http.StatusOK, refusals, c.getHealthReport)
}

func (v SystemConfigResponse) version() string { return v.Publication.Version }

// SystemConfigSaved is what a settings save published: the configuration, secrets masked, its
// validation, and which changes took effect when.
type SystemConfigSaved struct {
	Message     string                    `json:"message"`
	Config      config.Config             `json:"config"`
	Validation  config.ValidationResult   `json:"validation"`
	Publication configuration.Publication `json:"publication"`
}

func (v SystemConfigSaved) version() string { return v.Publication.Version }

// ConfigRejection is the field-level validation a settings save failed.
type ConfigRejection struct {
	Validation config.ValidationResult `json:"validation"`
}

// settingsRefusals answers the settings family. A save whose If-Match is missing or stale is refused
// by sharedRefusals; config_invalid answers any settings save that fails validation.
var settingsRefusals = refusalTable{
	{status: http.StatusUnprocessableEntity, code: "config_invalid", message: "config.invalid", detail: detailOf(func(e *configuration.Invalid) ConfigRejection {
		return ConfigRejection{Validation: e.Validation}
	})},
	{err: errLLMTargetUnsupported, status: http.StatusBadRequest, code: "llm_target_unsupported", message: "llm.target_unsupported"},
	{err: errLLMAuthFailed, status: http.StatusInternalServerError, code: "llm_auth_failed", message: "llm.auth_failed"},
	{err: errLLMModelNotFound, status: http.StatusInternalServerError, code: "llm_model_not_found", message: "llm.model_not_found"},
	{err: errLLMUnreachable, status: http.StatusInternalServerError, code: "llm_unreachable", message: "llm.unreachable"},
	{err: errLLMUpstreamError, status: http.StatusInternalServerError, code: "llm_upstream_error", message: "llm.upstream_error"},
	{err: errLLMTestFailed, status: http.StatusInternalServerError, code: "llm_test_failed", message: "llm.test_failed"},
	{err: errNotADirectory, status: http.StatusBadRequest, code: "not_a_directory", message: "browse.not_a_directory"},
}

// settingsMessages are the texts of the settings family's refusals.
var settingsMessages = map[string]map[string]string{
	"zh-CN": {
		"config.invalid":         "设置没有通过校验，请按字段提示修改。",
		"llm.target_unsupported": "LLM 地址只能用 http 或 https。",
		"llm.auth_failed":        "LLM 服务拒绝了这个密钥：请检查 API Key 是否正确、能否使用这个模型。",
		"llm.model_not_found":    "LLM 服务上找不到这个模型：请检查模型名；用 Ollama 时要先拉取模型。",
		"llm.unreachable":        "连不上 LLM 服务，或等它答复超时：请检查地址，确认服务在运行、网络可达。",
		"llm.upstream_error":     "LLM 服务答复了错误或读不懂的内容：请检查地址和协议模式是否对应这个服务，详情记在服务端日志里。",
		"llm.test_failed":        "LLM 没有正常答复测试请求；请检查地址、协议模式、模型名和密钥，具体原因记在服务端日志里。",
		"browse.not_a_directory": "这个路径不存在，或者不是目录。",
	},
	"en-US": {
		"config.invalid":         "The settings did not pass validation; correct the fields marked.",
		"llm.target_unsupported": "The LLM address must use http or https.",
		"llm.auth_failed":        "The LLM service rejected the key: check that the API key is correct and may use this model.",
		"llm.model_not_found":    "The LLM service has no such model: check the model name; with Ollama, pull the model first.",
		"llm.unreachable":        "Could not reach the LLM service, or it did not answer in time: check the address and that the service is running and reachable.",
		"llm.upstream_error":     "The LLM service answered with an error or something unreadable: check that the address and API mode match the service. The server log has the details.",
		"llm.test_failed":        "The LLM did not answer the test request; check the address, API mode, model and key. The server log has the reason.",
		"browse.not_a_directory": "The path does not exist or is not a directory.",
	},
}
