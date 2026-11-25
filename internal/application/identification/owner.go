package identification

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/config"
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
	return key, slices.Contains(config.IdentificationSources, key)
}

// ConfirmByOwner records the entry the owner picked for one source as a human identification
// and supplements the series. A different entry already identified on that source, by anyone,
// is replaced: it becomes an excluded candidate, the fields it brought and nobody changed since
// are withdrawn (the same swap an agent replacement makes), and the picked entry supplements.
// Picking the entry an agent identified makes that conclusion the owner's, without supplementing
// again. Either way the series' identification reports, challenges and recheck close.
func (s *Service) ConfirmByOwner(ctx context.Context, userID int64, seriesID int64, provider string, picked *metadata.SeriesMetadata) (SeriesIdentification, error) {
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
	published, err := s.confirmByOwnerTx(ctx, tx, userID, seriesID, provider, picked)
	if err != nil {
		return SeriesIdentification{}, err
	}
	if err = tx.Commit(); err != nil {
		return SeriesIdentification{}, err
	}
	if published {
		s.enrichment.Published()
	}
	return s.Get(ctx, seriesID)
}

// confirmByOwnerTx is ConfirmByOwner inside the caller's transaction on an existing series; it
// reports whether the caller publishes after commit.
func (s *Service) confirmByOwnerTx(ctx context.Context, tx *sql.Tx, userID int64, seriesID int64, provider string, picked *metadata.SeriesMetadata) (bool, error) {
	source, ok := SourceKey(provider)
	if !ok {
		return false, ErrUnknownSource
	}
	if picked == nil {
		return false, delegated.ErrInvalid
	}
	entry := entryID(*picked)
	if entry == "" {
		return false, delegated.ErrInvalid
	}
	if s.enrichment == nil {
		return false, errors.New("owner identification needs supplementation")
	}
	actor := delegated.Subject{UserID: userID}
	now := s.now().UTC()
	aliases := []string{}
	if picked.OriginalTitle != "" {
		aliases = append(aliases, picked.OriginalTitle)
	}
	full := *picked
	next := Conclusion{Source: source, EntryID: entry, EntryURL: picked.SourceURL, SourceTitle: picked.Title, OriginalName: picked.OriginalTitle,
		Aliases: aliases, Confirmer: ConfirmedByHuman, ConfirmerUserID: userID, Reason: ownerPickReason, ConfirmedAt: now, Metadata: &full}
	var oldEntry, oldURL string
	err := tx.QueryRowContext(ctx, `SELECT entry_id, entry_url FROM series_identifications WHERE series_id=? AND source=?`, seriesID, source).Scan(&oldEntry, &oldURL)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	// The owner's decision resolves the series' identification reports, challenges and recheck,
	// also when it picks the entry already identified.
	if err = s.closeIdentificationReports(ctx, tx, seriesID, resolutionIdentified); err != nil {
		return false, err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE series_identification_decisions SET recheck_at=NULL, recheck_reason='' WHERE series_id=?`, seriesID); err != nil {
		return false, err
	}
	if oldEntry == entry {
		_, err = tx.ExecContext(ctx, `UPDATE series_identifications SET confirmer=?, confirmer_user_id=?, credential_id='', reason=?, confirmed_at=? WHERE series_id=? AND source=? AND confirmer<>?`,
			ConfirmedByHuman, userID, ownerPickReason, now, seriesID, source, ConfirmedByHuman)
		return false, err
	}
	// A human pick lifts an earlier veto of the same entry.
	if _, err = tx.ExecContext(ctx, `DELETE FROM series_excluded_candidates WHERE series_id=? AND source=? AND entry_id=?`, seriesID, source, entry); err != nil {
		return false, err
	}
	var withdrawal, supplement enrichment.Operation
	if oldEntry == "" {
		supplement, err = s.confirmIdentification(ctx, tx, actor, seriesID, []Conclusion{next})
	} else {
		if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO series_excluded_candidates(series_id,source,entry_id,entry_url,origin,created_at) VALUES(?,?,?,?,?,?)`,
			seriesID, source, oldEntry, oldURL, OriginOwnerReplaced, now); err != nil {
			return false, err
		}
		withdrawal, supplement, err = s.swapIdentification(ctx, tx, actor, seriesID, oldEntry, next)
	}
	return withdrawal.Applied || supplement.Applied, err
}
