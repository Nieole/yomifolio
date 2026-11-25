package identification

import (
	"context"
	"database/sql"
	"errors"
)

// historyDerivation names the one-time derivation from metadata proposals.
const historyDerivation = "metadata_proposals"

// sourceKeySQL maps a proposal provider name to the identification source key; only the
// metadata sources take part, so LLM proposals never become conclusions.
const sourceKeySQL = `lower(replace(trim(r.provider),' ',''))`
const knownSourcesSQL = `('bangumi','anilist','mangadex','myanimelist','comicvine')`
const entryIDSQL = `CASE WHEN r.source_id>0 THEN CAST(r.source_id AS TEXT) ELSE trim(r.source_url) END`
const entryURLSQL = `CASE WHEN trim(r.source_url)<>'' THEN trim(r.source_url) WHEN ` + sourceKeySQL + `='bangumi' AND r.source_id>0 THEN 'https://bgm.tv/subject/'||r.source_id ELSE '' END`

// DeriveHistory turns historical proposals into the initial identification state, in one
// transaction: applied proposals become human-confirmed conclusions of their source (the latest
// per source wins), rejected proposals' entries become excluded candidates, pending proposals stay
// untouched. A marker row makes later calls no-ops, so a conclusion withdrawn afterwards is not
// resurrected; an interrupted run commits nothing and simply runs again.
func (s *Service) DeriveHistory(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var done int
	err = tx.QueryRowContext(ctx, `SELECT 1 FROM identification_history_derivations WHERE name=?`, historyDerivation).Scan(&done)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	now := s.now().UTC()
	if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO series_identifications(series_id,source,entry_id,entry_url,source_title,original_name,aliases,confirmer,reason,confirmed_at)
SELECT r.series_id, `+sourceKeySQL+`, `+entryIDSQL+`, `+entryURLSQL+`,
 CASE WHEN json_valid(r.raw_payload) THEN COALESCE(json_extract(r.raw_payload,'$.Title'),'') ELSE '' END,
 CASE WHEN json_valid(r.raw_payload) THEN COALESCE(json_extract(r.raw_payload,'$.OriginalTitle'),'') ELSE '' END,
 '[]', ?, 'applied metadata proposal #'||r.id, COALESCE(r.applied_at,r.updated_at)
FROM metadata_reviews r
WHERE lower(r.status)='applied' AND `+sourceKeySQL+` IN `+knownSourcesSQL+` AND `+entryIDSQL+`<>''
ORDER BY COALESCE(r.applied_at,r.updated_at) DESC, r.id DESC`, ConfirmedByHuman); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO series_excluded_candidates(series_id,source,entry_id,entry_url,origin,created_at)
SELECT r.series_id, `+sourceKeySQL+`, `+entryIDSQL+`, `+entryURLSQL+`, 'rejected_proposal', COALESCE(r.rejected_at,r.updated_at)
FROM metadata_reviews r
WHERE lower(r.status)='rejected' AND `+sourceKeySQL+` IN `+knownSourcesSQL+` AND `+entryIDSQL+`<>''
ORDER BY r.id`); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO identification_history_derivations(name,derived_at) VALUES(?,?)`, historyDerivation, now); err != nil {
		return err
	}
	return tx.Commit()
}
