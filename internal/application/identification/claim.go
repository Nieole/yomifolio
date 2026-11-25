package identification

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"yomifolio/internal/application/delegated"
)

const (
	// LeaseDuration is how long claimed series stay away from other claims.
	LeaseDuration = 30 * time.Minute
	// MaxClaim is the most series one claim hands out.
	MaxClaim = 20
	// maxClaimBytes bounds the packets of one claim; the first packet is always handed out.
	maxClaimBytes = 30 << 10
)

// Reasons a claim hands out nothing.
const (
	EmptyAllProcessed = "all_processed"
	EmptyPrefetch     = "prefetch_pending"
	EmptyAllClaimed   = "all_claimed"
)

// maxLibraryArguments bounds the library filter of one claim.
const maxLibraryArguments = 256

// ClaimInput narrows a claim to some of the credential's libraries and a smaller batch.
type ClaimInput struct {
	LibraryIDs []int64 `json:"library_ids,omitempty" jsonschema:"optional subset of the credential's libraries; default all"`
	Limit      int     `json:"limit,omitempty" jsonschema:"series per batch, 1-20; default 20"`
}

// ClaimResult hands out evidence packets under one lease. With no series, EmptyReason says why.
type ClaimResult struct {
	LeaseExpiresAt *time.Time       `json:"lease_expires_at,omitempty"`
	EmptyReason    string           `json:"empty_reason,omitempty"`
	Series         []EvidencePacket `json:"series"`
}

// claimableSQL selects unprocessed series with a packet and no live lease; the library list is
// spliced in as placeholders.
const claimableSQL = `SELECT s.id FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id
JOIN series_evidence_packets p ON p.series_id=s.id LEFT JOIN series_identification_leases l ON l.series_id=s.id
WHERE s.library_id IN (%s) AND (` + statusSQL + `)='unprocessed' AND (l.series_id IS NULL OR l.expires_at<=?) ORDER BY s.id LIMIT ?`

// Claim leases up to Limit unprocessed series whose evidence packet is ready, in libraries the
// credential may write metadata to. Owner-reviewed and other processed series are never handed out.
func (s *Service) Claim(ctx context.Context, subject delegated.Subject, in ClaimInput) (ClaimResult, error) {
	out := ClaimResult{Series: []EvidencePacket{}}
	limit := in.Limit
	if limit == 0 {
		limit = MaxClaim
	}
	if limit < 0 || limit > MaxClaim || len(in.LibraryIDs) > maxLibraryArguments {
		return out, delegated.ErrInvalid
	}
	libraries := slices.Clone(in.LibraryIDs)
	if len(libraries) == 0 {
		authority, err := s.delegated.Credential(ctx, subject)
		if err != nil {
			return out, err
		}
		libraries = slices.Clone(authority.LibraryIDs)
	}
	slices.Sort(libraries)
	libraries = slices.Compact(libraries)
	if len(libraries) == 0 {
		return out, delegated.ErrDenied
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer func() { _ = tx.Rollback() }()
	args := make([]any, 0, len(libraries)+2)
	for _, id := range libraries {
		if id <= 0 {
			return out, delegated.ErrInvalid
		}
		if err = delegated.AuthorizeTx(ctx, tx, subject, id, delegated.MetadataWrite); err != nil {
			return out, err
		}
		args = append(args, id)
	}
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(libraries)), ",")
	now := s.now().UTC()
	rows, err := tx.QueryContext(ctx, strings.Replace(claimableSQL, "%s", placeholders, 1), append(args, now.UnixNano(), limit)...)
	if err != nil {
		return out, err
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return out, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return out, err
	}
	expires := now.Add(LeaseDuration)
	size := 0
	for _, id := range ids {
		packet, e := storedEvidence(ctx, tx, id)
		if e != nil {
			return out, e
		}
		raw, e := json.Marshal(packet)
		if e != nil {
			return out, e
		}
		if size += len(raw); size > maxClaimBytes && len(out.Series) > 0 {
			break
		}
		if _, e = tx.ExecContext(ctx, `INSERT INTO series_identification_leases(series_id,credential_id,user_id,expires_at) VALUES(?,?,?,?)
ON CONFLICT(series_id) DO UPDATE SET credential_id=excluded.credential_id, user_id=excluded.user_id, expires_at=excluded.expires_at`, id, subject.CredentialID, subject.UserID, expires.UnixNano()); e != nil {
			return out, e
		}
		out.Series = append(out.Series, packet)
	}
	if len(out.Series) == 0 {
		out.EmptyReason, err = emptyReason(ctx, tx, placeholders, args)
		if err != nil {
			return out, err
		}
	} else {
		out.LeaseExpiresAt = &expires
	}
	return out, tx.Commit()
}

// emptyReason tells an agent with nothing to claim whether others hold the remaining work,
// prefetch has not reached it yet, or everything is processed. It runs only after a claim found
// nothing, so every unprocessed series with a packet is under a live lease.
func emptyReason(ctx context.Context, q queryer, placeholders string, libraries []any) (string, error) {
	var leased, pending int
	err := q.QueryRowContext(ctx, `SELECT count(p.series_id), count(*)-count(p.series_id) FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id
LEFT JOIN series_evidence_packets p ON p.series_id=s.id WHERE s.library_id IN (`+placeholders+`) AND (`+statusSQL+`)='unprocessed'`, libraries...).Scan(&leased, &pending)
	switch {
	case err != nil:
		return "", err
	case leased > 0:
		return EmptyAllClaimed, nil
	case pending > 0:
		return EmptyPrefetch, nil
	}
	return EmptyAllProcessed, nil
}
