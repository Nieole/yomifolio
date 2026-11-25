package enrichment

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"slices"
	"sort"
	"strings"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/seriesmeta"
)

// EvidenceIdentification is the evidence kind of supplementation that follows a confirmed
// identification; its id names the confirmed conclusion.
const EvidenceIdentification = "identification"

// IdentifiedInput supplements a series right after an identification was confirmed. Sources are
// every identified source of the series, highest priority first.
type IdentifiedInput struct {
	SeriesID int64
	Source   EvidenceSource
	Reason   string
	Sources  []metadata.FieldEvidence
	Tags     seriesmeta.TagPolicy
}

// Identified supplements one series by the fixed identification policy inside the caller's
// transaction and saves an ordinary receipt: empty, unlocked text fields take the first source
// with a value; a title equal to the directory name is a scan placeholder and is replaced even
// though locked, keeping the lock; a missing rating, or one the formula produced and nobody
// changed since, becomes the equal-weight mean; links are the union; empty authors come from the
// first source with authors and the others only add missing roles; tags are only appended, by
// seriesmeta.IdentifiedTags under in.Tags. Covers stay.
// The caller publishes after commit when the operation applied.
func (s *Service) Identified(ctx context.Context, tx *sql.Tx, actor delegated.Subject, in IdentifiedInput) (Operation, error) {
	if in.SeriesID <= 0 || in.Source.Kind != EvidenceIdentification || in.Source.ID <= 0 || strings.TrimSpace(in.Reason) == "" {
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
	out := operation(actor, "", current.ID, current.LibraryID, "enrich")
	out.RequestKey = "identification-" + out.ID
	source := in.Source
	out.Evidence = &source
	out.Before = before
	out.After = before
	formula, err := formulaRating(ctx, tx, current.ID, before.Rating)
	if err != nil {
		return Operation{}, err
	}
	for _, f := range []string{"title", "summary", "publisher", "status", "rating", "tags", "source_links", "authors"} {
		placeholder := f == "title" && before.Title != nil && *before.Title == current.Name
		if seriesmeta.EnrichmentLocked(current, f) && !placeholder {
			continue
		}
		audit := FieldAudit{Field: f, Reason: in.Reason}
		switch f {
		case "rating":
			r, valid, text := seriesmeta.EnrichmentRating(in.Sources)
			if r != nil && (before.Rating == nil || formula) {
				out.After.Rating, audit.Sources, audit.Formula = r, valid, text
			}
		case "tags":
			var added []string
			added, audit.Sources = seriesmeta.IdentifiedTags(before.Tags, in.Sources, in.Tags)
			out.After.Tags = append(slices.Clone(before.Tags), added...)
			sort.Strings(out.After.Tags)
		case "source_links":
			audit.Sources = unionLinks(&out.After, in.Sources)
		case "authors":
			if len(before.Authors) == 0 {
				audit.Sources = identifiedAuthors(&out.After, in.Sources)
			}
		default:
			target := scalar(&out.After, f)
			if placeholder || *target == nil || strings.TrimSpace(**target) == "" {
				for _, e := range in.Sources {
					if v := strings.TrimSpace(sourceText(e.Metadata, f)); v != "" {
						*target, audit.Sources = &v, []metadata.FieldEvidence{e}
						break
					}
				}
			}
		}
		if audit.Changed = !same(before, out.After, f); audit.Changed {
			out.Fields = append(out.Fields, audit)
		}
	}
	if len(out.Fields) > 0 {
		out.Outcome, out.Applied = "changed", true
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

// Published announces a committed change the caller made through Identified.
func (s *Service) Published() {
	if s.publish != nil {
		s.publish()
	}
}

// formulaRating reports whether the current rating is still the one an identification formula wrote.
func formulaRating(ctx context.Context, tx *sql.Tx, series int64, rating *float64) (bool, error) {
	if rating == nil {
		return false, nil
	}
	var stored, kind string
	err := tx.QueryRowContext(ctx, `SELECT value, evidence_kind FROM series_metadata_provenance WHERE series_id=? AND field_name='rating' AND review_id IS NULL`, series).Scan(&stored, &kind)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	want, err := json.Marshal(rating)
	return kind == EvidenceIdentification && stored == string(want), err
}

func sourceText(m metadata.SourceFacts, field string) string {
	switch field {
	case "title":
		return m.Title
	case "summary":
		return m.Summary
	case "publisher":
		return m.Publisher
	case "status":
		return m.Status
	}
	return ""
}

// unionLinks appends each source's web link that the series does not hold yet.
func unionLinks(after *State, sources []metadata.FieldEvidence) []metadata.FieldEvidence {
	var used []metadata.FieldEvidence
	for _, e := range sources {
		u, err := url.Parse(e.Metadata.SourceURL)
		if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
			continue
		}
		exists := false
		for _, l := range after.Links {
			if l.Name == e.Source || l.Url == u.String() {
				exists = true
			}
		}
		if !exists {
			after.Links = append(after.Links, seriesmeta.Link{Name: e.Source, Url: u.String()})
			used = append(used, e)
		}
	}
	return used
}

// identifiedAuthors takes the first source with authors whole; later sources add only roles it lacks.
func identifiedAuthors(after *State, sources []metadata.FieldEvidence) []metadata.FieldEvidence {
	var used []metadata.FieldEvidence
	var authors []seriesmeta.Author
	roles := map[string]bool{}
	for _, e := range sources {
		var added, seen []string
		for _, a := range e.Metadata.Authors {
			name, role := strings.TrimSpace(a.Name), strings.TrimSpace(a.Role)
			if name == "" || (len(authors) > 0 && roles[role]) {
				continue
			}
			authors = append(authors, seriesmeta.Author{Name: name, Role: role})
			added, seen = append(added, name), append(seen, role)
		}
		for _, role := range seen {
			roles[role] = true
		}
		if len(added) > 0 {
			used = append(used, e)
		}
	}
	if len(authors) > 0 {
		after.Authors = seriesmeta.AuthorSet(authors)
	}
	return used
}
