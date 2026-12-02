// 本文件是业务回归测试，属于后端 HTTP API 层，负责把前端请求转换为数据库、扫描器、图片处理和元数据服务调用。
// 它通过自动化断言保护对应业务场景在扫描、读取、展示或配置变更后仍保持兼容。
// 维护时应让用例名称、测试数据和断言结果直接反映真实用户流程，而不是只覆盖实现细节。

package api

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"path/filepath"
	"testing"

	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

func seedAIGroupingReviewFixture(t *testing.T) (*apiFixture, database.Store, database.Library, database.Series, database.Series) {
	t.Helper()

	controller, store, _, rootDir := newTestController(t)
	lib, seriesA, _ := seedBookFixture(t, store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)

	seriesPath := filepath.Join(rootDir, "Library A", "Series Beta")
	seriesB, err := store.CreateSeries(context.Background(), database.CreateSeriesParams{
		LibraryID:   lib.ID,
		Name:        "Series Beta",
		Path:        seriesPath,
		Title:       sql.NullString{String: "Beta Title", Valid: true},
		NameInitial: database.SeriesInitial("Beta Title", "Series Beta"),
	})
	if err != nil {
		t.Fatalf("CreateSeries beta failed: %v", err)
	}

	return controller, store, lib, seriesA, seriesB
}

func TestCreateAIGroupingReviewDoesNotCreateCollectionsUntilApply(t *testing.T) {
	controller, store, lib, seriesA, seriesB := seedAIGroupingReviewFixture(t)

	review, created, err := controller.createAIGroupingReview(context.Background(), lib.ID, "ollama", []metadata.CandidateSeries{
		{ID: seriesA.ID, Title: seriesA.Name},
		{ID: seriesB.ID, Title: "Beta Title"},
	}, []metadata.AIGroupCollection{
		{Name: "  Shared Universe  ", Description: "same world", SeriesIDs: []int64{seriesB.ID, seriesA.ID, seriesA.ID, 9999}},
		{Name: "invalid", SeriesIDs: []int64{9999}},
		{Name: "   ", SeriesIDs: []int64{seriesA.ID}},
	})
	if err != nil {
		t.Fatalf("createAIGroupingReview failed: %v", err)
	}
	if created != 1 || review.CollectionCount != 1 {
		t.Fatalf("expected one valid proposal, got created=%d review=%+v", created, review)
	}

	var collectionCount int
	row := controller.store.(*database.SqlStore).DB().QueryRowContext(context.Background(), `SELECT COUNT(*) FROM collections`)
	if err := row.Scan(&collectionCount); err != nil {
		t.Fatalf("count collections failed: %v", err)
	}
	if collectionCount != 0 {
		t.Fatalf("expected no collections before apply, got %d", collectionCount)
	}

	admin := adminRoutesOf(t, controller)
	var list AIGroupingReviewPage
	admin.call(http.MethodGet, "/api/ai-grouping/reviews?status=pending", http.StatusOK, &list)
	if list.Total != 1 || len(list.Items) != 1 || len(list.Items[0].Collections) != 1 {
		t.Fatalf("unexpected list response: %+v", list)
	}
	gotSeriesIDs := list.Items[0].Collections[0].SeriesIDs
	if len(gotSeriesIDs) != 2 || gotSeriesIDs[0] != seriesA.ID || gotSeriesIDs[1] != seriesB.ID {
		t.Fatalf("expected sanitized sorted series ids, got %+v", gotSeriesIDs)
	}
	if len(list.Items[0].Collections[0].Series) != 2 {
		t.Fatalf("expected series names resolved, got %+v", list.Items[0].Collections[0].Series)
	}

	admin.call(http.MethodPost, reviewPath(review.ID, "/apply"), http.StatusOK, nil)

	row = controller.store.(*database.SqlStore).DB().QueryRowContext(context.Background(), `SELECT COUNT(*) FROM collections`)
	if err := row.Scan(&collectionCount); err != nil {
		t.Fatalf("count collections after apply failed: %v", err)
	}
	if collectionCount != 1 {
		t.Fatalf("expected one collection after apply, got %d", collectionCount)
	}

	var linked int
	row = controller.store.(*database.SqlStore).DB().QueryRowContext(context.Background(), `SELECT COUNT(*) FROM collection_series`)
	if err := row.Scan(&linked); err != nil {
		t.Fatalf("count collection_series failed: %v", err)
	}
	if linked != 2 {
		t.Fatalf("expected two linked series after apply, got %d", linked)
	}

	updated, err := store.GetAIGroupingReview(context.Background(), review.ID)
	if err != nil {
		t.Fatalf("GetAIGroupingReview failed: %v", err)
	}
	if updated.Status != "applied" || !updated.AppliedAt.Valid {
		t.Fatalf("expected review applied, got %+v", updated)
	}
}

