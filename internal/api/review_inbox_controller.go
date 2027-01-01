package api

import (
	"log/slog"
	"net/http"
	"yomifolio/internal/application/identification"
)

// ReviewInboxCounts are the pending counts of the review center's queues.
type ReviewInboxCounts struct {
	Metadata       int64 `json:"metadata"`
	Identification int64 `json:"identification"`
	// KOReader diagnostics are global and excluded from Total.
	KOReaderUnmatched int64 `json:"koreader_unmatched"`
	Total             int64 `json:"total"`
}

// ReviewInboxSummary carries the review center's badges in one read.
type ReviewInboxSummary struct {
	Counts ReviewInboxCounts `json:"counts"`
}

// getReviewInboxSummary returns pending counts across all review categories,
// allowing the unified review center to render badges in a single fetch.
func (c *organizationHTTP) getReviewInboxSummary(r *http.Request) (ReviewInboxSummary, error) {
	ctx := r.Context()
	libraryID, err := reviewLibraryFilter(r)
	if err != nil {
		return ReviewInboxSummary{}, err
	}
	pending, err := c.awaiting(ctx, actingUser(r), identification.AwaitingQuery{LibraryID: libraryID})
	if err != nil {
		return ReviewInboxSummary{}, err
	}
	metadataCount, err := c.proposals.PendingCount(ctx, libraryID)
	if err != nil {
		return ReviewInboxSummary{}, err
	}

	// 这里只返回未匹配总数。账号和设备等明细归管理员的全站检查。
	var koreaderCount int64
	if libraryID == 0 && c.koreaderEnabled() {
		if n, err := c.unmatchedCount(ctx); err != nil {
			// 旁路指标失败不该毁掉主线角标。
			slog.WarnContext(ctx, "Failed to count unmatched KOReader progress for review inbox summary", "error", err)
		} else {
			koreaderCount = n
		}
	}
	return ReviewInboxSummary{Counts: ReviewInboxCounts{
		Metadata:          metadataCount,
		KOReaderUnmatched: koreaderCount,
		Identification:    int64(pending.Total),
		Total:             metadataCount + int64(pending.Total),
	}}, nil
}
