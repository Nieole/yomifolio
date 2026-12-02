package api

import (
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"yomifolio/internal/database"
)

// ReviewInboxCounts are the pending counts of the review center's queues.
type ReviewInboxCounts struct {
	Metadata   int64 `json:"metadata"`
	AIGrouping int64 `json:"ai_grouping"`
	// KOReaderUnmatched 是 KOReader 同步进度里匹配不到本地书籍的条数。
	//
	// 它是**诊断类**待处理项，不是审核项：没有 pending -> applied/rejected 的逐条状态机，
	// 处理入口在设置页的重建索引/重关联与 Organize 健康报告。
	// 因此**刻意不计入 Total**——Dashboard 的「有 N 条待审核」横幅只读 Total，
	// 混进一个不会随审核动作下降的数会让横幅常亮，点进去还无事可做。
	KOReaderUnmatched int64 `json:"koreader_unmatched"`
	// Total 只累加「能逐条 apply/reject」的两类，是待审核横幅的唯一来源。
	Total int64 `json:"total"`
}

// ReviewInboxSummary carries the review center's badges in one read.
type ReviewInboxSummary struct {
	Counts ReviewInboxCounts `json:"counts"`
}

// getReviewInboxSummary returns pending counts across all review categories,
// allowing the unified review center to render badges in a single fetch.
func (c *organizationHTTP) getReviewInboxSummary(r *http.Request) (ReviewInboxSummary, error) {
	ctx := r.Context()
	metadataCount, err := c.proposals.PendingCount(ctx)
	if err != nil {
		return ReviewInboxSummary{}, err
	}
	aiCount, err := c.groupingQueries.CountAIGroupingReviews(ctx, database.CountAIGroupingReviewsParams{Status: string(AIGroupingPending)})
	if err != nil {
		return ReviewInboxSummary{}, err
	}

	// 只按 KOReader 是否启用门控，与 health_controller.go 的 SkipKOReader 完全同口径
	// ——同一个数字（koreader_progress.book_id IS NULL 的全局计数）经 /api/health/report
	// 本来就对所有登录用户可见，这里再加角色门控不增加任何安全性，只会让 /organize 与
	// /reviews 显示互相矛盾的数。若确实认为它不该对普通用户可见，那是健康报告与
	// /organize 入口的独立问题，得在那两处收口，不能在这里单点「假装收口」。
	var koreaderCount int64
	if c.koreaderEnabled() {
		if n, err := c.unmatchedCount(ctx); err != nil {
			// 旁路指标失败不该毁掉主线角标：metadata / ai_grouping 才是审核中心的主体。
			slog.WarnContext(ctx, "Failed to count unmatched KOReader progress for review inbox summary", "error", err)
		} else {
			koreaderCount = n
		}
	}
	return ReviewInboxSummary{Counts: ReviewInboxCounts{
		Metadata:          metadataCount,
		AIGrouping:        aiCount,
		KOReaderUnmatched: koreaderCount,
		Total:             metadataCount + aiCount,
	}}, nil
}

// listReviewInbox dispatches by ?type= to the listing of one review queue.
func (c *organizationHTTP) listReviewInbox(w http.ResponseWriter, r *http.Request) {
	route := &typedRoute{status: http.StatusOK, refusals: reviewRefusals}
	switch kind := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("type"))); kind {
	case "", "metadata":
		route.serve = func(_ http.ResponseWriter, r *http.Request) (any, error) { return c.listMetadataReviewInbox(r) }
	case "ai-grouping", "ai_grouping":
		route.serve = func(_ http.ResponseWriter, r *http.Request) (any, error) { return c.listAIGroupingReviews(r) }
	default:
		writeRefusal(w, r, nil, fmt.Errorf("%w: type %q", errInvalidQuery, kind))
		return
	}
	route.ServeHTTP(w, r)
}
