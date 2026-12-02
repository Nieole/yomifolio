// Metadata proposals as the browser decides them: through the full route table, signed in as an
// administrator. Outcomes, batch buckets and refusals (code, both languages).

package api

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"yomifolio/internal/database"
)

func TestApplyingAProposalAnswersWhatItWrote(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, review := seedPendingMetadataReview(t, c, store, "Alpha")
	admin := adminRoutesOf(t, c)

	var applied MetadataReviewApplication
	body := admin.call(http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/apply", review.ID), http.StatusOK, &applied)
	if applied.ReviewID != review.ID || applied.Outcome != MetadataReviewApplied || len(applied.AppliedFields) == 0 {
		t.Fatalf("applied=%s", body)
	}
	if !strings.Contains(string(body), `"remaining_fields":[]`) {
		t.Fatalf("a closed proposal leaves no field, answered %s", body)
	}

	_, other := seedPendingMetadataReview(t, c, store, "Beta")
	var rejected MetadataReviewRejection
	admin.call(http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/reject", other.ID), http.StatusOK, &rejected)
	if rejected.ReviewID != other.ID {
		t.Fatalf("rejected=%+v", rejected)
	}
}

func TestABatchDecisionAnswersEveryBucket(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, review := seedPendingMetadataReview(t, c, store, "Alpha")

	rec := adminRoutesOf(t, c).do(http.MethodPost, "/api/metadata/reviews/bulk-reject", "", fmt.Sprintf(`{"review_ids":[%d,%d,0]}`, review.ID, review.ID))
	want := fmt.Sprintf(`{"mode":"all","total":1,"applied":[],"partial":[],"rejected":[%d],"skipped":[],"conflict":[],"failed":[]}`, review.ID)
	if got := strings.TrimSpace(rec.Body.String()); rec.Code != http.StatusOK || got != want {
		t.Fatalf("batch rejection answered %d %s, want %s", rec.Code, got, want)
	}
}

func TestProposalDecisionsRefuseWhatTheyCannotDo(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, review := seedPendingMetadataReview(t, c, store, "Alpha")
	mkTestUser(t, store, "curator", database.RoleAdmin)
	admin := newRouteServer(t, c).signIn("curator")
	reviewPath := func(id int64, action string) string { return fmt.Sprintf("/api/metadata/reviews/%d/%s", id, action) }
	tooMany := make([]int64, maxMetadataReviewBatch+1)
	for i := range tooMany {
		tooMany[i] = int64(i + 1)
	}

	admin.call(http.MethodPost, reviewPath(review.ID, "reject"), nil, http.StatusOK, nil)
	for _, tc := range []struct {
		name, method, path string
		body               any
		status             int
		code, zh, en       string
	}{
		{"apply missing", http.MethodPost, reviewPath(987654, "apply"), nil, http.StatusNotFound, "metadata_review_not_found", "这条元数据提案不存在，可能已随系列一起删除。", "This metadata proposal does not exist; it may have been deleted with its series."},
		{"reject missing", http.MethodPost, reviewPath(987654, "reject"), nil, http.StatusNotFound, "metadata_review_not_found", "这条元数据提案不存在，可能已随系列一起删除。", "This metadata proposal does not exist; it may have been deleted with its series."},
		{"apply decided", http.MethodPost, reviewPath(review.ID, "apply"), nil, http.StatusConflict, "metadata_review_not_pending", "这条元数据提案已经处理过了（可能在另一个标签页），刷新后再看。", "This metadata proposal has already been handled (perhaps in another tab). Refresh to see where it stands."},
		{"reject decided", http.MethodPost, reviewPath(review.ID, "reject"), nil, http.StatusConflict, "metadata_review_not_pending", "这条元数据提案已经处理过了（可能在另一个标签页），刷新后再看。", "This metadata proposal has already been handled (perhaps in another tab). Refresh to see where it stands."},
		{"bad id", http.MethodPost, "/api/metadata/reviews/abc/apply", nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"unknown mode", http.MethodPost, "/api/metadata/reviews/bulk-apply", map[string]any{"review_ids": []int64{review.ID}, "mode": "some"}, http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
		{"no proposals", http.MethodPost, "/api/metadata/reviews/bulk-reject", map[string]any{"review_ids": []int64{0}}, http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
		{"too many", http.MethodPost, "/api/metadata/reviews/bulk-apply", map[string]any{"review_ids": tooMany}, http.StatusBadRequest, "metadata_review_batch_too_large", "一次最多处理 100 条提案，请分批提交。", "At most 100 proposals can be handled at once; submit them in batches."},
		{"bad limit", http.MethodGet, "/api/metadata/reviews?limit=101", nil, http.StatusBadRequest, "invalid_query", "参数无效：查询参数的取值不对。", "Invalid parameter: a query parameter has an invalid value."},
		{"bad library", http.MethodGet, "/api/metadata/reviews?library_id=abc", nil, http.StatusBadRequest, "invalid_query", "参数无效：查询参数的取值不对。", "Invalid parameter: a query parameter has an invalid value."},
		{"bad series", http.MethodGet, "/api/series/0/metadata-review", nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			answer := admin.refused(tc.method, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("%q / %q", answer.ZH, answer.EN)
			}
		})
	}
}
