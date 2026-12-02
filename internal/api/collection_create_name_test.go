// 守「哪里都不许出现两个同名合集」这条不变量在建合集正门上的执行：名称去首尾空白、
// 空白名拒绝、重名按 SQLite NOCASE 口径判 409，同时反向守住正常建合集与描述字段不退化。

package api

import (
	"context"
	"net/http"
	"testing"

	"yomifolio/internal/database"
)

func TestCreateCollectionNameHygiene(t *testing.T) {
	c, admin, _ := collectionRoutes(t)
	db := c.store.(*database.SqlStore).DB()
	stored := func(t *testing.T, id int64) (name, description string, descriptionNull bool) {
		t.Helper()
		row := db.QueryRowContext(context.Background(), `SELECT name, COALESCE(description, ''), description IS NULL FROM collections WHERE id = ?`, id)
		if err := row.Scan(&name, &description, &descriptionNull); err != nil {
			t.Fatalf("回读合集失败: %v", err)
		}
		return name, description, descriptionNull
	}

	t.Run("纯空白名被拒且不落库", func(t *testing.T) {
		admin.refused(http.MethodPost, "/api/collections/", map[string]any{"name": "   ", "description": "blank"}, http.StatusBadRequest, "collection_name_required")
		var count int
		if err := db.QueryRowContext(context.Background(), `SELECT COUNT(*) FROM collections`).Scan(&count); err != nil {
			t.Fatalf("统计合集失败: %v", err)
		}
		if count != 0 {
			t.Fatalf("空白名不该落库，实际有 %d 条", count)
		}
	})

	t.Run("首尾空白被裁掉后落库", func(t *testing.T) {
		var created CreatedCollection
		admin.call(http.MethodPost, "/api/collections/", map[string]any{"name": "  Sci-Fi  ", "description": "  picked  "}, http.StatusCreated, &created)
		if created.Name != "Sci-Fi" {
			t.Fatalf("响应里的名称应当已裁掉空白，实际 %q", created.Name)
		}
		if name, description, _ := stored(t, created.ID); name != "Sci-Fi" || description != "picked" {
			t.Fatalf("落库应当已裁掉空白，实际 %q %q", name, description)
		}
	})

	// 与 CollectionNameExists 的 `name = ? COLLATE NOCASE` 同口径：ASCII 大小写不敏感，裁白后再比。
	for _, name := range []string{"Sci-Fi", "sci-fi", "   Sci-Fi"} {
		t.Run("撞名得 409："+name, func(t *testing.T) {
			admin.refused(http.MethodPost, "/api/collections/", map[string]any{"name": name}, http.StatusConflict, "collection_name_taken")
		})
	}

	t.Run("正常建合集与描述字段不退化", func(t *testing.T) {
		var created CreatedCollection
		admin.call(http.MethodPost, "/api/collections/", map[string]any{"name": "Fantasy", "description": "long running"}, http.StatusCreated, &created)
		if name, description, _ := stored(t, created.ID); name != "Fantasy" || description != "long running" {
			t.Fatalf("正常建合集退化了: name=%q description=%q", name, description)
		}
		// 空描述仍应落成 NULL，而不是被 TrimSpace 顺手改写成空串。
		var bare CreatedCollection
		admin.call(http.MethodPost, "/api/collections/", map[string]any{"name": "Horror"}, http.StatusCreated, &bare)
		if _, _, null := stored(t, bare.ID); !null {
			t.Fatalf("空描述应当落成 NULL")
		}
	})
}
