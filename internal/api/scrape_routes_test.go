// Metadata sources and scraping as the browser reaches them: through the full route table, signed in
// as an administrator, against controlled sources. Views, success statuses, the scrape outcome enum
// and refusals in both languages.

package api

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strconv"
	"strings"
	"syscall"
	"testing"

	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

// scrapeRoutes serves the fixture's route table with an administrator signed in and a library,
// series and book seeded.
func scrapeRoutes(t *testing.T) (*apiFixture, *routeSession, database.Series) {
	t.Helper()
	c, store, _, rootDir := newTestController(t)
	mkTestUser(t, store, "curator", database.RoleAdmin)
	_, series, _ := seedBookFixture(t, store, rootDir, "Lib", "Series Alpha", "Alpha 01.cbz", 12)
	return c, newRouteServer(t, c).signIn("curator"), series
}

// controlledSource answers lookups and searches with what the test sets, and remembers the query.
type controlledSource struct {
	result  *metadata.SeriesMetadata
	results []*metadata.SeriesMetadata
	total   int
	err     error

	query         string
	limit, offset int
}

func (*controlledSource) Name() string { return "controlled" }

func (s *controlledSource) FetchSeriesMetadata(_ context.Context, title string) (*metadata.SeriesMetadata, error) {
	s.query = title
	return s.result, s.err
}

func (s *controlledSource) SearchMetadata(_ context.Context, title string, limit, offset int) ([]*metadata.SeriesMetadata, int, error) {
	s.query, s.limit, s.offset = title, limit, offset
	return s.results, s.total, s.err
}

func (c *apiFixture) useSource(source *controlledSource) {
	c.providers.fetcherFactory = func(string) metadata.Fetcher { return source }
	c.providers.searcherFactory = func(string) metadata.Searcher { return source }
}

func TestMetadataProvidersListTheConfiguredSourcesThenTheLLM(t *testing.T) {
	_, admin, _ := scrapeRoutes(t)

	var providers []MetadataProvider
	admin.call(http.MethodGet, "/api/metadata/providers", nil, http.StatusOK, &providers)
	ids := map[string]bool{}
	for _, provider := range providers {
		ids[provider.ID] = true
		if provider.Name == "" {
			t.Errorf("provider %q has no name", provider.ID)
		}
	}
	if len(providers) == 0 || providers[0].ID != "bangumi" || providers[len(providers)-1].ID != "llm" {
		t.Fatalf("providers=%+v, want bangumi first and llm last", providers)
	}
	for _, want := range []string{"anilist", "mangadex"} {
		if !ids[want] {
			t.Errorf("provider %q missing: %+v", want, providers)
		}
	}
	// A source that needs a key the configuration lacks is not offered.
	if ids["myanimelist"] || ids["comicvine"] {
		t.Fatalf("key-gated providers listed without their keys: %+v", providers)
	}
}

func TestAMetadataLookupSaysWhetherTheSourceFoundTheTitle(t *testing.T) {
	c, admin, _ := scrapeRoutes(t)
	source := &controlledSource{result: &metadata.SeriesMetadata{Title: "Found Title", Summary: "Plot", SourceID: 7, SourceURL: "https://example.test/7", Tags: []string{"drama"}}}
	c.useSource(source)

	var found MetadataMatch
	admin.call(http.MethodGet, "/api/metadata/search?q=Alpha&provider=anilist", nil, http.StatusOK, &found)
	if !found.Found || found.Provider != "controlled" || found.Title != "Found Title" || found.SourceID != 7 || found.SourceURL != "https://example.test/7" || source.query != "Alpha" {
		t.Fatalf("found=%+v query=%q", found, source.query)
	}

	source.result = nil
	var missing map[string]any
	admin.call(http.MethodGet, "/api/metadata/search?q=Nothing", nil, http.StatusOK, &missing)
	if missing["found"] != false || missing["provider"] != "controlled" {
		t.Fatalf("not found=%v", missing)
	}
	if tags, ok := missing["tags"].([]any); !ok || len(tags) != 0 {
		t.Fatalf("a lookup that found nothing answers tags %v, want []", missing["tags"])
	}
}

func TestAMetadataLookupIsRefusedWithoutAQuery(t *testing.T) {
	_, admin, _ := scrapeRoutes(t)
	admin.refused(http.MethodGet, "/api/metadata/search", nil, http.StatusBadRequest, "invalid_query")
}

