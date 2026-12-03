package api

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/proposal"
)

// scrapeResultSourceURL 给出一条搜索结果的来源链接：数据源自己给了就用它，
// 否则只有 Bangumi 能从条目 id 拼出可用的外链。
func scrapeResultSourceURL(providerName string, result *metadata.SeriesMetadata) string {
	if result == nil {
		return ""
	}
	if strings.TrimSpace(result.SourceURL) != "" {
		return strings.TrimSpace(result.SourceURL)
	}
	if result.SourceID > 0 && strings.EqualFold(providerName, "bangumi") {
		return fmt.Sprintf("https://bgm.tv/subject/%d", result.SourceID)
	}
	return ""
}

// getMetadataFetcher 根据名称返回对应的 Provider 实例
func (c *providerClients) getMetadataFetcher(name string) metadata.Fetcher {
	if c.fetcherFactory != nil {
		return c.fetcherFactory(name)
	}
	return c.sources.metadata(c.currentConfig(), name)
}

// mountMetadataSources serves the metadata sources a scrape can ask, and a one-off lookup on one of
// them, at the /api root.
func (c *providerHTTP) mountMetadataSources(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/metadata/providers", http.StatusOK, seriesEditRefusals, c.listProviders)
	jsonRoute(r, http.MethodGet, "/metadata/search", http.StatusOK, seriesEditRefusals, c.searchMetadata)
}

// mountSeriesScrape serves scraping one series inside the shared /api/series subrouter.
func (c *providerHTTP) mountSeriesScrape(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/{seriesId}/scrape-search", http.StatusOK, seriesEditRefusals, c.scrapeSearchMetadata)
	jsonBodyRoute(r, http.MethodPost, "/{seriesId}/scrape", http.StatusOK, seriesEditRefusals, c.scrapeSeriesMetadata, optionalBody)
	jsonBodyRoute(r, http.MethodPost, "/{seriesId}/scrape-apply", http.StatusOK, seriesEditRefusals, c.applyScrapedMetadata)
}

// MetadataProvider is a source a scrape can ask: the configured catalogue sources, then the LLM.
type MetadataProvider struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

// MetadataMatch is a one-off lookup on a source: whether it found the title, and the entry it found.
// A lookup that found nothing answers the entry's fields empty.
type MetadataMatch struct {
	Found      bool     `json:"found"`
	Provider   string   `json:"provider"`
	Title      string   `json:"title"`
	Summary    string   `json:"summary"`
	Publisher  string   `json:"publisher"`
	CoverURL   string   `json:"cover_url"`
	Rating     float64  `json:"rating"`
	Tags       []string `json:"tags"`
	SourceID   int      `json:"source_id"`
	SourceURL  string   `json:"source_url"`
	Confidence float64  `json:"confidence"`
}

// listProviders 返回当前可选的刮削来源：配置启用的目录型来源加 LLM，缺凭据的来源不出现，避免误选。
func (c *providerHTTP) listProviders(*http.Request) ([]MetadataProvider, error) {
	providers := []MetadataProvider{}
	for _, id := range metadata.CatalogueSources(c.currentConfig()) {
		source, _ := metadata.LookupCatalogueSource(id)
		providers = append(providers, MetadataProvider{ID: id, Name: source.Name, Description: source.Description})
	}
	providers = append(providers, MetadataProvider{ID: "llm", Name: "AI/LLM 解析", Description: "通过配置的大语言模型(如 Ollama, LM Studio, OpenAI)推理生成元数据"})
	return providers, nil
}

// searchMetadata looks the q title up on one source.
func (c *providerHTTP) searchMetadata(r *http.Request) (MetadataMatch, error) {
	query := r.URL.Query().Get("q")
	if query == "" {
		return MetadataMatch{}, fmt.Errorf("%w: q is required", errInvalidQuery)
	}
	name, err := querySourceName(r)
	if err != nil {
		return MetadataMatch{}, err
	}
	provider := c.getMetadataFetcher(name)
	result, err := provider.FetchSeriesMetadata(requestContextWithLocale(r), query)
	if err != nil {
		return MetadataMatch{}, metadataSourceFailure(r.Context(), provider.Name(), err)
	}
	if result == nil {
		return MetadataMatch{Provider: provider.Name()}, nil
	}
	return MetadataMatch{
		Found:      true,
		Provider:   provider.Name(),
		Title:      result.Title,
		Summary:    result.Summary,
		Publisher:  result.Publisher,
		CoverURL:   result.CoverURL,
		Rating:     result.Rating,
		Tags:       result.Tags,
		SourceID:   result.SourceID,
		SourceURL:  scrapeResultSourceURL(provider.Name(), result),
		Confidence: result.Confidence,
	}, nil
}

