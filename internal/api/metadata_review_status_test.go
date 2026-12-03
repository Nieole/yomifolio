// 本文件守四条终态推进路径的**传输语义**：撞上已进终态的提案，单条一律回 409、批量落
// conflict 桶。前端按状态码与桶分支——把冲突报成 500 会让用户看到「服务器错误」，报成 200
// 或混进 failed 则分别让界面以为处理成功了、以为出了故障。
//
// 终态本身的不变量（时间戳不得同时非空、冲突时整体回滚）归 internal/proposal 的裁决用例。

package api

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/proposal"
)

// seedPendingMetadataReview 造一个系列 + 一条待裁决的提案。
func seedPendingMetadataReview(t *testing.T, controller *apiFixture, store database.Store, name string) (database.Series, database.MetadataReview) {
	t.Helper()
	_, series, _ := seedBookFixture(t, store, t.TempDir(), "Lib-"+name, name, "book-"+name+".cbz", 10)

	queued, err := controller.proposals.Queue(context.Background(), series, &metadata.SeriesMetadata{
		Title:      "External " + name,
		Publisher:  "External Publisher",
		Summary:    "External summary",
		SourceID:   1,
		SourceURL:  "https://example.test/" + name,
		Provider:   "bangumi",
		Confidence: 0.7,
	}, "bangumi", name, proposal.QueueOptions{})
	if err != nil {
		t.Fatalf("入队: %v", err)
	}
	if queued.Status != proposal.QueueQueued {
		t.Fatalf("入队得到 status=%q，用例需要一条新建的提案", queued.Status)
	}
	return series, queued.Proposal
}

// TestMetadataReviewTerminalStatusIsGuarded 钉住单条入口的 409。
//
// 播种一律走 HTTP handler 而不是 store 方法：这样把修复回滚做缺陷还原时，用例是以
// **断言失败**报红，而不是因为 store 方法改了名而编译不过——后者证明不了任何事。
func TestMetadataReviewTerminalStatusIsGuarded(t *testing.T) {
	cases := []struct {
		name     string
		seed     string // 先把提案推到的终态：applied / rejected / ""（保持待裁决）
		action   string // 随后执行的动作：apply / reject
		wantCode int
	}{
		{"已应用后再拒绝", "applied", "reject", http.StatusConflict},
		{"已拒绝后再应用", "rejected", "apply", http.StatusConflict},
		{"已拒绝后再拒绝", "rejected", "reject", http.StatusConflict},
		{"已应用后再应用", "applied", "apply", http.StatusConflict},
		{"待裁决时正常拒绝", "", "reject", http.StatusOK},
		{"待裁决时正常应用", "", "apply", http.StatusOK},
	}
	const preempted = `"code":"metadata_review_not_pending"`

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			controller, store, _, _ := newTestController(t)
			_, review := seedPendingMetadataReview(t, controller, store, "Series-"+tc.name)

			invoke := func(action string) *httptest.ResponseRecorder {
				return adminRoutesOf(t, controller).serve(http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/%s", review.ID, action))
			}

			if tc.seed != "" {
				seedAction := "apply"
				if tc.seed == "rejected" {
					seedAction = "reject"
				}
				if rec := invoke(seedAction); rec.Code != http.StatusOK {
					t.Fatalf("播种 %s 失败：HTTP %d %s", tc.seed, rec.Code, rec.Body.String())
				}
			}

			rec := invoke(tc.action)
			if rec.Code != tc.wantCode {
				t.Fatalf("%s 返回 %d，期望 %d（body=%s）", tc.action, rec.Code, tc.wantCode, rec.Body.String())
			}
			if tc.wantCode == http.StatusConflict && !strings.Contains(rec.Body.String(), preempted) {
				t.Fatalf("%s 被抢先的答复 %s 缺 %s", tc.action, rec.Body.String(), preempted)
			}
		})
	}
}

// invokeBulk 让两个批量入口共用同一段请求构造与解析，断言因此只落在归桶上。
func invokeBulk(t *testing.T, controller *apiFixture, action string, ids ...int64) MetadataReviewBatchResult {
	t.Helper()
	return decideReviews(t, controller, "/api/metadata/reviews/bulk-"+action, MetadataReviewBatch{ReviewIDs: ids, Mode: MetadataReviewAllFields})
}

// TestBulkMetadataReviewPutsPreemptedInConflict 钉住批量入口对已进终态提案的归桶：
// 单独落 conflict 而不进 failed。被别人抢先是日常情形，混进 failed 会让
// 用户为一堆并没有坏掉的东西看到红色的失败提示。
func TestBulkMetadataReviewPutsPreemptedInConflict(t *testing.T) {
	for _, action := range []string{"apply", "reject"} {
		t.Run(action, func(t *testing.T) {
			controller, store, _, _ := newTestController(t)
			_, review := seedPendingMetadataReview(t, controller, store, "Bulk-"+action)

			// 先把它拒了，等价于另一个标签页抢先处理。
			adminRoutesOf(t, controller).call(http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/reject", review.ID), http.StatusOK, nil)

			resp := invokeBulk(t, controller, action, review.ID)
			if len(resp.Conflict) != 1 || resp.Conflict[0] != review.ID {
				t.Fatalf("批量%s 的响应 = %+v，期望被抢先的那条落 conflict", action, resp)
			}
			if len(resp.Failed) != 0 {
				t.Fatalf("批量%s 的响应 = %+v，被抢先不是故障，不该落 failed", action, resp)
			}
		})
	}
}

// TestBulkMetadataReviewPutsMissingInFailed 钉住 failed 收窄后仍收住的那一类：提案查不到。
// 它与被抢先不同——库里根本没有这一行，调用方的入参就是坏的。
func TestBulkMetadataReviewPutsMissingInFailed(t *testing.T) {
	for _, action := range []string{"apply", "reject"} {
		t.Run(action, func(t *testing.T) {
			controller, _, _, _ := newTestController(t)

			resp := invokeBulk(t, controller, action, 987654)
			if len(resp.Failed) != 1 || len(resp.Conflict) != 0 {
				t.Fatalf("批量%s 的响应 = %+v，期望查不到的那条落 failed", action, resp)
			}
		})
	}
}
