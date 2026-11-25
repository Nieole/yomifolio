package enrichment_test

import (
	"path/filepath"
	"testing"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

// Evidence that is not a proposal still leaves field provenance pointing at its
// source, and undo reclaims only the provenance that operation wrote.
func TestNonProposalEvidenceProvenanceAndUndo(t *testing.T) {
	path := filepath.Join(t.TempDir(), "evidence.db")
	if err := database.Migrate(path); err != nil {
		t.Fatal(err)
	}
	store, err := database.NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx := t.Context()
	db := store.DB()
	if _, err = db.Exec(`INSERT INTO users(id,username,role) VALUES(1,'owner','admin')`); err != nil {
		t.Fatal(err)
	}
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "L", Path: t.TempDir(), ScanMode: "none"})
	if err != nil {
		t.Fatal(err)
	}
	series, err := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: "S", Path: lib.Path + "/s"})
	if err != nil {
		t.Fatal(err)
	}
	// An unrelated earlier origin must survive the undo below.
	if _, err = db.Exec(`INSERT INTO series_metadata_provenance(series_id,field_name,value,source) VALUES(?,'title','Kept','manual')`, series.ID); err != nil {
		t.Fatal(err)
	}
	svc := enrichment.New(db, evidence{}, nil)
	actor := delegated.Subject{UserID: 1}
	source := enrichment.EvidenceSource{Kind: "identification", ID: 7}
	facts := metadata.FieldEvidence{Source: "bangumi", Metadata: metadata.SourceFacts{Summary: "Space journey", SourceURL: "https://bgm.tv/subject/1"}}
	out, err := svc.ApplyEvidence(ctx, actor, enrichment.EvidenceInput{
		RequestKey: "id-fill", SeriesID: series.ID, Fields: []string{"summary"},
		Source: source, Reason: "Confirmed identification",
		Evidence: map[string][]metadata.FieldEvidence{"summary": {facts}},
	})
	if err != nil || out.Outcome != "changed" || out.Evidence == nil || *out.Evidence != source {
		t.Fatalf("%+v %v", out, err)
	}
	var kind string
	var id int64
	if err = db.QueryRow(`SELECT evidence_kind,evidence_id FROM series_metadata_provenance WHERE series_id=? AND field_name='summary' AND review_id IS NULL`, series.ID).Scan(&kind, &id); err != nil || kind != "identification" || id != 7 {
		t.Fatalf("provenance %q %d %v", kind, id, err)
	}
	if _, err = svc.Undo(ctx, actor, enrichment.UndoInput{RequestKey: "id-undo", OperationID: out.ID}); err != nil {
		t.Fatal(err)
	}
	var fields []string
	rows, err := db.Query(`SELECT field_name FROM series_metadata_provenance WHERE series_id=?`, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var f string
		if err = rows.Scan(&f); err != nil {
			t.Fatal(err)
		}
		fields = append(fields, f)
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	rows.Close()
	if len(fields) != 1 || fields[0] != "title" {
		t.Fatalf("undo reclaimed the wrong provenance: %v", fields)
	}
}