// metadataSourceFailures are the refusals of a failed metadata source by metadata.SourceFailure; a
// failure it does not list is errMetadataSourceFailed.
var metadataSourceFailures = map[metadata.SourceFailure]error{
	metadata.SourceFailureAuth:          errMetadataSourceAuthFailed,
	metadata.SourceFailureModelNotFound: errMetadataSourceModelNotFound,
	metadata.SourceFailureUnreachable:   errMetadataSourceUnreachable,
	metadata.SourceFailureRateLimited:   errMetadataSourceRateLimited,
	metadata.SourceFailureUpstream:      errMetadataSourceUpstreamError,
}

// metadataSourceFailure logs why a source failed and answers the refusal that names the kind of
// failure without the source's own words.
func metadataSourceFailure(ctx context.Context, provider string, err error) error {
	failure := metadata.SourceFailureOf(err)
	slog.WarnContext(ctx, "metadata source failed", "provider", provider, "failure", failure, "error", err)
	refused, ok := metadataSourceFailures[failure]
	if !ok {
		refused = errMetadataSourceFailed
	}
	return fmt.Errorf("%w: %s", refused, provider)
}

// ScrapeCandidates is a page of a source's candidates for a series, with the page the source was
// asked for after the caps.
type ScrapeCandidates struct {
	Results  []*metadata.SeriesMetadata `json:"results"`
	Provider string                     `json:"provider"`
	Limit    int                        `json:"limit"`
	Offset   int                        `json:"offset"`
	Total    int                        `json:"total"`
	// NextOffset is where the next page starts: null past the source's last candidate, or past
	// maxScrapeSearchOffset, the furthest a search may ask for.
	NextOffset *int `json:"next_offset"`
}

// nextScrapeOffset is where the page after offset and limit starts, or nil when a search cannot ask
// for it.
func nextScrapeOffset(offset, limit, total int) *int {
	next := offset + limit
	if next >= total || next > maxScrapeSearchOffset {
		return nil
	}
	return &next
}

// scrapeSearchMetadata 向来源搜系列的候选：不给 q 时按系列标题（没有就按名字）搜。
func (c *providerHTTP) scrapeSearchMetadata(r *http.Request) (ScrapeCandidates, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return ScrapeCandidates{}, err
	}
	limit, offset, err := scrapeSearchPage(r)
	if err != nil {
		return ScrapeCandidates{}, err
	}
	name, err := querySourceName(r)
	if err != nil {
		return ScrapeCandidates{}, err
	}
	provider := c.getMetadataSearcher(name)
	searchTitle := r.URL.Query().Get("q")
	if searchTitle == "" {
		series, err := c.seriesOf(r.Context(), seriesID)
		if err != nil {
			return ScrapeCandidates{}, err
		}
		searchTitle = seriesSearchTitle(series)
	}
	results, total, err := provider.SearchMetadata(requestContextWithLocale(r), searchTitle, limit, offset)
	if err != nil {
		return ScrapeCandidates{}, metadataSourceFailure(r.Context(), provider.Name(), err)
	}
	return ScrapeCandidates{Results: results, Provider: provider.Name(), Limit: limit, Offset: offset, Total: total, NextOffset: nextScrapeOffset(offset, limit, total)}, nil
}

// scrapeSearchPage reads the page a candidate search asks the source for: limit 1 to
// maxScrapeSearchLimit (20 when left out) and offset 0 to maxScrapeSearchOffset. Both go to the source
// as they are, and an unbounded limit spends our quota and can get us rate-limited upstream.
func scrapeSearchPage(r *http.Request) (limit, offset int, err error) {
	if limit, err = parseQueryInt(r, "limit", 20, 1, maxScrapeSearchLimit); err != nil {
		return 0, 0, err
	}
	offset, err = parseQueryInt(r, "offset", 0, 0, maxScrapeSearchOffset)
	return limit, offset, err
}

// querySourceName reads the provider query parameter: a source the server knows (see
// metadata.IsSourceName), or empty for the default. Any other name is invalid_query, never a quiet
// fallback to the default source.
func querySourceName(r *http.Request) (string, error) {
	name := r.URL.Query().Get("provider")
	if !metadata.IsSourceName(name) {
		return "", fmt.Errorf("%w: provider %q", errInvalidQuery, name)
	}
	return name, nil
}

// seriesSearchTitle is what a scrape searches the sources for: the series' title, or its name
// without one.
func seriesSearchTitle(series database.Series) string {
	if series.Title.Valid && series.Title.String != "" {
		return series.Title.String
	}
	return series.Name
}

// seriesOf reads the series seriesID; a series that is not there is errSeriesNotFound.
func (c *providerHTTP) seriesOf(ctx context.Context, seriesID int64) (database.Series, error) {
	return seriesFound(c.store.GetSeries(ctx, seriesID))
}

// ScrapeOutcome says what a scrape did with the entry it got: queued it for review, or why not.
type ScrapeOutcome string

