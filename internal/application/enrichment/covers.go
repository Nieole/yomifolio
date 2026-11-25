package enrichment

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"strings"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/config"
	"yomifolio/internal/covermaterial"
	"yomifolio/internal/database"
	"yomifolio/internal/images"
	"yomifolio/internal/seriesmeta"
)

// CoverSelection explicitly selects an archive page after comparison, never a URL/path.
type CoverSelection struct {
	BookID          int64  `json:"book_id"`
	Page            int64  `json:"page"`
	QualityCompared bool   `json:"quality_compared"`
	Reason          string `json:"reason"`
}

// CoverAccess reuses delegated content admission, archive budgets and current authority.
type CoverAccess struct {
	Images *delegated.Service
	Config func() config.Config
}

func (s *Service) WithCovers(access CoverAccess) *Service { s.covers = &access; return s }

type preparedCover struct{ old, new string }

var coverSlots = make(chan struct{}, 2)

func eligibleCover(c *seriesmeta.CoverState) bool { return c != nil && c.Automatic && !c.Locked }

func readCover(ctx context.Context, q *database.Queries, series int64) (*seriesmeta.CoverState, error) {
	book, err := q.GetEnrichmentCoverBook(ctx, series)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &seriesmeta.CoverState{BookID: book.ID, Path: book.CoverPath.String, Locked: book.CoverLocked, Automatic: seriesmeta.ArchiveCover(book)}, nil
}

func (s *Service) prepareCover(ctx context.Context, actor delegated.Subject, in Input) (*preparedCover, error) {
	c := in.Cover
	if s.covers == nil || s.covers.Images == nil || c.BookID <= 0 || c.Page < 1 || !c.QualityCompared || strings.TrimSpace(c.Reason) == "" || len(c.Reason) > 1000 || !eligibleCover(in.Expected.Cover) {
		return nil, delegated.ErrInvalid
	}
	_, conflict, err := s.coverAdmission(ctx, actor, in)
	if err != nil || conflict {
		return nil, err
	}
	select {
	case coverSlots <- struct{}{}:
		defer func() { <-coverSlots }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	// Authorize target and source through the existing content use case, then fence again
	// in the write transaction. No path, arbitrary archive or remote URL is accepted.
	thumb, err := s.covers.Images.PageThumbnails(ctx, actor, delegated.PageThumbnailsInput{SeriesID: in.SeriesID, BookID: c.BookID, Pages: []int64{c.Page}})
	if err != nil {
		return nil, err
	}
	state, conflict, err := s.coverAdmission(ctx, actor, in)
	if err != nil || conflict {
		return nil, err
	}
	dir := config.ThumbnailDir(s.covers.Config())
	old, err := covermaterial.Read(ctx, dir, state.Cover.Path)
	if err != nil {
		return nil, err
	}
	if _, err = images.EvidenceThumbnail(ctx, old); err != nil {
		return nil, err
	}
	oldKey, err := covermaterial.Prepare(ctx, dir, old, filepath.Ext(state.Cover.Path))
	if err != nil {
		return nil, err
	}
	newKey, err := covermaterial.Prepare(ctx, dir, thumb.Images[0].Data, ".jpg")
	if err != nil {
		return nil, err
	}
	return &preparedCover{oldKey, newKey}, nil
}

// coverAdmission rejects invalid or unauthorized sources before classifying business
// conflicts. The final write transaction remains authoritative and persists the result.
func (s *Service) coverAdmission(ctx context.Context, actor delegated.Subject, in Input) (State, bool, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return State{}, false, err
	}
	defer tx.Rollback()
	q := database.New(tx)
	current, state, err := readState(ctx, q, in.SeriesID)
	if err != nil {
		return State{}, false, delegated.ErrDenied
	}
	if err = authorize(ctx, tx, actor, current.LibraryID, true); err != nil {
		return State{}, false, err
	}
	if err = authorize(ctx, tx, actor, current.LibraryID, false); err != nil {
		return State{}, false, err
	}
	source, err := q.GetBook(ctx, in.Cover.BookID)
	if err != nil || source.SeriesID != current.ID || source.LibraryID != current.LibraryID {
		return State{}, false, delegated.ErrDenied
	}
	if in.Cover.Page > source.PageCount {
		return State{}, false, delegated.ErrInvalid
	}
	conflict := !eligibleCover(state.Cover)
	for _, f := range in.Fields {
		conflict = conflict || seriesmeta.EnrichmentLocked(current, f) || !same(state, in.Expected.state(), f)
	}
	if err = tx.Rollback(); err != nil {
		return State{}, false, err
	}
	return state, conflict, nil
}

func writeState(ctx context.Context, tx *sql.Tx, q *database.Queries, current database.Series, state State, fields []string) error {
	for _, field := range fields {
		if field == "cover" {
			if err := seriesmeta.WriteEnrichmentCover(ctx, tx, current, state.Cover); err != nil {
				return err
			}
		}
	}
	return seriesmeta.WriteEnrichmentState(ctx, q, current, state, fields)
}

// CoverInput improves one series' archive-generated cover from one of its own archive pages.
type CoverInput struct {
	RequestKey    string                 `json:"request_key"`
	SeriesID      int64                  `json:"series_id"`
	ExpectedCover *seriesmeta.CoverState `json:"expected_cover"`
	Cover         CoverSelection         `json:"cover"`
}

// ImproveCover is the cover-only enrichment: the same admission, lock and manual-cover
// protection, receipt and undo as a cover selected through Apply, with no proposal.
func (s *Service) ImproveCover(ctx context.Context, actor delegated.Subject, in CoverInput) (Operation, error) {
	cover := in.Cover
	return s.Apply(ctx, actor, Input{RequestKey: in.RequestKey, SeriesID: in.SeriesID, ProposalIDs: []int64{}, Fields: []string{"cover"}, Expected: ExpectedState{Cover: in.ExpectedCover}, Cover: &cover})
}