func TestRejectAIGroupingReviewDoesNotCreateCollections(t *testing.T) {
	controller, store, lib, seriesA, _ := seedAIGroupingReviewFixture(t)

	review, _, err := controller.createAIGroupingReview(context.Background(), lib.ID, "ollama", []metadata.CandidateSeries{
		{ID: seriesA.ID, Title: seriesA.Name},
	}, []metadata.AIGroupCollection{
		{Name: "Solo", SeriesIDs: []int64{seriesA.ID}},
	})
	if err != nil {
		t.Fatalf("createAIGroupingReview failed: %v", err)
	}

	adminRoutesOf(t, controller).call(http.MethodPost, reviewPath(review.ID, "/reject"), http.StatusOK, nil)

	var collectionCount int
	row := controller.store.(*database.SqlStore).DB().QueryRowContext(context.Background(), `SELECT COUNT(*) FROM collections`)
	if err := row.Scan(&collectionCount); err != nil {
		t.Fatalf("count collections failed: %v", err)
	}
	if collectionCount != 0 {
		t.Fatalf("expected no collections after reject, got %d", collectionCount)
	}

	updated, err := store.GetAIGroupingReview(context.Background(), review.ID)
	if err != nil {
		t.Fatalf("GetAIGroupingReview failed: %v", err)
	}
	if updated.Status != "rejected" || !updated.RejectedAt.Valid {
		t.Fatalf("expected review rejected, got %+v", updated)
	}
}

func TestAIGroupingReviewCollectionEditAndPartialActions(t *testing.T) {
	controller, store, lib, seriesA, seriesB := seedAIGroupingReviewFixture(t)

	review, _, err := controller.createAIGroupingReview(context.Background(), lib.ID, "ollama", []metadata.CandidateSeries{
		{ID: seriesA.ID, Title: seriesA.Name},
		{ID: seriesB.ID, Title: "Beta Title"},
	}, []metadata.AIGroupCollection{
		{Name: "First", SeriesIDs: []int64{seriesA.ID, seriesB.ID}},
		{Name: "Second", SeriesIDs: []int64{seriesB.ID}},
	})
	if err != nil {
		t.Fatalf("createAIGroupingReview failed: %v", err)
	}

	collections, err := store.ListAIGroupingReviewCollections(context.Background(), review.ID)
	if err != nil {
		t.Fatalf("ListAIGroupingReviewCollections failed: %v", err)
	}
	if len(collections) != 2 {
		t.Fatalf("expected 2 review collections, got %d", len(collections))
	}

	admin := adminRoutesOf(t, controller)
	edit := fmt.Sprintf(`{"name":"Edited","description":"curated","series_ids":[%d]}`, seriesA.ID)
	if rec := admin.do(http.MethodPut, candidatePath(review.ID, collections[0].ID, ""), "", edit); rec.Code != http.StatusOK {
		t.Fatalf("expected update review collection 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	admin.call(http.MethodPost, candidatePath(review.ID, collections[0].ID, "/apply"), http.StatusOK, nil)
	admin.call(http.MethodPost, candidatePath(review.ID, collections[1].ID, "/reject"), http.StatusOK, nil)

	updatedReview, err := store.GetAIGroupingReview(context.Background(), review.ID)
	if err != nil {
		t.Fatalf("GetAIGroupingReview failed: %v", err)
	}
	if updatedReview.Status != "applied" || !updatedReview.AppliedAt.Valid {
		t.Fatalf("expected mixed review to finalize as applied, got %+v", updatedReview)
	}

	var name, sourceType string
	var sourceReviewID sql.NullInt64
	var linked int
	row := controller.store.(*database.SqlStore).DB().QueryRowContext(context.Background(), `
		SELECT c.name, c.source_type, c.source_review_id, COUNT(cs.series_id)
		FROM collections c
		LEFT JOIN collection_series cs ON cs.collection_id = c.id
		GROUP BY c.id
	`)
	if err := row.Scan(&name, &sourceType, &sourceReviewID, &linked); err != nil {
		t.Fatalf("query created collection failed: %v", err)
	}
	if name != "Edited" || sourceType != "ai_grouping" || !sourceReviewID.Valid || sourceReviewID.Int64 != review.ID || linked != 1 {
		t.Fatalf("unexpected collection provenance: name=%q source=%q review=%+v linked=%d", name, sourceType, sourceReviewID, linked)
	}
}
