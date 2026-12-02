// AI grouping reviews as the browser reads and decides them: through the full route table, signed in
// as an administrator. Views, success statuses, the authoritative review every decision answers
// (mm-adr-0014), and refusals (code, both languages).

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

func reviewPath(reviewID int64, rest string) string {
	return fmt.Sprintf("/api/ai-grouping/reviews/%d%s", reviewID, rest)
}

func candidatePath(reviewID, collectionID int64, rest string) string {
	return reviewPath(reviewID, fmt.Sprintf("/collections/%d%s", collectionID, rest))
}

func TestAIGroupingReviewsListAnswersEachReviewWithItsCandidates(t *testing.T) {
	c, _, lib, seriesA, seriesB := seedAIGroupingReviewFixture(t)
	review, _, err := c.createAIGroupingReview(context.Background(), lib.ID, "ollama", []metadata.CandidateSeries{
		{ID: seriesA.ID, Title: seriesA.Name},
		{ID: seriesB.ID, Title: "Beta Title"},
	}, []metadata.AIGroupCollection{{Name: "Shared", Description: " same world ", SeriesIDs: []int64{seriesB.ID, seriesA.ID}}})
	if err != nil {
		t.Fatal(err)
	}
	admin := adminRoutesOf(t, c)

	var page AIGroupingReviewPage
	body := admin.call(http.MethodGet, "/api/ai-grouping/reviews?status=pending", http.StatusOK, &page)
	if page.Total != 1 || page.Limit != 30 || page.Offset != 0 || len(page.Items) != 1 {
		t.Fatalf("page=%s", body)
	}
	item := page.Items[0]
	if item.ID != review.ID || item.LibraryName != lib.Name || item.Status != AIGroupingPending || len(item.Collections) != 1 {
		t.Fatalf("review=%+v", item)
	}
	candidate := item.Collections[0]
	if candidate.Name != "Shared" || candidate.Description != "same world" || candidate.Status != AIGroupingPending ||
		len(candidate.SeriesIDs) != 2 || candidate.SeriesIDs[0] != seriesA.ID || candidate.Series[1].Title != "Beta Title" || candidate.SeriesCount != 2 {
		t.Fatalf("candidate=%+v", candidate)
	}
	// A pending review and candidate have no decision times or created collection yet: null, not absent.
	var raw struct {
		Items []map[string]json.RawMessage `json:"items"`
	}
	_ = json.Unmarshal(body, &raw)
	for _, field := range []string{"applied_at", "rejected_at"} {
		if got := string(raw.Items[0][field]); got != "null" {
			t.Errorf("%s=%s, want null", field, got)
		}
	}
	if !strings.Contains(string(raw.Items[0]["collections"]), `"created_collection_id":null`) {
		t.Errorf("collections=%s, want created_collection_id null", raw.Items[0]["collections"])
	}

	var none AIGroupingReviewPage
	if body := admin.call(http.MethodGet, "/api/ai-grouping/reviews?status=rejected", http.StatusOK, &none); !strings.Contains(string(body), `"items":[]`) {
		t.Fatalf("no rejected reviews answers %s, want items []", body)
	}
	if none.Total != 0 {
		t.Fatalf("rejected=%+v", none)
	}
}

func TestAIGroupingReviewsListRefusesQueriesItCannotRead(t *testing.T) {
	c, _, _, _, _ := seedAIGroupingReviewFixture(t)
	mkTestUser(t, c.store, "curator", database.RoleAdmin)
	admin := newRouteServer(t, c).signIn("curator")
	for _, query := range []string{"status=done", "library_id=x", "library_id=-1", "limit=0", "limit=101", "offset=-1", "offset=x"} {
		t.Run(query, func(t *testing.T) {
			answer := admin.refused(http.MethodGet, "/api/ai-grouping/reviews?"+query, nil, http.StatusBadRequest, "invalid_query")
			if answer.ZH != "参数无效：查询参数的取值不对。" || answer.EN != "Invalid parameter: a query parameter has an invalid value." {
				t.Fatalf("%q / %q", answer.ZH, answer.EN)
			}
		})
	}
}

func TestAIGroupingRejectionsAnswerTheReviewTheyLeft(t *testing.T) {
	c, _, review, candidates := seedAIGroupingReviewWithCollections(t, "G1", "G2")
	admin := adminRoutesOf(t, c)

	var one AIGroupingDecision
	admin.call(http.MethodPost, candidatePath(review.ID, candidates[0].ID, "/reject"), http.StatusOK, &one)
	if one.Review.ID != review.ID || one.Review.Status != AIGroupingPending || one.Review.Collections[0].Status != AIGroupingRejected || one.Review.Collections[1].Status != AIGroupingPending {
		t.Fatalf("after rejecting one candidate: %+v", one.Review)
	}

	var all AIGroupingDecision
	admin.call(http.MethodPost, reviewPath(review.ID, "/reject"), http.StatusOK, &all)
	if all.Review.Status != AIGroupingRejected || all.Review.RejectedAt == nil || all.Review.AppliedAt != nil || all.Review.Collections[1].Status != AIGroupingRejected {
		t.Fatalf("after rejecting the review: %+v", all.Review)
	}
}

