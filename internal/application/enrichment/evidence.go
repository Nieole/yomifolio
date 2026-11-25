package enrichment

import (
	"context"
	"encoding/json"
	"slices"
	"strings"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/seriesmeta"
)

// EvidenceSource names a durable, non-proposal evidence source by kind and id.
type EvidenceSource = seriesmeta.EvidenceRef

// EvidenceInput applies already-confirmed field evidence from a non-proposal source.
// It shares expected-value checks, writes, receipts and undo with Apply; covers and
// author corrections stay proposal-command features.
type EvidenceInput struct {
	RequestKey string
	SeriesID   int64
	Fields     []string
	Expected   ExpectedState
	Source     EvidenceSource
	Reason     string
	Evidence   map[string][]metadata.FieldEvidence
}

// provenanceRef is the evidence whose field provenance this operation wrote, if any.
// Ordinary proposal supplementation writes none; adjudication and non-proposal
// evidence do.
func (o Operation) provenanceRef() (seriesmeta.EvidenceRef, bool) {
	if o.Evidence != nil {
		return *o.Evidence, true
	}
	if o.Adjudication != nil {
		return seriesmeta.EvidenceRef{Kind: seriesmeta.EvidenceProposal, ID: o.Adjudication.ProposalID}, true
	}
	return seriesmeta.EvidenceRef{}, false
}

// recordProvenance links every actually changed field to ref.
func recordProvenance(ctx context.Context, q *database.Queries, series int64, ref seriesmeta.EvidenceRef, out *Operation) error {
	for _, f := range out.Fields {
		if !f.Changed {
			continue
		}
		stored, err := json.Marshal(value(out.After, f.Field))
		if err != nil {
			return err
		}
		text := string(stored)
		if v, ok := value(out.After, f.Field).(*string); ok && v != nil {
			text = *v
		}
		if err = seriesmeta.RecordEnrichmentProvenance(ctx, q, series, ref, f.Field, text, f.Sources[0]); err != nil {
			return err
		}
	}
	return nil
}

// ApplyEvidence is Apply for evidence that is not a proposal. Identical retries
// replay the original receipt like Apply.
func (s *Service) ApplyEvidence(ctx context.Context, actor delegated.Subject, in EvidenceInput) (Operation, error) {
	if !validKey(in.RequestKey) || in.SeriesID <= 0 || len(in.Fields) < 1 || len(in.Fields) > 9 ||
		strings.TrimSpace(in.Source.Kind) == "" || in.Source.Kind == seriesmeta.EvidenceProposal || in.Source.ID <= 0 || strings.TrimSpace(in.Reason) == "" {
		return Operation{}, delegated.ErrInvalid
	}
	seen := map[string]bool{}
	for _, f := range in.Fields {
		if seen[f] || f == "cover" || !slices.Contains([]string{"title", "summary", "publisher", "status", "rating", "tags", "source_links", "authors"}, f) {
			return Operation{}, delegated.ErrInvalid
		}
		seen[f] = true
	}
	digest := evidenceDigest(in)
	if out, found, err := s.existing(ctx, actor, in.SeriesID, in.RequestKey, digest); err != nil || found {
		return out, err
	}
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
	out := operation(actor, in.RequestKey, current.ID, current.LibraryID, "enrich")
	source := in.Source
	out.Evidence = &source
	out.Before = before
	out.After = before
	plan := fieldPlan{fields: in.Fields, expected: in.Expected, evidence: fieldEvidence{byField: in.Evidence, reason: in.Reason}}
	if err = deriveFields(&out, current, before, plan, nil); err != nil {
		return Operation{}, err
	}
	if out.Applied {
		failed, e := j.TryChange(ctx, func() error {
			if err := writeState(ctx, tx, q, current, out.After, changedFields(out.Fields)); err != nil {
				return err
			}
			return recordProvenance(ctx, q, current.ID, source, &out)
		})
		if e != nil {
			return Operation{}, e
		}
		if failed {
			out.Applied = false
			out.Outcome = "failed"
			out.Reason = "metadata write failed; nothing changed"
			out.After = out.Before
			for i := range out.Fields {
				out.Fields[i].Changed = false
			}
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
