package metadata

import (
	"strings"
	"yomifolio/internal/config"
)

// NewConfiguredProvider resolves the source key using the current runtime configuration. A name
// IsSourceName does not know falls back to Bangumi.
func NewConfiguredProvider(cfg config.Config, name string) Provider {
	key, _ := configuredSourceKey(name)
	switch key {
	case "llm":
		provider := cfg.LLM.Provider
		model := cfg.LLM.Model
		apiKey := cfg.LLM.APIKey
		return NewAIProvider(provider, cfg.LLM.APIMode, cfg.LLM.BaseURL, cfg.LLM.RequestPath, model, apiKey, cfg.LLM.Timeout)
	case "anilist":
		return NewAniListProvider()
	case "mangadex":
		return NewMangaDexProvider()
	case "myanimelist":
		return NewMyAnimeListProvider(cfg.Scrapers.MALClientID)
	case "comicvine":
		return NewComicVineProvider(cfg.Scrapers.ComicVineAPIKey)
	default:
		return NewBangumiProvider()
	}
}

// IsSourceName reports whether name picks a source NewConfiguredProvider knows, rather than one it
// falls back to Bangumi for. The empty name picks the default and counts.
func IsSourceName(name string) bool {
	_, ok := configuredSourceKey(name)
	return ok
}

// configuredSourceKey names the source name picks: a model alias picks the LLM.
func configuredSourceKey(name string) (string, bool) {
	switch strings.ToLower(name) {
	case "ollama", "llm", "openai", "openai-legacy":
		return "llm", true
	case "anilist":
		return "anilist", true
	case "mangadex":
		return "mangadex", true
	case "myanimelist", "mal":
		return "myanimelist", true
	case "comicvine", "comic-vine", "comic_vine":
		return "comicvine", true
	case "", "bangumi", "bgm":
		return "bangumi", true
	}
	return "bangumi", false
}
