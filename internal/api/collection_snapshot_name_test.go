// 守「哪里都不许出现两个同名合集」这条不变量在智能书架固化入口上的执行：查重必须与创建同处
// 一个事务，撞名判 409，同时反向守住正常固化的 201 与成员齐全。

package api

import (
	"context"
	"database/sql"
	"net/http"
	"sync"
	"testing"

	"yomifolio/internal/database"
	"yomifolio/internal/organize"
)

// preemptingSnapshotStore 在开事务之前抢先建出一个同名合集，精确复现「查到不存在、真正写入时
// 名字已被别人占掉」的那个窗口——两个标签页各点一次固化、固化与建合集撞车都是这个形态。
// 底下仍是同一个真库，它只负责在正确的时刻插入一次真实的并发写。
type preemptingSnapshotStore struct {
	database.Store
	once    sync.Once
	preempt func()
}

func (s *preemptingSnapshotStore) WithSmartSnapshot(ctx context.Context, fn func(database.SmartSnapshotWrite) error) error {
	s.once.Do(s.preempt)
	return s.Store.WithSmartSnapshot(ctx, fn)
}

// seedSmartSnapshotFixture 建一个命中两个系列的智能书架，返回管理员会话、它的 id 与命中的系列 id。
func seedSmartSnapshotFixture(t *testing.T, filterName string) (*apiFixture, *routeSession, int64, []int64) {
	t.Helper()

	controller, admin, rootDir := collectionRoutes(t)
	store := controller.store
	lib, seriesA, _ := seedBookFixture(t, store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	_, seriesB, _ := seedBookFixture(t, store, rootDir, "Library B", "Series Beta", "Beta 01.cbz", 10)

	ctx := context.Background()
	db := store.(*database.SqlStore).DB()
	// 两个系列都归到同一个资料库并打同一个标签，书架才会命中两条——「成员齐全」这条判据要有东西可判。
	for _, series := range []database.Series{seriesA, seriesB} {
		if _, err := db.ExecContext(ctx, `UPDATE series SET library_id = ? WHERE id = ?`, lib.ID, series.ID); err != nil {
			t.Fatalf("归拢系列资料库: %v", err)
		}
	}
	tagSeries(t, store, "Action", seriesA, seriesB)
	filterID := insertSmartFilter(t, store, lib.ID, filterName)
	return controller, admin, filterID, []int64{seriesA.ID, seriesB.ID}
}

func TestSnapshotSmartCollectionRejectsDuplicateName(t *testing.T) {
	t.Run("查重与创建之间被抢先", func(t *testing.T) {
		controller, admin, filterID, _ := seedSmartSnapshotFixture(t, "Action in A")
		store := controller.store
		ctx := context.Background()

		// 抢先者走的是同一条写入通路，只是提前一步提交；它落在 WithSmartSnapshot 开事务之前，
		// 也就是固化路径「查完重、还没写」的那一刻，不靠 sleep 赛跑。
		controller.organizationHTTP.shelves = organize.NewSmartCollections(&preemptingSnapshotStore{Store: store, preempt: func() {
			if err := store.ExecTx(ctx, func(q *database.Queries) error {
				_, err := q.CreateCollection(ctx, database.CreateCollectionParams{
					Name:        "Frozen Action",
					Description: sql.NullString{String: "raced", Valid: true},
					SourceType:  "manual",
				})
				return err
			}); err != nil {
				t.Errorf("抢先建合集失败: %v", err)
			}
		}})

		// 被抢先与事前撞名是同一件事。
		admin.refused(http.MethodPost, smartViewPath(filterID, "/snapshot"), map[string]any{"name": "Frozen Action", "description": "snapshot"}, http.StatusConflict, "collection_name_taken")
		if got := countCollectionsNamed(t, store, "Frozen Action"); got != 1 {
			t.Errorf("名为 Frozen Action 的合集数 = %d，期望 1 —— 查重与创建之间的窗口漏出了第二个同名合集", got)
		}
	})

	t.Run("事前就撞名", func(t *testing.T) {
		controller, admin, filterID, _ := seedSmartSnapshotFixture(t, "Action in A")
		store := controller.store
		seedManualCollection(t, controller, "Frozen Action")

		admin.refused(http.MethodPost, smartViewPath(filterID, "/snapshot"), map[string]any{"name": "Frozen Action", "description": "snapshot"}, http.StatusConflict, "collection_name_taken")
		if got := countCollectionsNamed(t, store, "Frozen Action"); got != 1 {
			t.Errorf("名为 Frozen Action 的合集数 = %d，期望 1", got)
		}
	})

	t.Run("正常固化仍然建得出且成员齐全", func(t *testing.T) {
		controller, admin, filterID, seriesIDs := seedSmartSnapshotFixture(t, "Action in A")
		store := controller.store
		var created SmartCollectionSnapshot
		admin.call(http.MethodPost, smartViewPath(filterID, "/snapshot"), map[string]any{"name": "Frozen Action", "description": "snapshot"}, http.StatusCreated, &created)
		collectionID := created.ID

		var name, sourceType string
		var memberCount int
		db := store.(*database.SqlStore).DB()
		row := db.QueryRowContext(context.Background(), `
			SELECT c.name, c.source_type, COUNT(cs.series_id)
			FROM collections c
			LEFT JOIN collection_series cs ON cs.collection_id = c.id
			WHERE c.id = ?
			GROUP BY c.id
		`, collectionID)
		if err := row.Scan(&name, &sourceType, &memberCount); err != nil {
			t.Fatalf("回读固化出的合集: %v", err)
		}
		if name != "Frozen Action" || sourceType != "smart_snapshot" || memberCount != len(seriesIDs) {
			t.Fatalf("固化结果退化: name=%q source=%q members=%d，期望成员 %d", name, sourceType, memberCount, len(seriesIDs))
		}
	})

	t.Run("回退到书架名时也裁掉首尾空白", func(t *testing.T) {
		// 请求不带名称就回退到书架名。裁白与建合集入口同口径，否则 " Action in A" 与
		// "Action in A" 会并存成两条，列表里看不出差别。
		controller, admin, filterID, _ := seedSmartSnapshotFixture(t, "  Action in A  ")
		store := controller.store
		admin.call(http.MethodPost, smartViewPath(filterID, "/snapshot"), map[string]any{}, http.StatusCreated, nil)
		if got := countCollectionsNamed(t, store, "Action in A"); got != 1 {
			t.Errorf("名为 Action in A（已裁白）的合集数 = %d，期望 1", got)
		}
	})
}

func countCollectionsNamed(t *testing.T, store database.Store, name string) int {
	t.Helper()
	var count int
	row := store.(*database.SqlStore).DB().QueryRowContext(context.Background(), `SELECT COUNT(*) FROM collections WHERE name = ?`, name)
	if err := row.Scan(&count); err != nil {
		t.Fatalf("count collections named %q: %v", name, err)
	}
	return count
}
