package api

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/task"
)

type AIRecommendationResponse struct {
	SeriesID  int64  `json:"series_id"`
	Reason    string `json:"reason"`
	Title     string `json:"title"`
	CoverPath string `json:"cover_path"`
}

// mountAIGrouping serves starting an AI grouping of one library; the proposals it produces are
// decided through the review routes (mountReviews).
func (c *maintenanceHTTP) mountAIGrouping(r chi.Router) {
	jsonRoute(r, http.MethodPost, "/libraries/{libraryId}/ai-grouping", http.StatusAccepted, nil, c.aiGroupingLibrary)
}

// aiGroupingLibrary queues the run that asks the LLM to group the library's series, in the request's
// interface language, and answers that run.
func (c *maintenanceHTTP) aiGroupingLibrary(r *http.Request) (LibraryRunStart, error) {
	libID, err := parseID(r, "libraryId")
	if err != nil {
		return LibraryRunStart{}, err
	}
	launched, err := c.intelligence.GroupLibrary(r.Context(), libID, requestLocale(r), task.TriggerManual)
	if err != nil {
		return LibraryRunStart{}, taskLaunchError(err)
	}
	return libraryRunStart(launched), nil
}

// purgeRecommendationCache 清空 AI 推荐缓存（库结构变化后调用）。
// 与 invalidateDashboardStatsCache / purgeReadingPathCaches 并列，让删库那三行读起来是一件事。
