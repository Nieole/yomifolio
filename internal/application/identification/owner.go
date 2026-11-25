package identification

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/metadata"
)

// OriginOwnerReplaced is the origin of an excluded candidate the owner replaced with another entry.
const OriginOwnerReplaced = "owner_replaced"

// ownerPickReason is the conclusion reason of an entry the owner picked in the manual search.
const ownerPickReason = "picked by the owner in the manual search"

// ErrUnknownSource reports a provider that is not an identification source.
var ErrUnknownSource = errors.New("not an identification source")

// SourceKey maps a provider name to its identification source, the way history derivation does.
func SourceKey(provider string) (string, bool) {
	key := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(provider), " ", ""))
	return key, slices.Contains([]string{"bangumi", "anilist", "mangadex", "myanimelist", "comicvine"}, key)
}

// ConfirmByOwner records the entry the owner picked for one source as a human identification
// and supplements the series. A different entry already identified on that source, by anyone,
// is replaced: it becomes an excluded candidate, the fields it brought and nobody changed since
// are withdrawn, and the picked entry supplements. Picking the identified entry again changes nothing.
func (s *Service) ConfirmByOwner(ctx context.Context, userID int64, seriesID int64, provider string, picked *metadata.SeriesMetadata) (SeriesIdentification, error) {
	source, ok := SourceKey(provider)
	if !ok {
		return SeriesIdentification{}, ErrUnknownSource
	}
	if picked == nil {
		return SeriesIdentification{}, delegated.ErrInvalid
	}
	entry := entryID(*picked)
	if entry == "" {
		return SeriesIdentification{}, delegated.ErrInvalid
	}
	actor := delegated.Subject{UserID: userID}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return SeriesIdentification{}, err
	}
	defer func() { _ = tx.Rollback() }()
	var exists int
	if err = tx.QueryRowContext(ctx, `SELECT 1 FROM series WHERE id=?`, seriesID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return SeriesIdentification{}, ErrNotFound
	} else if err != nil {
		return SeriesIdentification{}, err
	}
	now := s.now().UTC()
	changed := false
	var oldRow int64
	var oldEntry, oldURL string
	err = tx.QueryRowContext(ctx, `SELECT rowid, entry_id, entry_url FROM series_identifications WHERE series_id=? AND source=?`, seriesID, source).Scan(&oldRow, &oldEntry, &oldURL)
	switch {
	case errors.Is(err, sql.ErrNoRows):
	case err != nil:
		return SeriesIdentification{}, err
	case oldEntry == entry:
		_ = tx.Rollback()
		return s.Get(ctx, seriesID)
	default:
		if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO series_excluded_candidates(series_id,source,entry_id,entry_url,origin,created_at) VALUES(?,?,?,?,?,?)`,
			seriesID, source, oldEntry, oldURL, OriginOwnerReplaced, now); err != nil {
			return SeriesIdentification{}, err
		}
		if s.enrichment != nil {
			op, e := s.enrichment.Retract(ctx, tx, actor, enrichment.RetractInput{SeriesID: seriesID, Source: source, Conclusion: oldRow, Reason: "owner replaced the identification"})
			if e != nil {
				return SeriesIdentification{}, e
			}
			changed = op.Applied
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM series_identifications WHERE series_id=? AND source=?`, seriesID, source); err != nil {
			return SeriesIdentification{}, err
		}
	}
	// A human pick lifts an earlier veto of the same entry.
	if _, err = tx.ExecContext(ctx, `DELETE FROM series_excluded_candidates WHERE series_id=? AND source=? AND entry_id=?`, seriesID, source, entry); err != nil {
		return SeriesIdentification{}, err
	}
	aliases := []string{}
	if picked.OriginalTitle != "" {
		aliases = append(aliases, picked.OriginalTitle)
	}
	full := *picked
	supplemented, err := s.confirmIdentification(ctx, tx, actor, seriesID, []Conclusion{{Source: source, EntryID: entry, EntryURL: picked.SourceURL, SourceTitle: picked.Title, OriginalName: picked.OriginalTitle,
		Aliases: aliases, Confirmer: ConfirmedByHuman, ConfirmerUserID: userID, Reason: ownerPickReason, ConfirmedAt: now, Metadata: &full}})
	if err != nil {
		return SeriesIdentification{}, err
	}
	if err = tx.Commit(); err != nil {
		return SeriesIdentification{}, err
	}
	if (changed || supplemented) && s.enrichment != nil {
		s.enrichment.Published()
	}
	return s.Get(ctx, seriesID)
}