// TestAFailingSourceSaysWhyWithoutItsOwnWords: each way a source fails has its code and both
// languages; what the source itself said stays in the server log.
func TestAFailingSourceSaysWhyWithoutItsOwnWords(t *testing.T) {
	const secret = "kaboom at https://internal.example/?api_key=sk-secret"
	for _, tc := range []struct {
		name   string
		err    error
		code   string
		zh, en string
	}{
		{
			name: "the source refuses the key", err: &metadata.StatusError{Provider: "comicvine", Status: http.StatusUnauthorized, Body: secret},
			code: "metadata_source_auth_failed",
			zh:   "元数据来源拒绝了凭据，或这个来源需要的凭据还没配置：请检查设置里这个来源的密钥。",
			en:   "The metadata source rejected the credentials, or the credentials it needs are not configured: check this source's key in the settings.",
		},
		{
			name: "the source wants a credential nobody set", err: fmt.Errorf("myanimelist: client id %w", metadata.ErrCredentialsMissing),
			code: "metadata_source_auth_failed",
			zh:   "元数据来源拒绝了凭据，或这个来源需要的凭据还没配置：请检查设置里这个来源的密钥。",
			en:   "The metadata source rejected the credentials, or the credentials it needs are not configured: check this source's key in the settings.",
		},
		{
			name: "nothing answers", err: fmt.Errorf("bangumi: request failed: %w", &net.OpError{Op: "dial", Net: "tcp", Err: syscall.ECONNREFUSED}),
			code: "metadata_source_unreachable",
			zh:   "连不上元数据来源，或等它答复超时：请检查服务器的网络，稍后重试。",
			en:   "Could not reach the metadata source, or it did not answer in time: check the server's network and try again later.",
		},
		{
			name: "the source throttles", err: &metadata.StatusError{Provider: "anilist", Status: http.StatusTooManyRequests, Body: secret},
			code: "metadata_source_rate_limited",
			zh:   "元数据来源限制了请求频率：请过一会再试。",
			en:   "The metadata source is limiting how often it may be asked: try again in a while.",
		},
		{
			name: "the source answers an error", err: &metadata.StatusError{Provider: "mangadex", Status: http.StatusBadGateway, Body: secret},
			code: "metadata_source_upstream_error",
			zh:   "元数据来源答复了错误或读不懂的内容：请稍后重试，或换一个来源，详情记在服务端日志里。",
			en:   "The metadata source answered with an error or something unreadable: try again later or pick another source. The server log has the details.",
		},
		{
			name: "the model is missing", err: &metadata.StatusError{Provider: "ollama", Status: http.StatusNotFound, Body: `model "fake" not found, ` + secret},
			code: "metadata_source_model_not_found",
			zh:   "LLM 服务上找不到设置的模型：请检查设置里的模型名；用 Ollama 时要先拉取模型。",
			en:   "The LLM service has no such model: check the model name in the settings; with Ollama, pull the model first.",
		},
		{
			name: "it fails some other way", err: errors.New(secret),
			code: "metadata_source_failed",
			zh:   "元数据来源没有正常应答，请稍后重试或换一个来源，原因记在服务端日志里。",
			en:   "The metadata source did not answer properly. Try again later or pick another source; the server log has the reason.",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, admin, series := scrapeRoutes(t)
			c.useSource(&controlledSource{err: tc.err})

			for _, path := range []string{"/api/metadata/search?q=Alpha", seriesPath(series.ID, "/scrape-search")} {
				answer := admin.refused(http.MethodGet, path, nil, http.StatusInternalServerError, tc.code)
				if answer.ZH != tc.zh || answer.EN != tc.en {
					t.Fatalf("%s %s reads %q / %q", path, tc.code, answer.ZH, answer.EN)
				}
				if body := fmt.Sprint(answer.Body); strings.Contains(body, "kaboom") || strings.Contains(body, "sk-secret") {
					t.Fatalf("%s carries the source's own words: %s", path, body)
				}
			}
			admin.refused(http.MethodPost, seriesPath(series.ID, "/scrape"), nil, http.StatusInternalServerError, tc.code)
		})
	}
}