const (
	// ScrapeQueued is a new review of the entry's differing fields.
	ScrapeQueued ScrapeOutcome = "queued"
	// ScrapeDuplicateIgnored is an entry the same as a review already waiting.
	ScrapeDuplicateIgnored ScrapeOutcome = "duplicate_ignored"
	// ScrapeNoChanges is an entry that matches the series as it is.
	ScrapeNoChanges ScrapeOutcome = "no_changes"
	// ScrapeAllLocked is an entry whose differing fields are all locked.
	ScrapeAllLocked ScrapeOutcome = "all_locked"
	// ScrapeRejectedBefore is an entry the same as a review the owner rejected; force queues it again.
	ScrapeRejectedBefore ScrapeOutcome = "rejected_before"
	// ScrapeNotFound is a source that found no entry for the series.
	ScrapeNotFound ScrapeOutcome = "not_found"
)

// ScrapeResult is what a scrape or an applied entry did. Only a queued one names its review and how
// many fields it proposes.
type ScrapeResult struct {
	Outcome    ScrapeOutcome `json:"outcome"`
	ReviewID   *int64        `json:"review_id"`
	FieldCount int           `json:"field_count"`
}

// ScrapeRequest names the source a scrape asks (see metadata.IsSourceName); empty asks the default.
type ScrapeRequest struct {
	Provider string `json:"provider"`
}

// queueOutcomes 把入队的每一种结局折成给浏览器的结果。必须穷举 proposal.QueueStatus 的每一个取值：
// 漏掉的会回落成空 outcome，浏览器拿到的说法与实情无关。
var queueOutcomes = map[proposal.QueueStatus]ScrapeOutcome{
	proposal.QueueQueued:          ScrapeQueued,
	proposal.QueueReusedExisting:  ScrapeDuplicateIgnored,
	proposal.QueueNoChanges:       ScrapeNoChanges,
	proposal.QueueAllFieldsLocked: ScrapeAllLocked,
	proposal.QueueRejectedBefore:  ScrapeRejectedBefore,
}

func scrapeResultOf(queued proposal.QueueResult) ScrapeResult {
	result := ScrapeResult{Outcome: queueOutcomes[queued.Status]}
	if queued.Status == proposal.QueueQueued {
		id := queued.Proposal.ID
		result.ReviewID, result.FieldCount = &id, len(queued.Fields)
	}
	return result
}

// applyScrapedMetadata queues the entry the owner picked from a source's candidates for review.
// provider names the source for the review's provenance.
func (c *providerHTTP) applyScrapedMetadata(r *http.Request, entry metadata.SeriesMetadata) (ScrapeResult, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return ScrapeResult{}, err
	}
	// force 让用户能把「拒绝过的提案」重新加回队列。没有这个出口，一旦误拒就是死胡同：
	// 之后每次刮削都会被去重挡下，同一份数据再也进不来。
	forced, err := parseQueryBool(r, "force")
	if err != nil {
		return ScrapeResult{}, err
	}
	providerName, err := querySourceName(r)
	if err != nil {
		return ScrapeResult{}, err
	}
	series, err := c.seriesOf(r.Context(), seriesID)
	if err != nil {
		return ScrapeResult{}, err
	}
	queued, err := c.proposals.Queue(r.Context(), series, &entry, providerName, series.Name,
		proposal.QueueOptions{IgnoreRejected: forced})
	if err != nil {
		return ScrapeResult{}, err
	}
	return scrapeResultOf(queued), nil
}

// scrapeSeriesMetadata asks one source for the series by its title and queues what it finds for
// review.
func (c *providerHTTP) scrapeSeriesMetadata(r *http.Request, in ScrapeRequest) (ScrapeResult, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return ScrapeResult{}, err
	}
	forced, err := parseQueryBool(r, "force")
	if err != nil {
		return ScrapeResult{}, err
	}
	if !metadata.IsSourceName(in.Provider) {
		return ScrapeResult{}, fmt.Errorf("%w: provider %q", errInvalidBody, in.Provider)
	}
	series, err := c.seriesOf(r.Context(), seriesID)
	if err != nil {
		return ScrapeResult{}, err
	}
	provider := c.getMetadataFetcher(in.Provider)
	searchTitle := seriesSearchTitle(series)
	result, err := provider.FetchSeriesMetadata(requestContextWithLocale(r), searchTitle)
	if err != nil {
		return ScrapeResult{}, metadataSourceFailure(r.Context(), provider.Name(), err)
	}
	if result == nil {
		return ScrapeResult{Outcome: ScrapeNotFound}, nil
	}
	queued, err := c.proposals.Queue(r.Context(), series, result, provider.Name(), searchTitle,
		proposal.QueueOptions{IgnoreRejected: forced})
	if err != nil {
		return ScrapeResult{}, err
	}
	return scrapeResultOf(queued), nil
}

func (c *providerClients) getMetadataSearcher(name string) metadata.Searcher {
	if c.searcherFactory != nil {
		return c.searcherFactory(name)
	}
	return c.sources.metadata(c.currentConfig(), name)
}
