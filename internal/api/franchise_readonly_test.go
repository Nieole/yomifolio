// 守「作品群由系列关系推导而来，不由人工建立」：system_franchise 合集的四个写入端点必须拒绝，
// 且不得出现在 /api/collections 这份「可加入的合集」清单里。
//
// 放行的后果是静默的：加进去的系列会被下一次重建删掉，删掉的合集会被原样建回但换了 id
// ——而合集 id 对外暴露（Mihon、OPDS），漂移会让客户端记的书库条目集体失效。

package api

import (
	"context"
	"net/http"
	"strconv"
	"testing"

	"yomifolio/internal/database"
)

// seedFranchiseCollection 造两个有关系的系列并重建，返回作品群合集 id 与两个系列 id。
func seedFranchiseCollection(t *testing.T, controller *apiFixture, store database.Store) (int64, []int64) {
	t.Helper()
	_, ids := seedFranchiseSeries(t, store, 2)
	addRelation(t, store, ids[0], ids[1])
	if err := controller.RebuildFranchiseCollections(context.Background()); err != nil {
		t.Fatalf("重建作品群失败: %v", err)
	}
	snaps := readFranchises(t, store)
	if len(snaps) != 1 {
		t.Fatalf("期望造出 1 个作品群合集，实得 %d", len(snaps))
	}
	return snaps[0].ID, ids
}

// seedManualCollection 造一个普通手工合集，返回其 id。
func seedManualCollection(t *testing.T, controller *apiFixture, name string) int64 {
	t.Helper()
	id, err := controller.store.CreateSimpleCollection(context.Background(), database.CreateSimpleCollectionParams{
		Name: name,
	})
	if err != nil {
		t.Fatalf("建普通合集失败: %v", err)
	}
	return id
}

func TestFranchiseCollectionRejectsManualEdits(t *testing.T) {
	t.Run("往作品群里加系列被拒且成员数不变", func(t *testing.T) {
		controller, admin, rootDir := collectionRoutes(t)
		collectionID, _ := seedFranchiseCollection(t, controller, controller.store)
		_, outsider, _ := seedBookFixture(t, controller.store, rootDir, "Lib Outside", "Series Outside", "o.cbz", 3)

		// 放行会让这条成员在下一次重建时被静默删掉。
		admin.refused(http.MethodPost, collectionPath(collectionID, "/series"), map[string]any{"series_ids": []int64{outsider.ID}}, http.StatusForbidden, "collection_read_only")
		members, err := controller.store.ListCollectionSeriesIDs(context.Background(), collectionID)
		if err != nil {
			t.Fatalf("读回成员失败: %v", err)
		}
		if len(members) != 2 {
			t.Fatalf("被拒后成员数应仍为 2，实得 %d", len(members))
		}
	})

	t.Run("删除作品群被拒且合集还在", func(t *testing.T) {
		controller, admin, _ := collectionRoutes(t)
		collectionID, _ := seedFranchiseCollection(t, controller, controller.store)

		// 放行会让重建把它换个 id 建回来。
		admin.refused(http.MethodDelete, collectionPath(collectionID, ""), nil, http.StatusForbidden, "collection_read_only")
		if snaps := readFranchises(t, controller.store); len(snaps) != 1 || snaps[0].ID != collectionID {
			t.Fatalf("被拒后作品群合集应原样保留 id=%d，实得 %+v", collectionID, snaps)
		}
	})

	t.Run("从作品群移除系列被拒", func(t *testing.T) {
		controller, admin, _ := collectionRoutes(t)
		collectionID, ids := seedFranchiseCollection(t, controller, controller.store)
		admin.refused(http.MethodDelete, collectionPath(collectionID, "/series/"+strconv.FormatInt(ids[0], 10)), nil, http.StatusForbidden, "collection_read_only")
	})

	t.Run("改名作品群被拒", func(t *testing.T) {
		controller, admin, _ := collectionRoutes(t)
		collectionID, _ := seedFranchiseCollection(t, controller, controller.store)
		// 重建的 upsert 会把名字覆盖回去。
		admin.refused(http.MethodPut, collectionPath(collectionID, ""), map[string]any{"name": "我起的名字"}, http.StatusForbidden, "collection_read_only")
	})

	// 反向判据：闸门只能挡住推导型合集，普通合集的增删改必须一如既往。
	t.Run("普通合集的增删改不退化", func(t *testing.T) {
		controller, admin, rootDir := collectionRoutes(t)
		_, series, _ := seedBookFixture(t, controller.store, rootDir, "Lib A", "Series Alpha", "a.cbz", 6)
		collectionID := seedManualCollection(t, controller, "我的收藏")

		admin.call(http.MethodPost, collectionPath(collectionID, "/series"), map[string]any{"series_ids": []int64{series.ID}}, http.StatusCreated, nil)
		admin.call(http.MethodPut, collectionPath(collectionID, ""), map[string]any{"name": "改过的收藏"}, http.StatusOK, nil)
		admin.call(http.MethodDelete, collectionPath(collectionID, "/series/"+strconv.FormatInt(series.ID, 10)), nil, http.StatusOK, nil)
		admin.call(http.MethodDelete, collectionPath(collectionID, ""), nil, http.StatusOK, nil)
	})

	// 智能书架快照（smart_snapshot）与 AI 分组（ai_grouping）是一次性固化的产物，
	// 落地后归用户所有、没有任何重建会覆盖它们——闸门不能顺手把它们一起锁上。
	t.Run("一次性固化的快照合集仍可编辑", func(t *testing.T) {
		controller, admin, rootDir := collectionRoutes(t)
		_, series, _ := seedBookFixture(t, controller.store, rootDir, "Lib A", "Series Alpha", "a.cbz", 6)
		created, err := controller.store.CreateCollection(context.Background(), database.CreateCollectionParams{
			Name:       "快照",
			SourceType: "smart_snapshot",
		})
		if err != nil {
			t.Fatalf("建快照合集失败: %v", err)
		}
		admin.call(http.MethodPost, collectionPath(created.ID, "/series"), map[string]any{"series_ids": []int64{series.ID}}, http.StatusCreated, nil)
	})
}