func TestScrapeCandidatesSearchTheSeriesTitleUnlessAskedOtherwise(t *testing.T) {
	c, admin, series := scrapeRoutes(t)
	source := &controlledSource{results: []*metadata.SeriesMetadata{{Title: "Candidate", SourceID: 3}}, total: 72}
	c.useSource(source)

	var candidates ScrapeCandidates
	admin.call(http.MethodGet, seriesPath(series.ID, "/scrape-search?provider=mangadex"), nil, http.StatusOK, &candidates)
	if source.query != series.Name || candidates.Provider != "controlled" || candidates.Total != 72 || candidates.Limit != 20 || candidates.Offset != 0 ||
		len(candidates.Results) != 1 || candidates.Results[0].Title != "Candidate" {
		t.Fatalf("candidates=%+v query=%q", candidates, source.query)
	}

	// At the caps the source is asked for a page of 50 from offset 1000, as answered; past them the
	// search is refused (TestQueryParametersGivenButUnreadableAreRefused).
	admin.call(http.MethodGet, seriesPath(series.ID, "/scrape-search?q=Other&limit=50&offset=1000"), nil, http.StatusOK, &candidates)
	if source.query != "Other" || source.limit != 50 || source.offset != 1000 || candidates.Limit != 50 || candidates.Offset != 1000 {
		t.Fatalf("at the caps=%+v source limit=%d offset=%d", candidates, source.limit, source.offset)
	}

	source.results = nil
	body := admin.call(http.MethodGet, seriesPath(series.ID, "/scrape-search?q=Nothing"), nil, http.StatusOK, nil)
	if !strings.Contains(string(body), `"results":[]`) {
		t.Fatalf("no candidates answers %s, want results []", body)
	}
}

// The page says where the next page starts, and that there is none past the source's last candidate
// or past the offset a search may ask for, so the page never asks for a page the search refuses.
func TestScrapeCandidatesSayWhereTheNextPageStarts(t *testing.T) {
	c, admin, series := scrapeRoutes(t)
	source := &controlledSource{results: []*metadata.SeriesMetadata{{Title: "Candidate"}}, total: 5000}
	c.useSource(source)

	for _, tc := range []struct {
		query string
		total int
		next  *int
	}{
		{"offset=0", 5000, ptrTo(20)},
		{"offset=980", 5000, ptrTo(1000)},
		{"offset=1000", 5000, nil},
		{"offset=990&limit=5", 5000, ptrTo(995)},
		{"offset=40", 60, nil},
		{"offset=20", 60, ptrTo(40)},
	} {
		source.total = tc.total
		var candidates ScrapeCandidates
		admin.call(http.MethodGet, seriesPath(series.ID, "/scrape-search?"+tc.query), nil, http.StatusOK, &candidates)
		if (candidates.NextOffset == nil) != (tc.next == nil) || (tc.next != nil && *candidates.NextOffset != *tc.next) {
			t.Fatalf("%s of %d: next_offset %v, want %v", tc.query, tc.total, candidates.NextOffset, tc.next)
		}
	}
	body := admin.call(http.MethodGet, seriesPath(series.ID, "/scrape-search?offset=1000"), nil, http.StatusOK, nil)
	if !strings.Contains(string(body), `"next_offset":null`) {
		t.Fatalf("the last page answers %s, want next_offset null", body)
	}
}

func TestScrapeCandidatesAreRefusedForBadParametersAMissingSeriesOrAFailedSource(t *testing.T) {
	c, admin, series := scrapeRoutes(t)
	source := &controlledSource{}
	c.useSource(source)

	admin.refused(http.MethodGet, "/api/series/0/scrape-search", nil, http.StatusBadRequest, "invalid_id")
	admin.refused(http.MethodGet, "/api/series/999999/scrape-search", nil, http.StatusNotFound, "series_not_found")
	for _, bad := range []string{"limit=many", "limit=0", "offset=-1"} {
		admin.refused(http.MethodGet, seriesPath(series.ID, "/scrape-search?"+bad), nil, http.StatusBadRequest, "invalid_query")
	}
	source.err = errors.New("timeout")
	admin.refused(http.MethodGet, seriesPath(series.ID, "/scrape-search"), nil, http.StatusInternalServerError, "metadata_source_failed")
}

// sourceEntry is a source's entry that differs from a freshly seeded series.
func sourceEntry() *metadata.SeriesMetadata {
	return &metadata.SeriesMetadata{Provider: "bangumi", Title: "External Title", Summary: "External summary", SourceID: 99, SourceURL: "https://bgm.tv/subject/99", Confidence: 0.8}
}

