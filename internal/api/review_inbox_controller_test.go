// 本文件是业务回归测试，属于后端 HTTP API 层，负责把前端请求转换为数据库、扫描器、图片处理和元数据服务调用。
// 它通过自动化断言保护对应业务场景在扫描、读取、展示或配置变更后仍保持兼容。
// 维护时应让用例名称、测试数据和断言结果直接反映真实用户流程，而不是只覆盖实现细节。

package api

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"yomifolio/internal/metadata"
)

func TestReviewInboxSummaryAggregatesCounts(t *testing.T) {
	controller, _, lib, seriesA, seriesB := seedAIGroupingReviewFixture(t)

	if _, _, err := controller.createAIGroupingReview(context.Background(), lib.ID, "ollama", []metadata.CandidateSeries{
		{ID: seriesA.ID, Title: seriesA.Name},
		{ID: seriesB.ID, Title: "Beta Title"},
	}, []metadata.AIGroupCollection{
		{Name: "Shared Universe", SeriesIDs: []int64{seriesA.ID, seriesB.ID}},
	}); err != nil {
		t.Fatalf("createAIGroupingReview failed: %v", err)
	}

	var resp ReviewInboxSummary
	adminRoutesOf(t, controller).call(http.MethodGet, "/api/reviews/inbox/summary", http.StatusOK, &resp)
	if resp.Counts.AIGrouping != 1 {
		t.Fatalf("expected ai_grouping count 1, got %+v", resp.Counts)
	}
	if resp.Counts.Total != resp.Counts.Metadata+resp.Counts.AIGrouping {
		t.Fatalf("total mismatch: %+v", resp.Counts)
	}
}

func TestReviewInboxDispatchesByType(t *testing.T) {
	controller, _, lib, seriesA, seriesB := seedAIGroupingReviewFixture(t)

	if _, _, err := controller.createAIGroupingReview(context.Background(), lib.ID, "ollama", []metadata.CandidateSeries{
		{ID: seriesA.ID, Title: seriesA.Name},
		{ID: seriesB.ID, Title: "Beta Title"},
	}, []metadata.AIGroupCollection{
		{Name: "Shared Universe", SeriesIDs: []int64{seriesA.ID, seriesB.ID}},
	}); err != nil {
		t.Fatalf("createAIGroupingReview failed: %v", err)
	}

	admin := adminRoutesOf(t, controller)
	var aiList AIGroupingReviewPage
	admin.call(http.MethodGet, "/api/reviews/inbox?type=ai-grouping&status=pending", http.StatusOK, &aiList)
	if aiList.Total != 1 || len(aiList.Items) != 1 {
		t.Fatalf("expected 1 ai grouping review, got %+v", aiList)
	}

	var metaList MetadataReviewInboxPage
	admin.call(http.MethodGet, "/api/reviews/inbox?type=metadata", http.StatusOK, &metaList)
	if metaList.Total != 0 {
		t.Fatalf("expected 0 metadata reviews, got %+v", metaList)
	}

	if rec := admin.serve(http.MethodGet, "/api/reviews/inbox?type=bogus"); rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), `"code":"invalid_query"`) {
		t.Fatalf("expected 400 invalid_query for unsupported type, got %d %s", rec.Code, rec.Body.String())
	}
}
