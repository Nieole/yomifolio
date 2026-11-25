package enrichment

import (
	"context"
	"slices"
	"strings"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/seriesmeta"
)

// AuthorCorrection is the explicit series-local exception to member preservation.
// From must be in the expected author group; To must occur in confirmed source evidence.
// Multiple aliases may point at one identity. No global identity is renamed or removed.
type AuthorCorrection struct {
	From   seriesmeta.Author `json:"from"`
	To     seriesmeta.Author `json:"to"`
	Reason string            `json:"reason"`
}

func correctAuthors(before []seriesmeta.Author, sources []metadata.FieldEvidence, corrections []AuthorCorrection) ([]seriesmeta.Author, error) {
	supplied := []seriesmeta.Author{}
	for _, source := range sources {
		for _, a := range source.Metadata.Authors {
			if strings.TrimSpace(a.Name) == "" || strings.TrimSpace(a.Role) == "" || len(a.Name) > 500 || len(a.Role) > 100 {
				return nil, delegated.ErrInvalid
			}
			supplied = append(supplied, seriesmeta.Author{Name: a.Name, Role: a.Role})
		}
	}
	if len(supplied) > 100 {
		return nil, delegated.ErrInvalid
	}
	removed := map[seriesmeta.Author]bool{}
	for _, c := range corrections {
		if removed[c.From] || c.From == c.To || !slices.Contains(before, c.From) || !slices.Contains(supplied, c.To) || strings.TrimSpace(c.Reason) == "" || len(c.Reason) > 1000 {
			return nil, delegated.ErrInvalid
		}
		removed[c.From] = true
	}
	for _, c := range corrections {
		if removed[c.To] {
			return nil, delegated.ErrInvalid
		}
	}
	out := []seriesmeta.Author{}
	for _, a := range before {
		if !removed[a] {
			out = append(out, a)
		}
	}
	for _, a := range supplied {
		if !removed[a] {
			out = append(out, a)
		}
	}
	return seriesmeta.AuthorSet(out), nil
}

// IdentifiedAuthors reads, per identified source of a series, the credits its identified
// entry carries. Entries without credits are omitted; none identified yields none.
type IdentifiedAuthors func(ctx context.Context, seriesID int64) ([]metadata.FieldEvidence, error)

// WithIdentifiedAuthors enables CorrectAuthors.
func (s *Service) WithIdentifiedAuthors(read IdentifiedAuthors) *Service {
	s.identified = read
	return s
}

// AuthorsInput is one series-local author correction, fenced by the whole expected group.
type AuthorsInput struct {
	RequestKey      string              `json:"request_key"`
	SeriesID        int64               `json:"series_id"`
	ExpectedAuthors []seriesmeta.Author `json:"expected_authors"`
	Corrections     []AuthorCorrection  `json:"corrections"`
}

// CorrectAuthors replaces members of one series' author group under the series-local
// correction rule: From must be in the expected group and To (name and role) must be credited
// by an identified source entry of that series. Shared author records are never edited.
// A stale group or a lock is a persisted conflict; identical retries replay.
func (s *Service) CorrectAuthors(ctx context.Context, actor delegated.Subject, in AuthorsInput) (Operation, error) {
	if !validKey(in.RequestKey) || in.SeriesID <= 0 || len(in.Corrections) < 1 || len(in.Corrections) > 50 || len(in.ExpectedAuthors) > 200 || s.identified == nil {
		return Operation{}, delegated.ErrInvalid
	}
	expected := seriesmeta.AuthorSet(in.ExpectedAuthors)
	for _, c := range in.Corrections {
		if !validCredit(c.To) || !slices.Contains(expected, c.From) {
			return Operation{}, delegated.ErrInvalid
		}
	}
	digest := authorsDigest(in)
	if out, found, err := s.existing(ctx, actor, in.SeriesID, in.RequestKey, digest); err != nil || found {
		return out, err
	}
	identified, err := s.identified(ctx, in.SeriesID)
	if err != nil {
		return Operation{}, err
	}
	credited := []metadata.FieldEvidence{}
	for _, source := range identified {
		if slices.ContainsFunc(in.Corrections, func(c AuthorCorrection) bool { return credits(source, c.To) }) {
			credited = append(credited, source)
		}
	}
	// Every replacement must be credited; the role is the caller's choice. A stale group is
	// a conflict before it is a support question.
	after, unsupported := creditedCorrection(expected, credited, in.Corrections)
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
	out.Before = before
	out.After = before
	reasons := make([]string, 0, len(in.Corrections))
	for _, c := range in.Corrections {
		reasons = append(reasons, c.Reason)
	}
	audit := FieldAudit{Field: "authors", Reason: strings.Join(reasons, "; "), Sources: credited}
	if seriesmeta.EnrichmentLocked(current, "authors") || !same(before, State{Authors: expected}, "authors") {
		out.Outcome = "conflict"
		out.Reason = "current field or lock differs"
	} else if unsupported != nil {
		return Operation{}, unsupported
	} else {
		out.After.Authors = after
		audit.Changed = !same(before, out.After, "authors")
		if audit.Changed {
			out.Outcome = "changed"
			out.Applied = true
		}
	}
	out.Fields = append(out.Fields, audit)
	if out.Applied {
		failed, e := j.TryChange(ctx, func() error {
			return writeState(ctx, tx, q, current, out.After, changedFields(out.Fields))
		})
		if e != nil {
			return Operation{}, e
		}
		if failed {
			out.Applied = false
			out.Outcome = "failed"
			out.Reason = "metadata write failed; nothing changed"
			out.After = out.Before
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

func validCredit(a seriesmeta.Author) bool {
	return strings.TrimSpace(a.Name) != "" && strings.TrimSpace(a.Role) != "" && len(a.Name) <= 500 && len(a.Role) <= 100
}

// creditedCorrection applies corrections under the original rule: the credited sources
// supply the identities, and correctAuthors requires every To among them.
func creditedCorrection(expected []seriesmeta.Author, credited []metadata.FieldEvidence, corrections []AuthorCorrection) ([]seriesmeta.Author, error) {
	supplied := []metadata.FieldEvidence{}
	for _, source := range credited {
		facts := source.Metadata
		facts.Authors = nil
		for _, a := range source.Metadata.Authors {
			if slices.ContainsFunc(corrections, func(c AuthorCorrection) bool { return c.To == seriesmeta.Author{Name: a.Name, Role: a.Role} }) {
				facts.Authors = append(facts.Authors, a)
			}
		}
		supplied = append(supplied, metadata.FieldEvidence{Metadata: facts})
	}
	return correctAuthors(expected, supplied, corrections)
}

// credits reports whether a source entry credits exactly this identity.
func credits(source metadata.FieldEvidence, to seriesmeta.Author) bool {
	return slices.ContainsFunc(source.Metadata.Authors, func(a metadata.SeriesAuthor) bool { return a.Name == to.Name && a.Role == to.Role })
}
