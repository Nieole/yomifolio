package enrichment

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/database"
	"yomifolio/internal/organize"
)

// RelationInput adds one franchise relation from SourceSeriesID to TargetSeriesID.
type RelationInput struct {
	RequestKey     string `json:"request_key"`
	SourceSeriesID int64  `json:"source_series_id"`
	TargetSeriesID int64  `json:"target_series_id"`
	RelationType   string `json:"relation_type"`
	Reason         string `json:"reason"`
}

// RelationChange is the relation an operation added; undo removes exactly this row.
type RelationChange struct {
	ID             int64  `json:"id"`
	SourceSeriesID int64  `json:"source_series_id"`
	TargetSeriesID int64  `json:"target_series_id"`
	RelationType   string `json:"relation_type"`
}

// WithRelations wires the franchise rebuild that follows relation writes (ADR 0012).
func (s *Service) WithRelations(rebuild func()) *Service { s.rebuild = rebuild; return s }

type relationCommandV1 struct {
	Command string        `json:"command"`
	Input   RelationInput `json:"input"`
}

// AddRelation adds a relation between two currently authorized series and records a
// receipt. It never replaces or removes an existing relation between the pair.
func (s *Service) AddRelation(ctx context.Context, actor delegated.Subject, in RelationInput) (Operation, error) {
	in.RelationType = strings.TrimSpace(in.RelationType)
	if !validKey(in.RequestKey) || in.SourceSeriesID <= 0 || in.TargetSeriesID <= 0 || in.SourceSeriesID == in.TargetSeriesID ||
		!organize.IsRelationType(in.RelationType) || strings.TrimSpace(in.Reason) == "" || len(in.Reason) > 500 {
		return Operation{}, delegated.ErrInvalid
	}
	digest := commandHash(relationCommandV1{Command: "relation", Input: in})
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Operation{}, err
	}
	defer tx.Rollback()
	q := database.New(tx)
	j := database.MetadataJournal{Tx: tx}
	current, before, err := readState(ctx, q, in.SourceSeriesID)
	if err != nil {
		return Operation{}, delegated.ErrDenied
	}
	if err = authorize(ctx, tx, actor, current.LibraryID, true); err != nil {
		return Operation{}, err
	}
	if err = authorizeSeries(ctx, tx, q, actor, in.TargetSeriesID); err != nil {
		return Operation{}, err
	}
	if out, found, e := retry(ctx, j, actor, in.RequestKey, digest); e != nil || found {
		return out, e
	}
	out := operation(actor, in.RequestKey, current.ID, current.LibraryID, "relation")
	out.Before, out.After = before, before
	out.Reason = in.Reason
	if _, e := q.FindExistingSeriesRelation(ctx, database.FindExistingSeriesRelationParams{LeftID: in.SourceSeriesID, RightID: in.TargetSeriesID}); e == nil {
		out.Reason = "a relation between these series already exists; it is left unchanged. Requested because: " + in.Reason
	} else if !errors.Is(e, sql.ErrNoRows) {
		return Operation{}, e
	} else {
		if err = q.CreateSeriesRelation(ctx, database.CreateSeriesRelationParams{SourceSeriesID: in.SourceSeriesID, TargetSeriesID: in.TargetSeriesID, RelationType: in.RelationType}); err != nil {
			return Operation{}, err
		}
		id, e := q.FindExistingSeriesRelation(ctx, database.FindExistingSeriesRelationParams{LeftID: in.SourceSeriesID, RightID: in.TargetSeriesID})
		if e != nil {
			return Operation{}, e
		}
		if err = q.MarkFranchiseRebuildPending(ctx); err != nil {
			return Operation{}, err
		}
		out.Relation = &RelationChange{ID: id, SourceSeriesID: in.SourceSeriesID, TargetSeriesID: in.TargetSeriesID, RelationType: in.RelationType}
		out.Outcome = "changed"
		out.Applied = true
	}
	if err = save(ctx, j, out, digest); err != nil {
		return Operation{}, err
	}
	if err = tx.Commit(); err != nil {
		return Operation{}, err
	}
	s.relationsChanged(out.Applied)
	return out, nil
}

// authorizeSeries applies the write check to another series; a missing series is
// indistinguishable from one outside the grant.
func authorizeSeries(ctx context.Context, tx *sql.Tx, q *database.Queries, actor delegated.Subject, id int64) error {
	series, err := q.GetSeries(ctx, id)
	if err != nil {
		return delegated.ErrDenied
	}
	return authorize(ctx, tx, actor, series.LibraryID, true)
}

// undoRelation removes the added relation only while it is still exactly as added.
func undoRelation(ctx context.Context, tx *sql.Tx, q *database.Queries, actor delegated.Subject, original Operation, out *Operation) error {
	rel := original.Relation
	out.Relation = rel
	var source, target int64
	var kind string
	err := tx.QueryRowContext(ctx, `SELECT source_series_id, target_series_id, relation_type FROM series_relations WHERE id = ?`, rel.ID).Scan(&source, &target, &kind)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && (source != rel.SourceSeriesID || target != rel.TargetSeriesID || kind != rel.RelationType)) {
		out.Outcome = "conflict"
		out.Reason = "relation was changed or removed after the operation"
		return nil
	}
	if err != nil {
		return err
	}
	// The row still joins both series, so the target exists and must be authorized too.
	if err = authorizeSeries(ctx, tx, q, actor, rel.TargetSeriesID); err != nil {
		return err
	}
	if _, err = q.DeleteSeriesRelation(ctx, rel.ID); err != nil {
		return err
	}
	if err = q.MarkFranchiseRebuildPending(ctx); err != nil {
		return err
	}
	out.Outcome = "changed"
	out.Applied = true
	return nil
}

func (s *Service) relationsChanged(applied bool) {
	if !applied {
		return
	}
	if s.rebuild != nil {
		s.rebuild()
	}
	if s.publish != nil {
		s.publish()
	}
}