// applyScrape posts entry to scrape-apply for series; query is appended after provider=bangumi.
func applyScrape(admin *routeSession, seriesID int64, entry *metadata.SeriesMetadata, query string) ScrapeResult {
	var out ScrapeResult
	admin.call(http.MethodPost, seriesPath(seriesID, "/scrape-apply?provider=bangumi"+query), entry, http.StatusOK, &out)
	return out
}

func TestApplyingAScrapedEntryQueuesAReviewOnce(t *testing.T) {
	_, admin, series := scrapeRoutes(t)

	first := applyScrape(admin, series.ID, sourceEntry(), "")
	if first.Outcome != ScrapeQueued || first.ReviewID == nil || *first.ReviewID <= 0 || first.FieldCount == 0 {
		t.Fatalf("first apply=%+v, want queued with its review and fields", first)
	}

	body := admin.call(http.MethodPost, seriesPath(series.ID, "/scrape-apply?provider=bangumi"), sourceEntry(), http.StatusOK, nil)
	if !strings.Contains(string(body), `"outcome":"duplicate_ignored"`) || !strings.Contains(string(body), `"review_id":null`) {
		t.Fatalf("the same entry again answers %s, want duplicate_ignored without a review", body)
	}
}

// TestApplyingAScrapedEntrySaysWhyNothingWasQueued: every outcome but queued is benign and names its
// own reason; telling "you rejected this before" apart from "already queued" is what lets the page
// offer the force retry.
func TestApplyingAScrapedEntrySaysWhyNothingWasQueued(t *testing.T) {
	tests := []struct {
		name string
		want ScrapeOutcome
		// arrange sets the library up and returns the entry to apply.
		arrange func(t *testing.T, store database.Store, admin *routeSession, series database.Series) *metadata.SeriesMetadata
	}{
		{
			name: "the entry matches the series",
			want: ScrapeNoChanges,
			arrange: func(*testing.T, database.Store, *routeSession, database.Series) *metadata.SeriesMetadata {
				return &metadata.SeriesMetadata{Provider: "bangumi", Title: "Series Alpha", SourceID: 99}
			},
		},
		{
			name: "every differing field is locked",
			want: ScrapeAllLocked,
			arrange: func(t *testing.T, store database.Store, _ *routeSession, series database.Series) *metadata.SeriesMetadata {
				lockSeriesFields(t, store, series.ID, "title")
				return &metadata.SeriesMetadata{Provider: "bangumi", Title: "A Different Title", SourceID: 99}
			},
		},
		{
			name: "the owner rejected the same entry before",
			want: ScrapeRejectedBefore,
			arrange: func(t *testing.T, _ database.Store, admin *routeSession, series database.Series) *metadata.SeriesMetadata {
				queued := applyScrape(admin, series.ID, sourceEntry(), "")
				admin.call(http.MethodPost, "/api/metadata/reviews/"+strconv.FormatInt(*queued.ReviewID, 10)+"/reject", nil, http.StatusOK, nil)
				return sourceEntry()
			},
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			c, admin, series := scrapeRoutes(t)
			got := applyScrape(admin, series.ID, tc.arrange(t, c.store, admin, series), "")
			if got.Outcome != tc.want || got.ReviewID != nil || got.FieldCount != 0 {
				t.Fatalf("apply=%+v, want %q without a review", got, tc.want)
			}
		})
	}
}

// TestForceQueuesAnEntryTheOwnerRejectedBefore: force is the page's "queue it anyway" after a
// mistaken rejection; without it the same entry never comes back.
func TestForceQueuesAnEntryTheOwnerRejectedBefore(t *testing.T) {
	_, admin, series := scrapeRoutes(t)
	queued := applyScrape(admin, series.ID, sourceEntry(), "")
	admin.call(http.MethodPost, "/api/metadata/reviews/"+strconv.FormatInt(*queued.ReviewID, 10)+"/reject", nil, http.StatusOK, nil)

	if forced := applyScrape(admin, series.ID, sourceEntry(), "&force=1"); forced.Outcome != ScrapeQueued || forced.ReviewID == nil {
		t.Fatalf("forced apply=%+v, want queued", forced)
	}
	admin.refused(http.MethodPost, seriesPath(series.ID, "/scrape-apply?force=perhaps"), sourceEntry(), http.StatusBadRequest, "invalid_query")
}

