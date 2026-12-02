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

func TestAIGroupingAppliedIdentityRemainsReadableByProtocols(t *testing.T) {
	c, _, review, candidates := seedAIGroupingReviewWithCollections(t, "Protocol Picks")
	var applied AIGroupingCollectionApplication
	adminRoutesOf(t, c).call(http.MethodPost, candidatePath(review.ID, candidates[0].ID, "/apply"), http.StatusOK, &applied)
	if applied.CreatedCollectionID == 0 {
		t.Fatalf("apply: %+v", applied)
	}
	id := strconv.FormatInt(applied.CreatedCollectionID, 10)
	opds := httptest.NewRecorder()
	c.reader.opdsStaticCollectionSeries(opds, requestWithRouteParam(http.MethodGet, "/opds/v1.2/collections/"+id, nil, "collectionId", id))
	var feed OPDSFeed
	if err := xml.Unmarshal(opds.Body.Bytes(), &feed); err != nil {
		t.Fatal(err)
	}
	if opds.Code != http.StatusOK || feed.Title != "Protocol Picks" || len(feed.Entries) != 1 {
		t.Fatalf("OPDS %d: %+v", opds.Code, feed)
	}
	mihon := httptest.NewRecorder()
	c.reader.mihonCollectionSeries(mihon, requestWithRouteParam(http.MethodGet, "/api/mihon/v1/collections/"+id+"/series", nil, "collectionId", id))
	var page MihonSeriesPageResponse
	if err := json.NewDecoder(mihon.Body).Decode(&page); err != nil {
		t.Fatal(err)
	}
	if mihon.Code != http.StatusOK || page.Total != 1 {
		t.Fatalf("Mihon %d: %+v", mihon.Code, page)
	}
	stored, err := c.organizationHTTP.grouping.Review(context.Background(), review.ID)
	if err != nil || stored.Collections[0].CreatedCollectionID.Int64 != applied.CreatedCollectionID {
		t.Fatalf("review=%+v err=%v", stored, err)
	}
}
