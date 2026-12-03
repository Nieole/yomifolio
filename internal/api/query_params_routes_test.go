package api

import (
	"net/http"
	"testing"

	"yomifolio/internal/database"
)

// TestQueryParametersGivenButUnreadableAreRefused: a query parameter a browser route reads that is
// given but not a value it takes (not a number, out of its range, not one of its choices) answers
// 400 invalid_query, never a quiet default or a value held to the nearest bound. Leaving it out still
// takes the default, which each family's own tests cover.
func TestQueryParametersGivenButUnreadableAreRefused(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "query-admin", database.RoleAdmin)
	admin := newRouteServer(t, c).signIn("query-admin")

	for _, tc := range []struct{ method, path string }{
		{http.MethodGet, "/api/series/search"},
		{http.MethodGet, "/api/series/search?libraryId=-1"},
		{http.MethodGet, "/api/series/search?libraryId=1&limit=abc"},
		{http.MethodGet, "/api/series/search?libraryId=1&limit=0"},
		{http.MethodGet, "/api/series/search?libraryId=1&limit=201"},
		{http.MethodGet, "/api/series/search?libraryId=1&page=0"},
		{http.MethodGet, "/api/series/search?libraryId=1&page=100001"},
		{http.MethodGet, "/api/series/search?libraryId=1&readState=done"},
		{http.MethodGet, "/api/series/search?libraryId=1&minRating=high"},
		{http.MethodGet, "/api/series/search?libraryId=1&maxRating=11"},
		{http.MethodGet, "/api/series/search?libraryId=1&minProgress=-1"},
		{http.MethodGet, "/api/series/search?libraryId=1&maxProgress=101"},
		{http.MethodGet, "/api/series/search?libraryId=1&addedWithinDays=0"},
		{http.MethodGet, "/api/series/search?libraryId=1&addedWithinDays=3651"},
		{http.MethodGet, "/api/series/search?libraryId=1&sortBy=title_asc"},
		{http.MethodGet, "/api/series/search?libraryId=1&sortBy=name_up"},
		{http.MethodGet, "/api/series/search?libraryId=1&sortBy=name"},
		{http.MethodGet, "/api/series/recent-read?libraryId=1&limit=201"},
		{http.MethodGet, "/api/tags/search?limit=101"},
		{http.MethodGet, "/api/authors/search?limit=x"},
		{http.MethodGet, "/api/recommendations?refresh=maybe"},
		{http.MethodPost, "/api/libraries/1/scan?force=maybe"},
		{http.MethodGet, "/api/system/tasks?status=done"},
		{http.MethodGet, "/api/system/tasks?scope=world"},
		{http.MethodGet, "/api/system/tasks?scope_id=abc"},
		{http.MethodGet, "/api/system/tasks?task_id=-1"},
		{http.MethodGet, "/api/system/tasks?limit=0"},
		{http.MethodGet, "/api/system/tasks?limit=501"},
		{http.MethodGet, "/api/system/tasks/summary?limit=x"},
		{http.MethodDelete, "/api/system/tasks?status=done"},
		{http.MethodGet, "/api/system/logs?limit=0"},
		{http.MethodGet, "/api/system/logs?limit=2001"},
		{http.MethodGet, "/api/system/logs?level=TRACE"},
		{http.MethodGet, "/api/system/koreader/unmatched?limit=201"},
		{http.MethodGet, "/api/system/koreader/devices?limit=0"},
		{http.MethodGet, "/api/collection-views/smart/1/series?limit=101"},
		{http.MethodGet, "/api/collection-views/smart/1/snapshot-preview?preview_limit=51"},
		{http.MethodGet, "/api/collection-views/smart/1/snapshot-preview?limit=1001"},
		{http.MethodGet, "/api/relocation-plans/1/details?limit=101"},
		{http.MethodGet, "/api/relocation-plans/1/details?limit=0"},
		{http.MethodGet, "/api/series/1/scrape-search?limit=51"},
		{http.MethodGet, "/api/series/1/scrape-search?offset=1001"},
		{http.MethodGet, "/api/identification/pending?limit=51"},
		{http.MethodGet, "/api/identification/pending?offset=-1"},
		{http.MethodGet, "/api/mcp/operations?limit=0"},
		{http.MethodGet, "/api/mcp/operations?limit=51"},
		{http.MethodGet, "/api/mcp/operations?before=-1"},
		{http.MethodGet, "/api/mcp/operations?series_id=-1"},
		{http.MethodGet, "/api/health/report?limit=201"},
		{http.MethodGet, "/api/health/report?library_id=-1"},
		{http.MethodGet, "/api/health/report?type=bogus"},
	} {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			admin.t = t
			answer := admin.refused(tc.method, tc.path, nil, http.StatusBadRequest, "invalid_query")
			if answer.ZH == "" || answer.EN == "" {
				t.Fatalf("message zh %q en %q", answer.ZH, answer.EN)
			}
		})
	}
}

// TestQueryParametersAtTheirBoundsAreTaken: the bounds themselves are values a route takes, so the
// refusals above are about the value and not the parameter.
func TestQueryParametersAtTheirBoundsAreTaken(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "query-admin", database.RoleAdmin)
	admin := newRouteServer(t, c).signIn("query-admin")

	for _, path := range []string{
		"/api/series/search?libraryId=1&limit=200&page=100000&readState=completed&minRating=0&maxRating=10&minProgress=0&maxProgress=100&addedWithinDays=3650&sortBy=favorite_desc",
		"/api/series/search?libraryId=1&limit=1&minRating=3.5&addedWithinDays=1&sortBy=read_asc",
		"/api/series/recent-read?libraryId=1&limit=200",
		"/api/tags/search?limit=100",
		"/api/authors/search?limit=1",
		"/api/system/tasks?status=interrupted&scope=series&scope_id=1&task_id=1&limit=500",
		"/api/system/logs?limit=2000&level=all",
		"/api/system/koreader/unmatched?limit=200",
		"/api/health/report?limit=200&type=missing_cover",
		"/api/metadata/reviews?library_id=0&limit=100",
		"/api/ai-grouping/reviews?status=applied&limit=1",
	} {
		t.Run(path, func(t *testing.T) {
			admin.t = t
			admin.call(http.MethodGet, path, nil, http.StatusOK, nil)
		})
	}
}