func TestApplyingAScrapedEntryIsRefusedForABadBodyOrAMissingSeries(t *testing.T) {
	_, admin, series := scrapeRoutes(t)
	admin.refused(http.MethodPost, seriesPath(series.ID, "/scrape-apply"), "{", http.StatusBadRequest, "invalid_body")
	admin.refused(http.MethodPost, "/api/series/999999/scrape-apply", sourceEntry(), http.StatusNotFound, "series_not_found")
	admin.refused(http.MethodPost, "/api/series/x/scrape-apply", sourceEntry(), http.StatusBadRequest, "invalid_id")
}

func TestScrapingASeriesAsksTheSourceForItsTitleAndQueuesWhatItFinds(t *testing.T) {
	c, admin, series := scrapeRoutes(t)
	source := &controlledSource{result: sourceEntry()}
	c.useSource(source)

	var scraped ScrapeResult
	admin.call(http.MethodPost, seriesPath(series.ID, "/scrape"), map[string]string{"provider": "llm"}, http.StatusOK, &scraped)
	if source.query != series.Name || scraped.Outcome != ScrapeQueued || scraped.ReviewID == nil || scraped.FieldCount == 0 {
		t.Fatalf("scraped=%+v query=%q", scraped, source.query)
	}

	// The body is optional: the default source is asked.
	admin.call(http.MethodPost, seriesPath(series.ID, "/scrape"), nil, http.StatusOK, &scraped)
	if scraped.Outcome != ScrapeDuplicateIgnored {
		t.Fatalf("scraping the same entry again=%+v, want duplicate_ignored", scraped)
	}

	source.result = nil
	admin.call(http.MethodPost, seriesPath(series.ID, "/scrape"), nil, http.StatusOK, &scraped)
	if scraped.Outcome != ScrapeNotFound || scraped.ReviewID != nil {
		t.Fatalf("a source that found nothing=%+v, want not_found", scraped)
	}
}

func TestScrapingASeriesIsRefusedForAMissingSeriesOrAFailedSource(t *testing.T) {
	c, admin, series := scrapeRoutes(t)
	c.useSource(&controlledSource{err: errors.New("connection refused")})
	admin.refused(http.MethodPost, "/api/series/999999/scrape", nil, http.StatusNotFound, "series_not_found")
	admin.refused(http.MethodPost, seriesPath(series.ID, "/scrape"), nil, http.StatusInternalServerError, "metadata_source_failed")
	admin.refused(http.MethodPost, seriesPath(series.ID, "/scrape?force=sometimes"), nil, http.StatusBadRequest, "invalid_query")
}

// TestAnUnknownSourceIsRefusedRatherThanAskingTheDefault: a provider the server does not know is a
// mistake, never a quiet search of Bangumi.
func TestAnUnknownSourceIsRefusedRatherThanAskingTheDefault(t *testing.T) {
	c, admin, series := scrapeRoutes(t)
	source := &controlledSource{result: sourceEntry(), results: []*metadata.SeriesMetadata{sourceEntry()}, total: 1}
	c.useSource(source)

	admin.refused(http.MethodGet, "/api/metadata/search?q=Alpha&provider=nowhere", nil, http.StatusBadRequest, "invalid_query")
	admin.refused(http.MethodGet, seriesPath(series.ID, "/scrape-search?provider=nowhere"), nil, http.StatusBadRequest, "invalid_query")
	admin.refused(http.MethodPost, seriesPath(series.ID, "/scrape-apply?provider=nowhere"), sourceEntry(), http.StatusBadRequest, "invalid_query")
	admin.refused(http.MethodPost, seriesPath(series.ID, "/scrape"), map[string]string{"provider": "nowhere"}, http.StatusBadRequest, "invalid_body")
	if source.query != "" {
		t.Fatalf("an unknown source still asked one for %q", source.query)
	}

	// Spellings the server resolves are sources: a model alias, a key in another case, a catalogue spelling.
	for _, known := range []string{"ollama", "AniList", "mal", "comic-vine", "bgm"} {
		admin.call(http.MethodGet, "/api/metadata/search?q=Alpha&provider="+known, nil, http.StatusOK, nil)
	}
}

func ptrTo[T any](v T) *T { return &v }
