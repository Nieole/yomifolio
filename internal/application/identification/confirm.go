package identification

import (
	"context"
	"database/sql"
	"encoding/json"
)

// confirmIdentification records confirmed conclusions inside the caller's transaction. It is the
// one landing point of a confirmed identification, for agents and humans alike, so enrichment
// after identification joins here within the same series operation. A source that already holds
// a conclusion keeps it; the caller has rejected a different entry for that source.
func (s *Service) confirmIdentification(ctx context.Context, tx *sql.Tx, seriesID int64, conclusions []Conclusion) error {
	for _, c := range conclusions {
		aliases := c.Aliases
		if aliases == nil {
			aliases = []string{}
		}
		raw, err := json.Marshal(aliases)
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO series_identifications(series_id,source,entry_id,entry_url,source_title,original_name,aliases,confirmer,confirmer_user_id,credential_id,reason,confirmed_at)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(series_id,source) DO NOTHING`,
			seriesID, c.Source, c.EntryID, c.EntryURL, c.SourceTitle, c.OriginalName, string(raw), c.Confirmer, c.ConfirmerUserID, c.CredentialID, c.Reason, c.ConfirmedAt); err != nil {
			return err
		}
	}
	return nil
}
