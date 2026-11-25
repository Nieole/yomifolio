package enrichment

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/database"
	"yomifolio/internal/seriesmeta"
)

// EvidenceRetraction is the evidence kind of a receipt that withdrew what an identification
// brought; its id names the withdrawn conclusion.
const EvidenceRetraction = "identification_retraction"

// RetractInput withdraws what one identified source brought to a series.
type RetractInput struct {
	SeriesID int64
	Source   string
	// Conclusion names the withdrawn conclusion on the receipt.
	Conclusion int64
	Reason     string
}

// Retract restores, inside the caller's transaction, every field whose current value an
// identification of in.Source wrote and nobody changed since, to its value before that
// identification. The expected-value check is Undo's: the field's provenance still names
// that identification with the current value, and the field is not locked unless it is the
// scan placeholder title. Other fields stay. The caller publishes after commit when applied.
func (s *Service) Retract(ctx context.Context, tx *sql.Tx, actor delegated.Subject, in RetractInput) (Operation, error) {
	if in.SeriesID <= 0 || in.Conclusion <= 0 || strings.TrimSpace(in.Source) == "" || strings.TrimSpace(in.Reason) == "" {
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
	rows, err := tx.QueryContext(ctx, `SELECT field_name, value, evidence_id FROM series_metadata_provenance
WHERE series_id=? AND review_id IS NULL AND evidence_kind=? AND source=?`, in.SeriesID, EvidenceIdentification, in.Source)
	if err != nil {
		return Operation{}, err
	}
	type origin struct {
		field, value string
		evidence     int64
	}
	var origins []origin
	for rows.Next() {
		var o origin
		if err = rows.Scan(&o.field, &o.value, &o.evidence); err != nil {
			rows.Close()
			return Operation{}, err
		}
		origins = append(origins, o)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return Operation{}, err
	}
	out := operation(actor, "", current.ID, current.LibraryID, "enrich")
	out.RequestKey = "retraction-" + out.ID
	source := EvidenceSource{Kind: EvidenceRetraction, ID: in.Conclusion}
	out.Evidence = &source
	out.Before, out.After = before, before
	forget := map[int64][]string{}
	for _, o := range origins {
		if text, e := storedText(before, o.field); e != nil || text != o.value {
			continue
		}
		receipt, found, e := identifiedReceipt(ctx, j, in.SeriesID, o.evidence, o.field)
		if e != nil {
			return Operation{}, e
		}
		if !found {
			continue
		}
		placeholder := o.field == "title" && receipt.Before.Title != nil && *receipt.Before.Title == current.Name
		if seriesmeta.EnrichmentLocked(current, o.field) && !placeholder {
			continue
		}
		copyField(&out.After, receipt.Before, o.field)
		out.Fields = append(out.Fields, FieldAudit{Field: o.field, Changed: true, Reason: in.Reason})
		forget[o.evidence] = append(forget[o.evidence], o.field)
	}
	if len(out.Fields) > 0 {
		out.Outcome, out.Applied = "changed", true
		failed, e := j.TryChange(ctx, func() error {
			if err := writeState(ctx, tx, q, current, out.After, changedFields(out.Fields)); err != nil {
				return err
			}
			for id, fields := range forget {
				if err := seriesmeta.ForgetEnrichmentProvenance(ctx, tx, current.ID, seriesmeta.EvidenceRef{Kind: EvidenceIdentification, ID: id}, fields); err != nil {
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

// storedText renders a field the way recordProvenance stores it.
func storedText(s State, field string) (string, error) {
	v := value(s, field)
	if p, ok := v.(*string); ok && p != nil {
		return *p, nil
	}
	b, err := json.Marshal(v)
	return string(b), err
}

// identifiedReceipt finds the newest identification receipt of the series that changed field
// under the given conclusion id.
func identifiedReceipt(ctx context.Context, j database.MetadataJournal, series, evidence int64, field string) (Operation, bool, error) {
	var before int64
	for {
		page, err := j.List(ctx, series, before, 100)
		if err != nil {
			return Operation{}, false, err
		}
		for _, r := range page {
			op, e := decode(r)
			if e != nil {
				return Operation{}, false, e
			}
			if op.Kind != "enrich" || op.Outcome != "changed" || op.Evidence == nil || op.Evidence.Kind != EvidenceIdentification || op.Evidence.ID != evidence {
				continue
			}
			for _, f := range op.Fields {
				if f.Field == field && f.Changed {
					return op, true, nil
				}
			}
		}
		if len(page) < 100 {
			return Operation{}, false, nil
		}
		before = page[len(page)-1].Sequence
	}
}
