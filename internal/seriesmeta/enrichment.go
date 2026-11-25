package seriesmeta

import (
	"context"
	"database/sql"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"yomifolio/internal/database"

	"yomifolio/internal/metadata"
)

// ContentTags accepts a conservative vocabulary of content genres, not ownership,
// reading markers, publication years, source names or unknown free-form labels.
func ContentTags(input []string) []string {
	vocabulary := strings.Split("action|adventure|comedy|drama|fantasy|horror|mystery|romance|sci-fi|science fiction|slice of life|sports|supernatural|thriller|historical|psychological|mecha|music|school|动作|冒险|喜剧|搞笑|剧情|奇幻|恐怖|悬疑|恋爱|爱情|科幻|日常|运动|超自然|惊悚|历史|心理|机甲|音乐|校园|战斗|武侠|魔法|推理", "|")
	out := []string{}
	for _, tag := range input {
		tag = strings.TrimSpace(tag)
		if slices.Contains(vocabulary, strings.ToLower(tag)) && !slices.Contains(out, tag) {
			out = append(out, tag)
		}
	}
	return out
}

// EnrichmentRating deduplicates public sources, validates original scales and
// returns the equal-weight ten-point mean and its reproducible formula.
func EnrichmentRating(input []metadata.FieldEvidence) (*float64, []metadata.FieldEvidence, string) {
	sources := []metadata.FieldEvidence{}
	terms := []string{}
	seen := map[string]bool{}
	sum := 0.0
	for _, e := range input {
		if !slices.Contains([]string{"anilist", "bangumi", "myanimelist"}, e.Source) || seen[e.Source] {
			continue
		}
		r := e.Metadata.SiteRating
		if r == nil || math.IsNaN(r.Value) || math.IsInf(r.Value, 0) || math.IsNaN(r.Scale) || math.IsInf(r.Scale, 0) || r.Scale <= 0 || r.Value < 0 || r.Value > r.Scale {
			continue
		}
		seen[e.Source] = true
		sources = append(sources, e)
		sum += r.Value / r.Scale * 10
		terms = append(terms, fmt.Sprintf("%g/%g*10", r.Value, r.Scale))
	}
	if len(sources) == 0 {
		return nil, sources, ""
	}
	result := sum / float64(len(sources))
	return &result, sources, fmt.Sprintf("(%s)/%d = %g", strings.Join(terms, " + "), len(sources), result)
}

// State holds the metadata involved in safe enrichment and reversal.
type State struct {
	Authors   []Author    `json:"authors"`
	Cover     *CoverState `json:"cover,omitempty"`
	Title     *string     `json:"title"`
	Summary   *string     `json:"summary"`
	Publisher *string     `json:"publisher"`
	Status    *string     `json:"status"`
	Rating    *float64    `json:"rating"`
	Tags      []string    `json:"tags"`
	Links     []Link      `json:"links"`
}

// EnrichmentLocked checks current source-specific field protections.
func EnrichmentLocked(current database.Series, field string) bool {
	locks := strings.Split(current.LockedFields.String, ",")
	for _, l := range locks {
		l = strings.TrimSpace(l)
		if l == field || (field == "source_links" && l == "links") {
			return true
		}
	}
	return false
}

// EnrichmentQueries is the transaction-bound persistence for prepared enrichment states.
type EnrichmentQueries interface {
	ClearSeriesAuthors(context.Context, int64) error
	EnsureAuthor(context.Context, string, string) (int64, error)
	LinkSeriesAuthor(context.Context, database.LinkSeriesAuthorParams) error
	UpdateSeriesMetadata(context.Context, database.UpdateSeriesMetadataParams) (database.Series, error)
	ClearSeriesTags(context.Context, int64) error
	UpsertTag(context.Context, string) (database.Tag, error)
	LinkSeriesTag(context.Context, database.LinkSeriesTagParams) error
	ClearSeriesLinks(context.Context, int64) error
	LinkSeriesLink(context.Context, database.LinkSeriesLinkParams) (database.SeriesLink, error)
	RefreshSeriesStats(context.Context, int64) error
}

