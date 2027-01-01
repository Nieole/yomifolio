// The maintenance page's rebuilds as the browser runs them: through the full route table, signed in
// as an administrator. A rebuild that starts a run answers 202 with the notice the page shows; a
// second launch while one is queued joins it, so it answers the same.

package api

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestMaintenanceRebuildsAnswerTheNoticeThePageShows(t *testing.T) {
	cases := []struct {
		path   string
		status int
		zh, en string
	}{
		{"/api/system/rebuild-index", http.StatusAccepted, "全站搜索索引重建任务已提交。", "Site-wide search index rebuild submitted."},
		{"/api/system/rebuild-thumbnails", http.StatusAccepted, "全站缩略图缓存重建任务已提交。", "Site-wide thumbnail cache rebuild submitted."},
		{"/api/system/cleanup-thumbnails", http.StatusAccepted, "已在后台启动无效封面资源清理任务。", "Started a background task to clean up orphaned cover assets."},
		{"/api/system/rebuild-file-identities", http.StatusAccepted, "全站文件指纹重建任务已提交。", "Site-wide file fingerprint rebuild submitted."},
		{"/api/system/rebuild-initials", http.StatusOK, "首字母索引重建完成", "Rebuilt initial letters successfully"},
	}
	for _, tc := range cases {
		t.Run(tc.path, func(t *testing.T) {
			c, _, _, _ := newTestController(t)
			admin := adminRoutesOf(t, c)
			for locale, want := range map[string]string{"zh-CN": tc.zh, "en-US": tc.en} {
				rec := admin.do(http.MethodPost, tc.path, locale, "")
				var notice MaintenanceNotice
				if err := json.Unmarshal(rec.Body.Bytes(), &notice); err != nil || rec.Code != tc.status || notice.Message != want {
					t.Errorf("%s: %d %s, want %d with %q", locale, rec.Code, rec.Body, tc.status, want)
				}
			}
		})
	}
}
