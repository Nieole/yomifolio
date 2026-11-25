package api

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"yomifolio/internal/application/identification"
)

// Moving a library to a new root keeps its series' identifications and excluded candidates.
func TestRelocationKeepsIdentification(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, book := seedBookFixture(t, store, root, "old", "series", "book.cbz", 1)
	seedBookArchivePages(t, c, book, png1x1)
	ctx := context.Background()
	if _, err := store.DB().Exec(`INSERT INTO series_identifications(series_id,source,entry_id,entry_url,source_title,confirmer,reason,confirmed_at) VALUES(?,'bangumi','42','https://bgm.tv/subject/42','Title','human','picked',?)`, series.ID, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB().Exec(`INSERT INTO series_excluded_candidates(series_id,source,entry_id,entry_url,origin,created_at) VALUES(?,'bangumi','7','','owner_veto',?)`, series.ID, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	ids := identification.New(store.DB(), nil, nil)
	before, err := ids.Get(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "new")
	if err = os.Rename(lib.Path, target); err != nil {
		t.Fatal(err)
	}
	if _, err = store.DB().Exec(`UPDATE libraries SET path=? WHERE id=?`, target, lib.ID); err != nil {
		t.Fatal(err)
	}
	plan := startRepairPreview(t, c, lib.ID, lib.Path, target)
	if op := awaitRelocationOperation(t, c, submitRelocation(t, c, plan.ID).ID); op.Status != "completed" {
		t.Fatalf("relocation %+v", op)
	}
	moved, _ := store.GetSeries(ctx, series.ID)
	if moved.Path != filepath.Join(target, "series") {
		t.Fatalf("series not moved: %s", moved.Path)
	}
	after, err := ids.Get(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	if after.Status != identification.Identified || len(after.Identifications) != 1 || after.Identifications[0].EntryID != "42" || after.Identifications[0].Confirmer != "human" ||
		len(after.ExcludedCandidates) != 1 || after.ExcludedCandidates[0].EntryID != before.ExcludedCandidates[0].EntryID {
		t.Fatalf("identification after relocation %+v, before %+v", after, before)
	}
}
