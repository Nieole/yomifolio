package identification

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"yomifolio/internal/metadata"
)

// IdentifiedAuthors returns, for each identified source of a series, the credits (name and
// role) its identified entry carries in the source metadata kept beside the evidence packet.
// Conclusions without kept metadata or credits contribute nothing.
func (s *Service) IdentifiedAuthors(ctx context.Context, seriesID int64) ([]metadata.FieldEvidence, error) {
	conclusions, err := s.Get(ctx, seriesID)
	if errors.Is(err, ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out := []metadata.FieldEvidence{}
	for _, c := range conclusions.Identifications {
		var raw string
		err = s.db.QueryRowContext(ctx, `SELECT metadata FROM series_evidence_sources WHERE series_id=? AND source=? AND entry_id=?`, seriesID, c.Source, c.EntryID).Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, err
		}
		var m metadata.SeriesMetadata
		if err = json.Unmarshal([]byte(raw), &m); err != nil {
			return nil, err
		}
		if len(m.Authors) == 0 {
			continue
		}
		out = append(out, metadata.FieldEvidence{CandidateID: c.EntryID, Source: c.Source, Metadata: metadata.SourceFacts{Title: m.Title, SourceURL: c.EntryURL, Authors: m.Authors}})
	}
	return out, nil
}
