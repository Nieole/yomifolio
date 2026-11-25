package enrichment

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/seriesmeta"
)

// ErrNotCorrectable refuses a correction of a value that no source record backs as current:
// a human edit, a ComicInfo import, a locked field or a value changed since its source wrote it.
var ErrNotCorrectable = errors.New("field value is not source-backed")

// CorrectableFields are the fields an agent may correct.
var CorrectableFields = []string{"title", "summary", "publisher", "status", "rating"}

// CorrectionInput replaces one source-backed field value with a reason.
type CorrectionInput struct {
	RequestKey string `json:"request_key" jsonschema:"1-80 printable ASCII; the same key replays the original receipt"`
	SeriesID   int64  `json:"series_id"`
	Field      string `json:"field" jsonschema:"title, summary, publisher, status or rating"`
	Value      string `json:"value" jsonschema:"the corrected value; rating is a number 0..10"`
	Reason     string `json:"reason" jsonschema:"one checkable sentence, at most 300 characters"`
}

// Correct replaces one field whose current value still equals the value its source record
// stored, and saves an undoable receipt. The source record itself stays, so the corrected value
// is no longer source-backed and only an undo makes the field correctable again. Locked fields,
// including a scan placeholder title, are refused.
func (s *Service) Correct(ctx context.Context, actor delegated.Subject, in CorrectionInput) (Operation, error) {
	reason := strings.TrimSpace(in.Reason)
	value := strings.TrimSpace(in.Value)
	// Covers, tags, authors and links are never source-backed scalars an agent may overwrite.
	if slices.Contains([]string{"cover", "tags", "authors", "source_links"}, in.Field) {
		return Operation{}, ErrNotCorrectable
	}
	if !validKey(in.RequestKey) || in.SeriesID <= 0 || !slices.Contains(CorrectableFields, in.Field) || reason == "" || utf8.RuneCountInString(reason) > 300 || value == "" {
		return Operation{}, delegated.ErrInvalid
	}
	var rating float64
	if in.Field == "rating" {
		r, err := strconv.ParseFloat(value, 64)
		if err != nil || math.IsNaN(r) || r < 0 || r > 10 {
			return Operation{}, delegated.ErrInvalid
		}
		rating = r
	}
	raw, _ := json.Marshal(in)
	sum := sha256.Sum256(append([]byte("correct-v1\x00"), raw...))
	digest := hex.EncodeToString(sum[:])
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Operation{}, err
	}
	defer tx.Rollback()
	q := database.New(tx)
	j := database.MetadataJournal{Tx: tx}
	current, before, err := readState(ctx, q, in.SeriesID)
	if err != nil {
		return Operation{}, delegated.ErrDenied
	}
	if err = authorize(ctx, tx, actor, current.LibraryID, true); err != nil {
		return Operation{}, err
	}
	if out, found, e := retry(ctx, j, actor, in.RequestKey, digest); e != nil || found {
		return out, e
	}
	if seriesmeta.EnrichmentLocked(current, in.Field) {
		return Operation{}, ErrNotCorrectable
	}
	var stored, source, sourceURL string
	err = tx.QueryRowContext(ctx, `SELECT value, source, source_url FROM series_metadata_provenance WHERE series_id=? AND field_name=?`, current.ID, in.Field).Scan(&stored, &source, &sourceURL)
	if errors.Is(err, sql.ErrNoRows) {
		return Operation{}, ErrNotCorrectable
	}
	if err != nil {
		return Operation{}, err
	}
	out := operation(actor, in.RequestKey, current.ID, current.LibraryID, "enrich")
	out.Before, out.After = before, before
	if in.Field == "rating" {
		now, _ := json.Marshal(before.Rating)
		if before.Rating == nil || string(now) != stored {
			return Operation{}, ErrNotCorrectable
		}
		out.After.Rating = &rating
	} else {
		target := scalar(&out.After, in.Field)
		if *target == nil || **target != stored {
			return Operation{}, ErrNotCorrectable
		}
		*target = &value
	}
	audit := FieldAudit{Field: in.Field, Reason: reason, Sources: []metadata.FieldEvidence{{Source: source, Metadata: metadata.SourceFacts{SourceURL: sourceURL}}}}
	if audit.Changed = !same(before, out.After, in.Field); audit.Changed {
		out.Fields = append(out.Fields, audit)
		out.Outcome, out.Applied = "changed", true
		failed, e := j.TryChange(ctx, func() error {
			return writeState(ctx, tx, q, current, out.After, changedFields(out.Fields))
		})
		if e != nil {
			return Operation{}, e
		}
		if failed {
			out.Applied, out.Outcome, out.Reason, out.After = false, "failed", "metadata write failed; nothing changed", out.Before
			out.Fields[0].Changed = false
		}
	}
	if err = save(ctx, j, out, digest); err != nil {
		return Operation{}, err
	}
	if err = tx.Commit(); err != nil {
		return Operation{}, err
	}
	if out.Applied && s.publish != nil {
		s.publish()
	}
	return out, nil
}

