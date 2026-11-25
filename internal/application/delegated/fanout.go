package delegated

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"yomifolio/internal/config"
	"yomifolio/internal/metadata"
)

// Source page statuses reported by a fan-out.
const (
	SourceAvailable       = "available"
	SourceFailed          = "failed"
	SourceInvalidResponse = "invalid_response"
	SourceTooLarge        = "too_large"
)

// SourceCandidate is one result of a source page, named source:index.
type SourceCandidate struct {
	ID       string                  `json:"candidate_id"`
	Metadata metadata.SeriesMetadata `json:"metadata"`
}

// SourcePage is one source's answer to a fan-out page request.
type SourcePage struct {
	Source     string            `json:"source"`
	Status     string            `json:"status"`
	Total      int               `json:"total"`
	NextOffset *int              `json:"next_offset,omitempty"`
	Candidates []SourceCandidate `json:"candidates"`
	// Truncated means the offset bound prevents continuation, not source exhaustion.
	Truncated bool `json:"truncated,omitempty"`
}

// SourceQuery is one page request sent to every catalog source.
type SourceQuery struct {
	Text   string
	Limit  int
	Offset int
}

// CatalogSources lists the catalog sources searched under cfg; the LLM is never one.
func CatalogSources(cfg config.Config) []string {
	names := []string{"bangumi", "anilist", "mangadex"}
	if strings.TrimSpace(cfg.Scrapers.MALClientID) != "" {
		names = append(names, "myanimelist")
	}
	if strings.TrimSpace(cfg.Scrapers.ComicVineAPIKey) != "" {
		names = append(names, "comicvine")
	}
	return names
}

// FanOutSources searches each catalog source in turn and holds no search state.
// check runs before and after every source request; its error aborts the fan-out.
// record receives each validated page and returns the page actually kept, which
// may be downgraded (for example to SourceTooLarge); it reports the kept-available count.
func FanOutSources(ctx context.Context, cfg config.Config, source func(config.Config, string) metadata.Provider, q SourceQuery, check func(context.Context) error, record func(i, n int, page SourcePage) SourcePage) (int, error) {
	names := CatalogSources(cfg)
	successes := 0
	for i, name := range names {
		if err := check(ctx); err != nil {
			return successes, err
		}
		var results []*metadata.SeriesMetadata
		var total int
		fetchErr := ErrInvalid
		if p := source(cfg, name); p != nil {
			results, total, fetchErr = p.SearchMetadata(ctx, q.Text, q.Limit, q.Offset)
		}
		if err := check(ctx); err != nil {
			return successes, err
		}
		if kept := record(i, len(names), sourcePage(name, q, results, total, fetchErr)); kept.Status == SourceAvailable {
			successes++
		}
	}
	return successes, nil
}

// sourcePage validates one source response and snapshots its results.
func sourcePage(name string, q SourceQuery, results []*metadata.SeriesMetadata, total int, fetchErr error) SourcePage {
	page := SourcePage{Source: name, Status: SourceFailed, Candidates: []SourceCandidate{}}
	if fetchErr != nil || len(results) > q.Limit || total < 0 {
		return page
	}
	page.Status = SourceAvailable
	page.Total = total
	for j, result := range results {
		if result == nil || result.MatchEvidence != nil || result.SourceID < 0 || result.VolumeCount < 0 || result.Rating < 0 || result.Rating > 10 {
			return SourcePage{Source: name, Status: SourceInvalidResponse, Total: total, Candidates: []SourceCandidate{}}
		}
		raw, e := json.Marshal(result)
		if e != nil || len(raw) > 32<<10 || len(result.Tags) > 100 || len(result.Authors) > 100 {
			return SourcePage{Source: name, Status: SourceInvalidResponse, Total: total, Candidates: []SourceCandidate{}}
		}
		// Snapshot the source result; neither candidate IDs nor URLs are fetch inputs.
		var snapshot metadata.SeriesMetadata
		_ = json.Unmarshal(raw, &snapshot)
		snapshot.Provider = name
		page.Candidates = append(page.Candidates, SourceCandidate{ID: fmt.Sprintf("%s:%d", name, j), Metadata: snapshot})
	}
	if q.Offset+len(results) < total && len(results) > 0 {
		next := q.Offset + q.Limit
		if next <= 1000 {
			page.NextOffset = &next
		} else {
			page.Truncated = true
		}
	}
	return page
}
