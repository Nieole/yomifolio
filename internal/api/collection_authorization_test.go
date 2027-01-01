package api

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"yomifolio/internal/database"
	"yomifolio/internal/organize"
)

func TestRegularUserCanReadButCannotMutateManualCollections(t *testing.T) {
	controller, srv := authTestServer(t)
	hash, err := testPasswordHash("password1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := controller.store.CreateUser(context.Background(), database.CreateUserParams{Username: "reader", PasswordHash: hash, Role: database.RoleRegular}); err != nil {
		t.Fatal(err)
	}
	id, err := organize.NewCollections(controller.store).Create(context.Background(), "Picks", "")
	if err != nil {
		t.Fatal(err)
	}
	client := newAuthClient(t)
	response, data := authDo(t, client, http.MethodPost, srv.URL+"/api/auth/login", "", map[string]string{"username": "reader", "password": "password1"})
	if response.StatusCode != http.StatusOK {
		t.Fatalf("login %d: %s", response.StatusCode, data)
	}
	var session authSessionResponse
	if err := json.Unmarshal(data, &session); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/api/collections/", "/api/collection-views", "/api/collections/" + itoa(id) + "/series"} {
		response, data := authDo(t, client, http.MethodGet, srv.URL+path, "", nil)
		if response.StatusCode != http.StatusOK {
			t.Fatalf("read %s: %d %s", path, response.StatusCode, data)
		}
	}
	for _, request := range []struct {
		method, path string
		body         any
	}{
		{http.MethodGet, "/api/series/matching-ids?libraryId=0", nil},
		{http.MethodPost, "/api/collections/" + itoa(id) + "/selection", map[string]any{"series_ids": []int64{1}, "library_id": 0}},
		{http.MethodPost, "/api/collections/", map[string]string{"name": "Other"}},
		{http.MethodPost, "/api/collection-views/smart/1/snapshot", map[string]string{"name": "Snapshot"}},
		{http.MethodPut, "/api/collections/" + itoa(id), map[string]string{"name": "Edited"}},
		{http.MethodDelete, "/api/collections/" + itoa(id), nil},
		{http.MethodPost, "/api/collections/" + itoa(id) + "/series", map[string]any{"series_ids": []int64{1}}},
		{http.MethodDelete, "/api/collections/" + itoa(id) + "/series/1", nil},
	} {
		response, data := authDo(t, client, request.method, srv.URL+request.path, session.CSRFToken, request.body)
		if response.StatusCode != http.StatusForbidden {
			t.Fatalf("mutation %s %s: %d %s", request.method, request.path, response.StatusCode, data)
		}
	}
}

func TestCollectionMatchingSelection(t *testing.T) {
	c, srv := authTestServer(t)
	cl := newAuthClient(t)
	_, data := authDo(t, cl, http.MethodPost, srv.URL+"/api/auth/setup", "", map[string]string{"username": "admin", "password": "password1"})
	var session authSessionResponse
	if err := json.Unmarshal(data, &session); err != nil || session.CSRFToken == "" {
		t.Fatal(string(data))
	}
	lib, first, _ := seedBookFixture(t, c.store, t.TempDir(), "North", "Spring", "One.cbz", 2)
	_, other, _ := seedBookFixture(t, c.store, t.TempDir(), "South", "Spring", "Two.cbz", 2)
	create := func(name string) int64 {
		s, err := c.store.CreateSeries(context.Background(), database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: name})
		if err != nil {
			t.Fatal(err)
		}
		return s.ID
	}
	removed := create("Spring Two")
	create("Fall")
	res, data := authDo(t, cl, http.MethodGet, srv.URL+"/api/series/matching-ids?libraryId="+itoa(lib.ID)+"&q=Spring&limit=1", "", nil)
	var ids []int64
	if res.StatusCode != 200 || json.Unmarshal(data, &ids) != nil || len(ids) != 2 || ids[0] != first.ID || ids[1] != removed {
		t.Fatalf("matching %d %s", res.StatusCode, data)
	}
	create("Spring Three")
	if err := c.store.DeleteSeries(context.Background(), removed); err != nil {
		t.Fatal(err)
	}
	id, err := organize.NewCollections(c.store).Create(context.Background(), "Frozen", "")
	if err != nil {
		t.Fatal(err)
	}
	url := srv.URL + "/api/collections/" + itoa(id)
	for _, expected := range []int{1, 0} {
		res, data = authDo(t, cl, http.MethodPost, url+"/selection?libraryId="+itoa(lib.ID), session.CSRFToken, map[string]any{"series_ids": append(ids, other.ID, first.ID)})
		var result struct{ Added, Existing, Unavailable int }
		if res.StatusCode != 201 || json.Unmarshal(data, &result) != nil || result.Added != expected || result.Existing != 1-expected || result.Unavailable != 2 {
			t.Fatalf("add %d %s", res.StatusCode, data)
		}
	}
	res, data = authDo(t, cl, http.MethodGet, url+"/series", "", nil)
	var members []CollectionSeriesItem
	if res.StatusCode != 200 || json.Unmarshal(data, &members) != nil || len(members) != 1 || members[0].SeriesID != first.ID {
		t.Fatalf("members %d %s", res.StatusCode, data)
	}
}
