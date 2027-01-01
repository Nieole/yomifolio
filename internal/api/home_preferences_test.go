package api

import (
	"net/http"
	"slices"
	"testing"

	"yomifolio/internal/database"
)

func TestHomePreferencesFollowTheReader(t *testing.T) {
	c, store, _, _ := newTestController(t)
	owner := mkTestUser(t, store, "owner", database.RoleAdmin)
	mkTestUser(t, store, "other", database.RoleAdmin)
	server := newRouteServer(t, c)
	admin := server.signIn("owner")
	reader, _ := readerAt(t, server, store, "reader")
	const path = "/api/preferences/home"
	layout := map[string]any{"modules": []string{"admin", "reading", "libraries"}}
	admin.call(http.MethodPut, path, layout, http.StatusOK, nil)
	reader.call(http.MethodPut, path, layout, http.StatusBadRequest, nil)
	var got struct{ Modules []string }
	defaults := []string{"continue", "libraries", "updated", "added", "recommendations", "reading"}
	reader.call(http.MethodGet, path, nil, http.StatusOK, &got)
	if !slices.Equal(got.Modules, defaults) {
		t.Fatal(got)
	}
	reader.call(http.MethodPut, path, map[string]any{"modules": []string{}}, http.StatusOK, nil)
	server.signIn("reader").call(http.MethodGet, path, nil, http.StatusOK, &got)
	if got.Modules == nil || len(got.Modules) != 0 {
		t.Fatal(got)
	}
	reader.call(http.MethodPut, path, map[string]any{"reset": true}, http.StatusOK, &got)
	if !slices.Equal(got.Modules, defaults) {
		t.Fatal(got)
	}
	if err := store.UpdateUserProfile(t.Context(), owner.ID, "owner", database.RoleRegular); err != nil {
		t.Fatal(err)
	}
	demoted := server.signIn("owner")
	for _, invalid := range [][]string{{"reading", "reading"}, {"bogus"}, nil} {
		demoted.call(http.MethodPut, path, map[string]any{"modules": invalid}, http.StatusBadRequest, nil)
	}
	demoted.call(http.MethodGet, path, nil, http.StatusOK, &got)
	if !slices.Equal(got.Modules, []string{"reading", "libraries"}) {
		t.Fatal(got)
	}
}
