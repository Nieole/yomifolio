package api

import (
	"fmt"
	"testing"

	"yomifolio/internal/database"
)

func TestPersonalFavorites(t *testing.T) {
	c, admin, _ := collectionRoutes(t)
	mkTestUser(t, c.store, "alex", database.RoleRegular)
	other := mkTestUser(t, c.store, "bob", database.RoleRegular)
	server := newRouteServer(t, c)
	a, b := server.signIn("alex"), server.signIn("bob")
	_, ids := seedFranchiseSeries(t, c.store, 2)
	_, same, _ := seedBookFixture(t, c.store, t.TempDir(), "South", "Series B", "b.cbz", 5)
	admin.call("POST", "/api/series/bulk-update", map[string]any{"series_ids": []int64{ids[1]}, "is_favorite": true}, 200, nil)
	set := func(id int64, on bool) {
		t.Helper()
		a.call("PUT", fmt.Sprintf("/api/series/%d/personal-favorite?userId=%d", id, other.ID), map[string]bool{"favorite": on}, 200, nil)
	}
	set(ids[1], true)
	set(same.ID, true)
	set(same.ID, true)
	page := func(user *routeSession, filter string, number, total int, want int64) {
		t.Helper()
		var response SeriesPage
		user.call("GET", fmt.Sprintf("/api/series/search?libraryId=0&limit=1&page=%d&%s", number, filter), nil, 200, &response)
		if response.Total != total || len(response.Items) != min(1, total) || total > 0 && response.Items[0].ID != want {
			t.Fatalf("%s page %d: %+v", filter, number, response)
		}
	}
	const mine = "personalFavorites=true"
	page(b, mine, 1, 0, 0)
	page(a, mine, 1, 2, ids[1])
	page(server.signIn("alex"), mine, 2, 2, same.ID)
	page(a, "sortBy=personal_desc", 1, 3, ids[1])
	page(a, "sortBy=personal_desc", 2, 3, same.ID)
	page(a, "sortBy=personal_asc", 1, 3, ids[0])
	page(b, "sortBy=personal_desc", 1, 3, ids[0])
	page(b, "sortBy=favorite_desc", 1, 3, ids[1])
	var details struct {
		Series struct {
			Mine bool `json:"personal_favorite"`
			Pick bool `json:"is_favorite"`
		} `json:"series"`
	}
	a.call("GET", fmt.Sprintf("/api/series/%d/context", ids[1]), nil, 200, &details)
	if !details.Series.Mine || !details.Series.Pick {
		t.Fatalf("dual flags: %+v", details)
	}
	set(ids[1], false)
	page(a, mine, 1, 1, same.ID)
	page(a, "staffPicks=true", 1, 1, ids[1])
}