func TestAIGroupingDecisionsRefuseWhatTheyCannotDo(t *testing.T) {
	c, store, review, candidates := seedAIGroupingReviewWithCollections(t, "G1", "G2")
	mkTestUser(t, store, "curator", database.RoleAdmin)
	admin := newRouteServer(t, c).signIn("curator")
	first, second := candidates[0], candidates[1]
	member := aiGroupingSeriesIDsOf(t, first)

	refuse := func(method, path string, body any, status int, code, zh, en string) {
		t.Helper()
		answer := admin.refused(method, path, body, status, code)
		if answer.ZH != zh || answer.EN != en {
			t.Fatalf("%s %s: %q / %q", method, path, answer.ZH, answer.EN)
		}
	}
	const (
		notFoundZH = "这条 AI 分组提案或候选合集不存在，可能已被删除。"
		notFoundEN = "This AI grouping proposal or candidate collection does not exist; it may have been deleted."
	)
	refuse(http.MethodPost, reviewPath(999999, "/apply"), nil, http.StatusNotFound, "ai_grouping_not_found", notFoundZH, notFoundEN)
	refuse(http.MethodPost, candidatePath(review.ID, 999999, "/reject"), nil, http.StatusNotFound, "ai_grouping_not_found", notFoundZH, notFoundEN)
	refuse(http.MethodPost, reviewPath(0, "/apply"), nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number.")
	refuse(http.MethodPut, candidatePath(review.ID, first.ID, ""), "{", http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed.")
	refuse(http.MethodPut, candidatePath(review.ID, first.ID, ""), map[string]any{"name": " ", "series_ids": member}, http.StatusBadRequest, "ai_grouping_name_required", "合集名称不能为空。", "The collection name cannot be empty.")
	refuse(http.MethodPut, candidatePath(review.ID, first.ID, ""), map[string]any{"name": "G1", "series_ids": []int64{}}, http.StatusBadRequest, "ai_grouping_series_required", "至少保留一个系列。", "Keep at least one series.")
	refuse(http.MethodPut, candidatePath(review.ID, first.ID, ""), map[string]any{"name": "G1", "series_ids": []int64{999999}}, http.StatusBadRequest, "ai_grouping_series_foreign", "只能选这条提案里出现过的系列。", "Only series proposed in this review can be chosen.")

	// A collection took the candidate's name meanwhile.
	if _, err := store.(*database.SqlStore).DB().Exec(`INSERT INTO collections (name) VALUES ('G1')`); err != nil {
		t.Fatal(err)
	}
	refuse(http.MethodPost, candidatePath(review.ID, first.ID, "/apply"), nil, http.StatusConflict, "ai_grouping_name_taken", "已经有同名合集了，先给这条候选改个名再应用。", "A collection with this name already exists. Rename this candidate before applying it.")

	// Every series the second candidate names was deleted meanwhile.
	for _, id := range aiGroupingSeriesIDsOf(t, second) {
		if err := store.DeleteSeries(context.Background(), id); err != nil {
			t.Fatal(err)
		}
	}
	refuse(http.MethodPost, candidatePath(review.ID, second.ID, "/apply"), nil, http.StatusConflict, "ai_grouping_series_gone", "这条候选合集里的系列都已从库中删除，建不出合集，请驳回它。", "Every series in this proposed collection has been deleted from the library, so nothing can be created — reject it.")

	// Another tab decided the review first.
	adminRoutesOf(t, c).call(http.MethodPost, reviewPath(review.ID, "/reject"), http.StatusOK, nil)
	refuse(http.MethodPost, reviewPath(review.ID, "/reject"), nil, http.StatusConflict, "ai_grouping_not_pending", "这条 AI 分组提案已经处理过了（可能在另一个标签页），刷新后再看。", "This AI grouping proposal has already been handled (perhaps in another tab). Refresh to see where it stands.")
}

func aiGroupingSeriesIDsOf(t *testing.T, collection database.AiGroupingReviewCollection) []int64 {
	t.Helper()
	var ids []int64
	if err := json.Unmarshal([]byte(collection.SeriesIds), &ids); err != nil || len(ids) == 0 {
		t.Fatalf("series_ids %q: %v", collection.SeriesIds, err)
	}
	return ids
}

func TestStartingAnAIGroupingRefusesAMalformedLibrary(t *testing.T) {
	c, _, _, _ := newTestController(t)
	mkTestUser(t, c.store, "curator", database.RoleAdmin)
	admin := newRouteServer(t, c).signIn("curator")
	admin.refused(http.MethodPost, "/api/libraries/0/ai-grouping", nil, http.StatusBadRequest, "invalid_id")
}
