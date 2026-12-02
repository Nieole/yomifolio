package api

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"yomifolio/internal/config"
	"yomifolio/internal/metadata"
)

// DirectoryEntry is one directory on the server's filesystem.
type DirectoryEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// DirectoryListing is a server directory's visible subdirectories, sorted by name; on Windows also
// the drives that exist.
type DirectoryListing struct {
	Current string           `json:"current"`
	Parent  string           `json:"parent"`
	Dirs    []DirectoryEntry `json:"dirs"`
	Drives  []DirectoryEntry `json:"drives,omitempty"`
}

// errNotADirectory is a browsed path that does not exist or is not a directory.
var errNotADirectory = errors.New("not a directory")

// browseDirs lists a directory of the server for the library and external-library pickers; without
// a path it lists the filesystem root.
func (c *administrationHTTP) browseDirs(r *http.Request) (DirectoryListing, error) {
	reqPath := r.URL.Query().Get("path")

	// 如果没有传路径，返回系统根目录
	if reqPath == "" {
		if runtime.GOOS == "windows" {
			reqPath = "C:\\"
		} else {
			reqPath = "/"
		}
	}

	// 确保路径存在且是目录
	info, err := os.Stat(reqPath)
	if err != nil || !info.IsDir() {
		return DirectoryListing{}, fmt.Errorf("%w: %q", errNotADirectory, reqPath)
	}

	entries, err := os.ReadDir(reqPath)
	if err != nil {
		return DirectoryListing{}, err
	}

	var dirs []DirectoryEntry
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		// 跳过隐藏文件夹
		if strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		dirs = append(dirs, DirectoryEntry{
			Name: entry.Name(),
			Path: filepath.Join(reqPath, entry.Name()),
		})
	}

	sort.Slice(dirs, func(i, j int) bool {
		return strings.ToLower(dirs[i].Name) < strings.ToLower(dirs[j].Name)
	})

	// Windows 盘符探测
	var drives []DirectoryEntry
	if runtime.GOOS == "windows" {
		for letter := 'A'; letter <= 'Z'; letter++ {
			drivePath := string(letter) + ":\\"
			if fi, err := os.Stat(drivePath); err == nil && fi.IsDir() {
				drives = append(drives, DirectoryEntry{
					Name: string(letter) + ":",
					Path: drivePath,
				})
			}
		}
	}

	return DirectoryListing{
		Current: reqPath,
		Parent:  filepath.Dir(reqPath),
		Dirs:    dirs,
		Drives:  drives,
	}, nil
}

func (c *administrationHTTP) enrichConfigWithDatabase(ctx context.Context, cfg *config.Config) {
	libs, err := c.store.ListLibraries(ctx)
	if err == nil {
		cfg.Library.Paths = make([]string, 0, len(libs))
		for _, lib := range libs {
			cfg.Library.Paths = append(cfg.Library.Paths, lib.Path)
		}
	}
}

// getSystemConfig reads the published configuration, secrets masked, with the version a save of it
// names in If-Match.
func (c *administrationHTTP) getSystemConfig(r *http.Request) (SystemConfigResponse, error) {
	view := c.configuration.Read()
	cfg := view.Config
	c.enrichConfigWithDatabase(r.Context(), &cfg)
	// 回显前脱敏：LLM api_key、server.auth.token 等敏感字段以占位符返回，不向客户端泄露明文。
	return c.buildSystemConfigResponse(config.MaskSecrets(cfg), view.Publication), nil
}

func (c *administrationHTTP) getSystemCapabilities(*http.Request) (SystemCapabilitiesResponse, error) {
	return c.systemCapabilities(), nil
}

// updateSystemConfig saves the settings document over the version the request's If-Match names.
func (c *administrationHTTP) updateSystemConfig(r *http.Request, proposed config.Config) (SystemConfigSaved, error) {
	result, err := c.configuration.SaveSettings(r.Header.Get("If-Match"), proposed)
	if err != nil {
		return SystemConfigSaved{}, err
	}
	saved := result.Config
	c.enrichConfigWithDatabase(r.Context(), &saved)
	return SystemConfigSaved{
		Message:     apiText(requestLocale(r), "config.saved"),
		Config:      config.MaskSecrets(saved),
		Validation:  result.Validation,
		Publication: result.Publication,
	}, nil
}

// LLMTestRequest is the LLM connection the settings page holds, unsaved, and the prompt to send it.
// An api_key still masked stands for the stored key.
type LLMTestRequest struct {
	Provider    string `json:"provider"`
	APIMode     string `json:"api_mode"`
	BaseURL     string `json:"base_url"`
	RequestPath string `json:"request_path"`
	Endpoint    string `json:"endpoint"`
	Model       string `json:"model"`
	APIKey      string `json:"api_key"`
	Prompt      string `json:"prompt"`
}

// LLMTestResult is what the LLM answered the test prompt.
type LLMTestResult struct {
	Response string `json:"response"`
}

// The LLM connection test's failures, one per metadata.SourceFailure; a rate-limited service reads as
// one answering an error. The upstream's own text stays in the server log; the page reads only which
// of them it was.
var (
	errLLMAuthFailed    = errors.New("llm refused the credentials")
	errLLMModelNotFound = errors.New("llm has no such model")
	errLLMUnreachable   = errors.New("llm unreachable")
	errLLMUpstreamError = errors.New("llm answered an error")
	errLLMTestFailed    = errors.New("llm test failed")
)

var llmTestFailures = map[metadata.SourceFailure]error{
	metadata.SourceFailureAuth:          errLLMAuthFailed,
	metadata.SourceFailureModelNotFound: errLLMModelNotFound,
	metadata.SourceFailureUnreachable:   errLLMUnreachable,
	metadata.SourceFailureRateLimited:   errLLMUpstreamError,
	metadata.SourceFailureUpstream:      errLLMUpstreamError,
}

// testLLMConfig sends the test prompt over the connection the settings page holds.
func (c *administrationHTTP) testLLMConfig(r *http.Request, req LLMTestRequest) (LLMTestResult, error) {
	if req.Prompt == "" {
		req.Prompt = "Hello, this is a test from Yomifolio."
	}
	if req.BaseURL == "" && req.Endpoint != "" {
		c := config.NormalizeLLMConnection(config.LLMConnection{Provider: req.Provider, Endpoint: req.Endpoint})
		req.BaseURL = c.BaseURL
		req.RequestPath = c.RequestPath
		req.APIMode = c.APIMode
	}

	cfg := c.currentConfig()
	// 前端可能回传脱敏占位符（未改动密钥）：用当前存储的真实密钥替换，避免用占位符去测试。
	if req.APIKey == config.SecretMask {
		req.APIKey = cfg.LLM.APIKey
	}
	// SSRF 加固：拒绝非 http(s) 的出站目标协议。
	if err := validateOutboundLLMTarget(req.BaseURL, req.Endpoint); err != nil {
		return LLMTestResult{}, err
	}
	var provider metadata.ConnectionTester = c.sources.ai(req.Provider, req.APIMode, req.BaseURL, req.RequestPath, req.Model, req.APIKey, cfg.LLM.Timeout)
	response, err := provider.TestLLM(r.Context(), req.Prompt)
	if err != nil {
		failure := metadata.SourceFailureOf(err)
		slog.WarnContext(r.Context(), "LLM connection test failed", "provider", req.Provider, "base_url", req.BaseURL, "model", req.Model, "failure", failure, "error", err)
		if refused, ok := llmTestFailures[failure]; ok {
			return LLMTestResult{}, refused
		}
		return LLMTestResult{}, errLLMTestFailed
	}
	return LLMTestResult{Response: response}, nil
}
