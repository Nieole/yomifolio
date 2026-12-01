package api

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
)

func TestRelationWritesKeepFranchiseProtocolAndGraphIdentity(t *testing.T) {
	c, admin := relationRoutes(t)
	store := c.store
	libraryID, ids := seedFranchiseSeries(t, store, 3)
	admin.call(http.MethodPost, seriesPath(ids[0], "/relations"), map[string]any{"target_series_id": ids[1]}, http.StatusCreated, nil)
	c.runtime.WaitBackground()
	snapshots := readFranchises(t, store)
	if len(snapshots) != 1 {
		t.Fatalf("snapshots=%+v", snapshots)
	}
	collectionID := snapshots[0].ID
	list, err := c.relations.List(context.Background(), ids[0])
	if err != nil {
		t.Fatal(err)
	}
	admin.call(http.MethodPut, "/api/relations/"+strconv.FormatInt(list[0].ID, 10), map[string]any{"relation_type": "spinoff"}, http.StatusOK, nil)
	c.runtime.WaitBackground()
	after := readFranchises(t, store)
	if len(after) != 1 || after[0].ID != collectionID {
		t.Fatalf("identity=%+v", after)
	}
	opds := httptest.NewRecorder()
	c.reader.opdsStaticCollectionSeries(opds, requestWithRouteParam(http.MethodGet, "/opds/v1.2/collections/1", nil, "collectionId", strconv.FormatInt(collectionID, 10)))
	var feed OPDSFeed
	if err := xml.Unmarshal(opds.Body.Bytes(), &feed); err != nil {
		t.Fatal(err)
	}
	if opds.Code != http.StatusOK || len(feed.Entries) != 2 {
		t.Fatalf("OPDS %d: %+v", opds.Code, feed)
	}
	mihon := httptest.NewRecorder()
	c.reader.mihonCollectionSeries(mihon, requestWithRouteParam(http.MethodGet, "/api/mihon/v1/collections/1/series", nil, "collectionId", strconv.FormatInt(collectionID, 10)))
	var page MihonSeriesPageResponse
	if err := json.NewDecoder(mihon.Body).Decode(&page); err != nil {
		t.Fatal(err)
	}
	if mihon.Code != http.StatusOK || page.Total != 2 {
		t.Fatalf("Mihon %d: %+v", mihon.Code, page)
	}
	var edges []FranchiseRelation
	admin.call(http.MethodGet, "/api/libraries/"+strconv.FormatInt(libraryID, 10)+"/franchise", nil, http.StatusOK, &edges)
	if len(edges) != 1 || edges[0].RelationType != "spinoff" {
		t.Fatalf("graph %+v", edges)
	}
}