func enrichmentNullString(v *string) sql.NullString {
	if v == nil {
		return sql.NullString{}
	}
	return sql.NullString{String: *v, Valid: true}
}

// WriteEnrichmentState writes a prepared state in the caller's transaction.
// Callers must check current locks and relevant expected values before this call,
// and roll back all its writes on any error (transaction or encompassing savepoint).
// It also refreshes derived statistics.
func WriteEnrichmentState(ctx context.Context, q EnrichmentQueries, current database.Series, state State, fields []string) error {
	rating := sql.NullFloat64{}
	if state.Rating != nil {
		rating = sql.NullFloat64{Float64: *state.Rating, Valid: true}
	}
	title := ""
	if state.Title != nil {
		title = *state.Title
	}
	_, err := q.UpdateSeriesMetadata(ctx, database.UpdateSeriesMetadataParams{ID: current.ID, Title: enrichmentNullString(state.Title), Summary: enrichmentNullString(state.Summary), Publisher: enrichmentNullString(state.Publisher), Status: enrichmentNullString(state.Status), Rating: rating, Language: current.Language, LockedFields: current.LockedFields, NameInitial: database.SeriesInitial(title, current.Name)})
	if err != nil {
		return err
	}
	for _, f := range fields {
		switch f {
		case "authors":
			if err = q.ClearSeriesAuthors(ctx, current.ID); err != nil {
				return err
			}
			for _, author := range state.Authors {
				id, e := q.EnsureAuthor(ctx, author.Name, author.Role)
				if e != nil {
					return e
				}
				if e = q.LinkSeriesAuthor(ctx, database.LinkSeriesAuthorParams{SeriesID: current.ID, AuthorID: id}); e != nil {
					return e
				}
			}
		case "tags":
			if err = q.ClearSeriesTags(ctx, current.ID); err != nil {
				return err
			}
			for _, tag := range state.Tags {
				t, e := q.UpsertTag(ctx, tag)
				if e != nil {
					return e
				}
				if e = q.LinkSeriesTag(ctx, database.LinkSeriesTagParams{SeriesID: current.ID, TagID: t.ID}); e != nil {
					return e
				}
			}
		case "source_links":
			if err = q.ClearSeriesLinks(ctx, current.ID); err != nil {
				return err
			}
			for _, link := range state.Links {
				if _, err = q.LinkSeriesLink(ctx, database.LinkSeriesLinkParams{SeriesID: current.ID, Name: link.Name, Url: link.Url}); err != nil {
					return err
				}
			}
		}
	}
	return q.RefreshSeriesStats(ctx, current.ID)
}

// EvidenceRef names what justified a supplemented field: a proposal, or any
// other durable evidence source identified by kind and id.
type EvidenceRef struct {
	Kind string `json:"kind"`
	ID   int64  `json:"id"`
}

// EvidenceProposal is the kind stored through review_id rather than evidence columns.
const EvidenceProposal = "proposal"

// RecordEnrichmentProvenance links an actual supplemented field to its evidence.
// The receipt retains full evidence; this remains only the latest field origin.
func RecordEnrichmentProvenance(ctx context.Context, q *database.Queries, series int64, ref EvidenceRef, field, stored string, source metadata.FieldEvidence) error {
	params := database.UpsertSeriesMetadataProvenanceParams{SeriesID: series, FieldName: field, Value: stored, Source: source.Source, SourceUrl: source.Metadata.SourceURL}
	if ref.Kind == EvidenceProposal {
		params.ReviewID = sql.NullInt64{Int64: ref.ID, Valid: true}
	} else {
		params.EvidenceKind, params.EvidenceID = ref.Kind, ref.ID
	}
	_, err := q.UpsertSeriesMetadataProvenance(ctx, params)
	return err
}

