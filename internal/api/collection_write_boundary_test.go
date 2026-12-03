package api

import (
	"context"
	"net/http"
	"strconv"
	"testing"

	"yomifolio/internal/organize"
)

func TestCollectionAddMissingSeriesReturnsNotFoundAndKeepsBatchAtomic(t *testing.T) {
	c, admin, root := collectionRoutes(t)
	_, _, book := seedBookFixture(t, c.store, root, "Lib", "Series", "01.cbz", 20)
	collections := organize.NewCollections(c.store)
	id, err := collections.Create(context.Background(), "Picks", "")
	if err != nil {
		t.Fatal(err)
	}
	admin.refused(http.MethodPost, collectionPath(id, "/series"), map[string]any{"series_ids": []int64{book.SeriesID, 999999}}, http.StatusNotFound, "series_not_found")
	members, err := collections.Members(context.Background(), id)
	if err != nil || len(members) != 0 {
		t.Fatalf("partial batch=%+v err=%v", members, err)
	}
}

func TestSnapshotMissingMemberReturnsNotFoundAndRollsBackCollection(t *testing.T) {
	c, admin, root := collectionRoutes(t)
	_, _, book := seedBookFixture(t, c.store, root, "Lib", "Series", "01.cbz", 20)
	filter, err := organize.NewSmartCollections(c.store).Save(context.Background(), book.LibraryID, organize.SaveSmartFilter{Name: "Shelf"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.store.DB().Exec(`CREATE TRIGGER remove_snapshot_member AFTER INSERT ON collections BEGIN DELETE FROM series;END`); err != nil {
		t.Fatal(err)
	}
	admin.refused(http.MethodPost, "/api/collection-views/smart/"+strconv.FormatInt(filter.ID, 10)+"/snapshot", map[string]any{"name": "Snapshot"}, http.StatusNotFound, "series_not_found")
	list, err := organize.NewCollections(c.store).List(context.Background())
	if err != nil || len(list) != 0 {
		t.Fatalf("partial snapshot=%+v err=%v", list, err)
	}
}

func TestSnapshotWhoseCollectionVanishesReturnsNotFound(t *testing.T) {
	c, admin, root := collectionRoutes(t)
	_, _, book := seedBookFixture(t, c.store, root, "Lib", "Series", "01.cbz", 20)
	filter, err := organize.NewSmartCollections(c.store).Save(context.Background(), book.LibraryID, organize.SaveSmartFilter{Name: "Shelf"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.store.DB().Exec(`CREATE TRIGGER remove_snapshot_owner AFTER INSERT ON collections BEGIN DELETE FROM collections;END`); err != nil {
		t.Fatal(err)
	}
	admin.refused(http.MethodPost, "/api/collection-views/smart/"+strconv.FormatInt(filter.ID, 10)+"/snapshot", map[string]any{"name": "Snapshot"}, http.StatusNotFound, "collection_not_found")
}
