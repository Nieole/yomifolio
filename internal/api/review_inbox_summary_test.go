package api

import (
	"context"
	"net/http"
	"strconv"
	"testing"

	"yomifolio/internal/database"
)

func TestReviewInboxSummaryCountsUnmatchedKOReaderProgress(t *testing.T) {
	cases := []struct {
		name          string
		koreaderOn    bool
		wantUnmatched int64
	}{
		{"启用 KOReader 时如实上报", true, 1},
		// 关闭同步后遗留的历史记录不该继续报数——与健康报告的 SkipKOReader 同口径。
		{"关闭 KOReader 时不报数", false, 0},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			controller, store, _, _ := newTestController(t)
			ctx := context.Background()

			cfg := controller.currentConfig()
			cfg.KOReader.Enabled = tc.koreaderOn
			controller.config.Replace(&cfg)

			sqlStore, ok := store.(*database.SqlStore)
			if !ok {
				t.Fatalf("需要 *SqlStore 播种，得到 %T", store)
			}
			// 一条匹配不到本地书籍的同步进度（book_id 为 NULL）。
			if _, err := sqlStore.DB().ExecContext(ctx, `
				INSERT INTO koreader_progress (username, document, progress, percentage, device, device_id, book_id)
				VALUES ('dev', 'unknown-doc', '1', 0.1, 'kindle', 'd1', NULL)
			`); err != nil {
				t.Fatalf("播种未匹配进度失败: %v", err)
			}

			var resp ReviewInboxSummary
			adminRoutesOf(t, controller).call(http.MethodGet, "/api/reviews/inbox/summary", http.StatusOK, &resp)
			if resp.Counts.KOReaderUnmatched != tc.wantUnmatched {
				t.Errorf("koreader_unmatched = %d, want %d —— 设置页与审核中心会显示互相矛盾的数字",
					resp.Counts.KOReaderUnmatched, tc.wantUnmatched)
			}
			if want := resp.Counts.Metadata + resp.Counts.Identification; resp.Counts.Total != want {
				t.Errorf("total = %d, want %d（= metadata + identification）—— koreader_unmatched 不该并入 Total",
					resp.Counts.Total, want)
			}
		})
	}
}

func TestReviewInboxSummaryByLibrary(t *testing.T) {
	c, store, _, root := newTestController(t)
	north, a, _ := seedBookFixture(t, store, root, "North", "A", "a.cbz", 1)
	south, b, _ := seedBookFixture(t, store, root, "South", "B", "b.cbz", 1)
	if _, err := store.DB().Exec(`INSERT INTO identification_escalations(series_id,category,class,raised_by,raised_at_ms)
 VALUES (?, 'ambiguous_candidates','identification','agent',1), (?, 'uncertain_edition','identification','agent',2), (?, 'new_book_contradiction','recheck','system',3)`, a.ID, a.ID, b.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB().Exec("INSERT INTO metadata_reviews(series_id,provider) VALUES (?, 'bangumi')", a.ID); err != nil {
		t.Fatal(err)
	}
	admin := adminRoutesOf(t, c)
	for _, tc := range []struct{ lib, metadata, identification int64 }{{0, 1, 2}, {north.ID, 1, 1}, {south.ID, 0, 1}} {
		query := "?library_id=" + strconv.FormatInt(tc.lib, 10)
		var page struct {
			Total int64
			Items []struct {
				SeriesID int64 `json:"series_id"`
			}
			Categories []struct{ Category string }
		}
		admin.call("GET", "/api/identification/pending"+query, 200, &page)
		if page.Total != tc.identification || int64(len(page.Items)) != tc.identification || (tc.lib == south.ID && (page.Items[0].SeriesID != b.ID || len(page.Categories) != 1 || page.Categories[0].Category != "new_book_contradiction")) {
			t.Errorf("%s: page %+v", query, page)
		}
		var resp struct{ Counts map[string]int64 }
		admin.call("GET", "/api/reviews/inbox/summary"+query, 200, &resp)
		if resp.Counts["total"] != tc.metadata+tc.identification || resp.Counts["metadata"] != tc.metadata || resp.Counts["identification"] != tc.identification {
			t.Errorf("%s: got %v", query, resp.Counts)
		}
	}
}