func TestListCollectionsHidesFranchise(t *testing.T) {
	controller, admin, _ := collectionRoutes(t)
	franchiseID, _ := seedFranchiseCollection(t, controller, controller.store)
	manualID := seedManualCollection(t, controller, "我的收藏")

	var items []CollectionSummary
	admin.call(http.MethodGet, "/api/collections/", nil, http.StatusOK, &items)
	seen := make(map[int64]string, len(items))
	for _, item := range items {
		seen[item.ID] = item.SourceType
	}
	if _, ok := seen[franchiseID]; ok {
		t.Fatalf("/api/collections 不该列出作品群合集 id=%d：它是「加入合集」弹窗的数据源，列出来就点得到", franchiseID)
	}
	if _, ok := seen[manualID]; !ok {
		t.Fatalf("/api/collections 必须仍列出普通合集 id=%d，实得 %+v", manualID, seen)
	}
}

// 作品群 id 在「人工删除被拒 → 再次重建」这条路径前后必须一致。
func TestFranchiseIDStableAcrossRejectedDeleteAndRebuild(t *testing.T) {
	controller, admin, _ := collectionRoutes(t)
	ctx := context.Background()
	collectionID, _ := seedFranchiseCollection(t, controller, controller.store)

	admin.refused(http.MethodDelete, collectionPath(collectionID, ""), nil, http.StatusForbidden, "collection_read_only")

	if err := controller.RebuildFranchiseCollections(ctx); err != nil {
		t.Fatalf("再次重建失败: %v", err)
	}
	snaps := readFranchises(t, controller.store)
	if len(snaps) != 1 || snaps[0].ID != collectionID {
		t.Fatalf("重建后作品群 id 应仍为 %d，实得 %+v —— Mihon/OPDS 按 id 记的条目会失效", collectionID, snaps)
	}
}