// ForgetEnrichmentProvenance clears only the undone operation's latest origins.
// Prior origins are unknown, not reconstructed from a proposal or stale diff.
func ForgetEnrichmentProvenance(ctx context.Context, tx *sql.Tx, series int64, ref EvidenceRef, fields []string) error {
	where := `review_id=?`
	args := []any{ref.ID}
	if ref.Kind != EvidenceProposal {
		where = `review_id IS NULL AND evidence_kind=? AND evidence_id=?`
		args = []any{ref.Kind, ref.ID}
	}
	for _, field := range fields {
		if _, err := tx.ExecContext(ctx, `DELETE FROM series_metadata_provenance WHERE series_id=? AND field_name=? AND `+where, append([]any{series, field}, args...)...); err != nil {
			return err
		}
	}
	return nil
}

// TagPolicy filters the source tags an identification appends.
type TagPolicy struct {
	// MinVotes drops a tag whose source reported fewer votes. A tag from a source that reports no
	// votes at all, such as AniList or metadata stored before votes were kept, skips this filter.
	MinVotes int
	// Blocklist drops a tag equal to an entry, ignoring case; an entry wrapped in slashes is a
	// regular expression, and an invalid one matches nothing.
	Blocklist []string
	// MaxAdded caps how many tags one supplementation appends.
	MaxAdded int
}

// IdentifiedTags returns the tags to append to a series holding existing: the union of every
// source's tags in source order, without those already held (ignoring case), passed through the
// vote threshold, the blocklist and the cap in that order, with the sources that offered them.
// A tag several sources offer carries the most votes any of them reported.
func IdentifiedTags(existing []string, sources []metadata.FieldEvidence, p TagPolicy) ([]string, []metadata.FieldEvidence) {
	var exact []string
	var patterns []*regexp.Regexp
	for _, b := range p.Blocklist {
		b = strings.TrimSpace(b)
		if len(b) > 2 && strings.HasPrefix(b, "/") && strings.HasSuffix(b, "/") {
			if re, err := regexp.Compile("(?i)" + b[1:len(b)-1]); err == nil {
				patterns = append(patterns, re)
			}
		} else if b != "" {
			exact = append(exact, strings.ToLower(b))
		}
	}
	blocked := func(tag string) bool {
		if slices.Contains(exact, strings.ToLower(tag)) {
			return true
		}
		return slices.ContainsFunc(patterns, func(re *regexp.Regexp) bool { return re.MatchString(tag) })
	}
	held := map[string]bool{}
	for _, t := range existing {
		held[strings.ToLower(strings.TrimSpace(t))] = true
	}
	// Union first: each tag once, in first-seen source order, with the most votes any source
	// reported for it; voted is false only when no source reporting it gives votes.
	type candidate struct {
		name   string
		votes  int
		voted  bool
		source []int
	}
	var union []*candidate
	byKey := map[string]*candidate{}
	for i, e := range sources {
		votes := map[string]int{}
		for _, v := range e.Metadata.TagVotes {
			votes[strings.TrimSpace(v.Name)] = v.Count
		}
		for _, tag := range e.Metadata.Tags {
			tag = strings.TrimSpace(tag)
			key := strings.ToLower(tag)
			if tag == "" || held[key] {
				continue
			}
			c := byKey[key]
			if c == nil {
				c = &candidate{name: tag}
				byKey[key] = c
				union = append(union, c)
			}
			if !slices.Contains(c.source, i) {
				c.source = append(c.source, i)
			}
			if len(votes) > 0 {
				c.votes, c.voted = max(c.votes, votes[tag]), true
			}
		}
	}
	var added []string
	contributed := map[int]bool{}
	for _, c := range union {
		if (c.voted && c.votes < p.MinVotes) || blocked(c.name) || len(added) >= p.MaxAdded {
			continue
		}
		added = append(added, c.name)
		for _, i := range c.source {
			contributed[i] = true
		}
	}
	var used []metadata.FieldEvidence
	for i, e := range sources {
		if contributed[i] {
			used = append(used, e)
		}
	}
	return added, used
}
