package api

import (
	"net/http"
	"strconv"
	"testing"

	"yomifolio/internal/database"
)

func TestLibraryPreferencesFollowTheReader(t *testing.T) {
	c, store, _, _ := newTestController(t)
	a, _, _ := seedBookFixture(t, store, t.TempDir(), "A", "Alpha", "a.cbz", 10)
	b, _, _ := seedBookFixture(t, store, t.TempDir(), "B", "Beta", "b.cbz", 10)
	server := newRouteServer(t, c)
	alice, _ := readerAt(t, server, store, "alice")
	bob, _ := readerAt(t, server, store, "bob")
	alice.call(http.MethodPut, "/api/preferences/libraries", map[string]any{"order": []int64{b.ID, a.ID}, "pinned_count": 1}, http.StatusOK, nil)
	var list []struct {
		Name   string
		Pinned bool
	}
	server.signIn("alice").call(http.MethodGet, "/api/libraries", nil, http.StatusOK, &list)
	if len(list) != 2 || list[0].Name != "B" || !list[0].Pinned || list[1].Pinned {
		t.Fatalf("alice sees %+v", list)
	}
	bob.call(http.MethodGet, "/api/libraries", nil, http.StatusOK, &list)
	if len(list) != 2 || list[0].Name != "A" || list[0].Pinned || list[1].Pinned {
		t.Fatalf("bob sees %+v", list)
	}
}

func TestLibraryPreferencesPrioritizeFrequentReadingUntilOrdered(t *testing.T) {
	c, store, _, _ := newTestController(t)
	var ids []int64
	server := newRouteServer(t, c)
	reader, _ := readerAt(t, server, store, "reader")
	for _, name := range []string{"A", "B", "C", "D", "E", "F", "G"} {
		lib, _, book := seedBookFixture(t, store, t.TempDir(), name, name, "1.cbz", 10)
		ids = append(ids, lib.ID)
		if name == "G" {
			readPage(t, reader, book.ID, 4)
		}
	}
	check := func(first string) {
		t.Helper()
		var list []LibraryView
		reader.call(http.MethodGet, "/api/libraries", nil, http.StatusOK, &list)
		if len(list) == 0 || list[0].Name != first {
			t.Fatalf("expected %q first, saw %v", first, list)
		}
	}
	check("G")
	reader.call(http.MethodPut, "/api/preferences/libraries", LibraryOrder{Order: ids}, http.StatusOK, nil)
	reader.call(http.MethodPut, "/api/preferences/libraries", LibraryOrder{Order: ids, PinnedCount: 8}, http.StatusBadRequest, nil)
	reader.call(http.MethodPut, "/api/preferences/libraries", LibraryOrder{Order: []int64{ids[1], 9999}}, http.StatusNotFound, nil)
	check("A")
}

func TestLibraryPreferencesTrackLiveLibrariesAfterDemotion(t *testing.T) {
	c, store, _, _ := newTestController(t)
	a, _, _ := seedBookFixture(t, store, t.TempDir(), "A", "Alpha", "a.cbz", 10)
	b, _, _ := seedBookFixture(t, store, t.TempDir(), "B", "Beta", "b.cbz", 10)
	d, _, _ := seedBookFixture(t, store, t.TempDir(), "D", "Delta", "d.cbz", 10)
	owner := mkTestUser(t, store, "owner", database.RoleAdmin)
	mkTestUser(t, store, "other", database.RoleAdmin)
	server := newRouteServer(t, c)
	admin := server.signIn("owner")
	admin.call(http.MethodPut, "/api/preferences/libraries", LibraryOrder{Order: []int64{b.ID, d.ID, a.ID}, PinnedCount: 2}, http.StatusOK, nil)
	admin.call(http.MethodDelete, "/api/libraries/"+strconv.FormatInt(b.ID, 10), nil, http.StatusOK, nil)
	if _, err := store.UpdateLibrary(t.Context(), database.UpdateLibraryParams{ID: d.ID, Name: "Z", Path: d.Path, ScanMode: d.ScanMode, ScanInterval: 60, ScanFormats: d.ScanFormats}); err != nil {
		t.Fatal(err)
	}
	seedBookFixture(t, store, t.TempDir(), "0", "New", "0.cbz", 10)
	if err := store.UpdateUserProfile(t.Context(), owner.ID, "owner", database.RoleRegular); err != nil {
		t.Fatal(err)
	}
	var list []LibraryView
	server.signIn("owner").call(http.MethodGet, "/api/libraries", nil, http.StatusOK, &list)
	if len(list) != 3 || list[0].Name != "Z" || !list[0].Pinned || list[0].Path != "" || list[1].Name != "A" || list[2].Name != "0" || list[2].Pinned {
		t.Fatalf("after changes %+v", list)
	}
}