// Withdrawal names the identification whose supplementation is withdrawn.
type Withdrawal struct {
	SeriesID int64
	Source   string
	EntryID  string
	Reason   string
}

// Withdraw reverses, inside the caller's transaction, the fields identification receipts filled
// from one identified source entry and that nobody changed since, under the same expected-value
// and lock checks as Undo. Changed fields stay. It always saves a receipt, undoable like any
// other; the original receipts stay as they are. Their identification provenance is forgotten
// for the reversed fields.
func (s *Service) Withdraw(ctx context.Context, tx *sql.Tx, actor delegated.Subject, in Withdrawal) (Operation, error) {
	if in.SeriesID <= 0 || in.Source == "" || strings.TrimSpace(in.Reason) == "" {
		return Operation{}, delegated.ErrInvalid
	}
	q := database.New(tx)
	j := database.MetadataJournal{Tx: tx}
	current, before, err := readState(ctx, q, in.SeriesID)
	if err != nil {
		return Operation{}, delegated.ErrDenied
	}
	if err = authorize(ctx, tx, actor, current.LibraryID, true); err != nil {
		return Operation{}, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT payload FROM metadata_operations WHERE series_id=? AND outcome='changed' ORDER BY sequence DESC`, current.ID)
	if err != nil {
		return Operation{}, err
	}
	var receipts []Operation
	for rows.Next() {
		var payload string
		if err = rows.Scan(&payload); err != nil {
			rows.Close()
			return Operation{}, err
		}
		var op Operation
		if json.Unmarshal([]byte(payload), &op) == nil && op.Kind == "enrich" && op.Evidence != nil && op.Evidence.Kind == EvidenceIdentification && !op.UndoUnavailable {
			receipts = append(receipts, op)
		}
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return Operation{}, err
	}
	out := operation(actor, "", current.ID, current.LibraryID, "enrich")
	out.RequestKey = "withdrawal-" + out.ID
	out.Before, out.After = before, before
	done := map[string]bool{}
	for _, original := range receipts {
		undone, e := j.UndoneBy(ctx, original.ID)
		if e != nil {
			return Operation{}, e
		}
		if undone != "" {
			continue
		}
		for _, field := range original.Fields {
			if !field.Changed || done[field.Field] || !slices.ContainsFunc(field.Sources, func(e metadata.FieldEvidence) bool {
				return e.Source == in.Source && e.CandidateID == in.EntryID
			}) {
				continue
			}
			done[field.Field] = true
			placeholder := field.Field == "title" && original.Before.Title != nil && *original.Before.Title == current.Name
			if (seriesmeta.EnrichmentLocked(current, field.Field) && !placeholder) || !same(before, original.After, field.Field) {
				continue
			}
			copyField(&out.After, original.Before, field.Field)
			if !same(before, out.After, field.Field) {
				out.Fields = append(out.Fields, FieldAudit{Field: field.Field, Changed: true, Reason: in.Reason, Sources: field.Sources})
			}
		}
	}
	if len(out.Fields) > 0 {
		out.Outcome, out.Applied = "changed", true
		failed, e := j.TryChange(ctx, func() error {
			if err := writeState(ctx, tx, q, current, out.After, changedFields(out.Fields)); err != nil {
				return err
			}
			for _, f := range changedFields(out.Fields) {
				if _, err := tx.ExecContext(ctx, `DELETE FROM series_metadata_provenance WHERE series_id=? AND field_name=? AND review_id IS NULL AND evidence_kind=?`, current.ID, f, EvidenceIdentification); err != nil {
					return err
				}
			}
			return nil
		})
		if e != nil {
			return Operation{}, e
		}
		if failed {
			out.Applied, out.Outcome, out.Reason, out.After = false, "failed", "metadata write failed; nothing changed", out.Before
			for i := range out.Fields {
				out.Fields[i].Changed = false
			}
		}
	}
	if err = save(ctx, j, out, out.ID); err != nil {
		return Operation{}, err
	}
	return out, nil
}
