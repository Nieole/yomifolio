package api

import (
	"net/http"

	"yomifolio/internal/config"
	"yomifolio/internal/metadata"
)

// ExternalSources replaces only external client creation, before the process starts.
// Factories must be safe for concurrent requests. Nil factories retain production defaults.
type ExternalSources struct {
	// Metadata serves source-keyed fetch/search, including LLM metadata aliases.
	Metadata func(config.Config, string) metadata.Provider
	// AI serves grouping, recommendations and connection tests with their resolved inputs.
	AI func(provider, apiMode, baseURL, requestPath, model, apiKey string, timeout int) metadata.AIProvider
	// Unthrottled turns off the server's per-source rate limit; only test assemblies set it.
	Unthrottled bool
	// CoverTransport replaces the network under candidate cover fetches; only test assemblies set
	// it. The source cover-host check still runs on every URL and redirect before it is used.
	CoverTransport http.RoundTripper
}

func (s ExternalSources) metadata(cfg config.Config, name string) metadata.Provider {
	if s.Metadata != nil {
		return s.Metadata(cfg, name)
	}
	return metadata.NewConfiguredProvider(cfg, name)
}

func (s ExternalSources) ai(provider, apiMode, baseURL, requestPath, model, apiKey string, timeout int) metadata.AIProvider {
	if s.AI != nil {
		return s.AI(provider, apiMode, baseURL, requestPath, model, apiKey, timeout)
	}
	return metadata.NewAIProvider(provider, apiMode, baseURL, requestPath, model, apiKey, timeout)
}
func (s ExternalSources) configuredAI(cfg config.Config) metadata.AIProvider {
	return s.ai(cfg.LLM.Provider, cfg.LLM.APIMode, cfg.LLM.BaseURL, cfg.LLM.RequestPath, cfg.LLM.Model, cfg.LLM.APIKey, cfg.LLM.Timeout)
}

// MetadataProvider resolves the same production source factory for application use cases.
func (s ExternalSources) MetadataProvider(cfg config.Config, name string) metadata.Provider {
	return s.metadata(cfg, name)
}

// ConfiguredAI resolves the shared production AI factory at call time.
func (s ExternalSources) ConfiguredAI(cfg config.Config) metadata.AIProvider {
	return s.configuredAI(cfg)
}
