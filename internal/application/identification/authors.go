package identification

import (
	"context"
	"errors"

	"yomifolio/internal/metadata"
)

// IdentifiedAuthors returns, for each identified source of a series, the credits its
// identified entry carries in the stored evidence packet. Packets hold names only, so the
// roles are empty. Conclusions whose entry is not in the packet contribute nothing.
func (s *Service) IdentifiedAuthors(ctx context.Context, seriesID int64) ([]metadata.FieldEvidence, error) {
	conclusions, err := s.Get(ctx, seriesID)
	if errors.Is(err, ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	packet, err := storedEvidence(ctx, s.db, seriesID)
	if errors.Is(err, ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out := []metadata.FieldEvidence{}
	for _, c := range conclusions.Identifications {
		candidate, ok := packetCandidate(packet, VerdictIdentification{Source: c.Source, EntryID: c.EntryID})
		if !ok || len(candidate.Authors) == 0 {
			continue
		}
		facts := metadata.SourceFacts{Title: candidate.Title, SourceURL: c.EntryURL}
		for _, name := range candidate.Authors {
			facts.Authors = append(facts.Authors, metadata.SeriesAuthor{Name: name})
		}
		out = append(out, metadata.FieldEvidence{CandidateID: c.EntryID, Source: c.Source, Metadata: facts})
	}
	return out, nil
}
