package identification

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/metadata"
	"yomifolio/internal/seriesmeta"
)

// SupersededStatus closes a pending metadata proposal that an identification made moot; it is
// neither rejected nor applied.
const SupersededStatus = "superseded"

// confirmIdentification records confirmed conclusions inside the caller's transaction. It is the
// one landing point of a confirmed identification, for agents and humans alike. A source that already holds
// a conclusion keeps it; the caller has rejected a different entry for that source. When a
// conclusion is new, the series' pending proposals close as superseded and the series is
// supplemented in the same transaction; applied reports whether the caller must publish after commit.
func (s *Service) confirmIdentification(ctx context.Context, tx *sql.Tx, actor delegated.Subject, seriesID int64, conclusions []Conclusion) (applied bool, err error) {
	var first int64
	for _, c := range conclusions {
		aliases := c.Aliases
		if aliases == nil {
			aliases = []string{}
		}
		raw, err := json.Marshal(aliases)
		if err != nil {
			return false, err
		}
		res, err := tx.ExecContext(ctx, `INSERT INTO series_identifications(series_id,source,entry_id,entry_url,source_title,original_name,aliases,confirmer,confirmer_user_id,credential_id,reason,confirmed_at)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(series_id,source) DO NOTHING`,
			seriesID, c.Source, c.EntryID, c.EntryURL, c.SourceTitle, c.OriginalName, string(raw), c.Confirmer, c.ConfirmerUserID, c.CredentialID, c.Reason, c.ConfirmedAt)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return false, err
		}
		if n == 0 {
			continue
		}
		if first == 0 {
			if first, err = res.LastInsertId(); err != nil {
				return false, err
			}
		}
		if c.Metadata != nil {
			full, e := json.Marshal(c.Metadata)
			if e != nil {
				return false, e
			}
			if _, err = tx.ExecContext(ctx, `INSERT INTO series_identification_sources(series_id,source,entry_id,metadata) VALUES(?,?,?,?)
ON CONFLICT(series_id,source) DO UPDATE SET entry_id=excluded.entry_id, metadata=excluded.metadata`, seriesID, c.Source, c.EntryID, string(full)); err != nil {
				return false, err
			}
		}
	}
	if first == 0 {
		return false, nil
	}
	// The status guard sits in this write transaction: a proposal decided meanwhile stays as decided.
	if _, err = tx.ExecContext(ctx, `UPDATE metadata_reviews SET status=?, updated_at=CURRENT_TIMESTAMP WHERE series_id=? AND lower(trim(status))='pending'`, SupersededStatus, seriesID); err != nil {
		return false, err
	}
	if s.enrichment == nil {
		return false, nil
	}
	sources, err := s.identifiedSources(ctx, tx, seriesID)
	if err != nil {
		return false, err
	}
	var tags seriesmeta.TagPolicy
	if s.tags != nil {
		tags = s.tags()
	}
	op, err := s.enrichment.Identified(ctx, tx, actor, enrichment.IdentifiedInput{SeriesID: seriesID, Source: enrichment.EvidenceSource{Kind: enrichment.EvidenceIdentification, ID: first}, Reason: conclusions[0].Reason, Sources: sources, Tags: tags})
	if err != nil {
		return false, fmt.Errorf("supplement identified series: %w", err)
	}
	return op.Applied, nil
}

// identifiedSources reads every identified source of a series as field evidence, highest priority
// first. A conclusion without stored metadata, such as one derived from history, offers its
// title and link only.
func (s *Service) identifiedSources(ctx context.Context, tx *sql.Tx, seriesID int64) ([]metadata.FieldEvidence, error) {
	rows, err := tx.QueryContext(ctx, `SELECT i.source, i.entry_id, i.entry_url, i.source_title, i.original_name, COALESCE(m.metadata,'')
FROM series_identifications i LEFT JOIN series_identification_sources m ON m.series_id=i.series_id AND m.source=i.source AND m.entry_id=i.entry_id
WHERE i.series_id=?`, seriesID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []metadata.FieldEvidence
	for rows.Next() {
		var e metadata.FieldEvidence
		var url, title, original, full string
		if err = rows.Scan(&e.Source, &e.CandidateID, &url, &title, &original, &full); err != nil {
			return nil, err
		}
		if full == "" || json.Unmarshal([]byte(full), &e.Metadata) != nil {
			e.Metadata = metadata.SourceFacts{Title: title, OriginalTitle: original}
		}
		if e.Metadata.SourceURL == "" {
			e.Metadata.SourceURL = url
		}
		out = append(out, e)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	var priority []string
	if s.priority != nil {
		priority = s.priority()
	}
	rank := func(source string) int {
		if i := slices.Index(priority, source); i >= 0 {
			return i
		}
		return len(priority)
	}
	slices.SortStableFunc(out, func(a, b metadata.FieldEvidence) int {
		if d := rank(a.Source) - rank(b.Source); d != 0 {
			return d
		}
		return strings.Compare(a.Source, b.Source)
	})
	return out, nil
}
