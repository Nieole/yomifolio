package identification

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
)

// Correction outcomes; a rejected correction changed nothing and says why.
const (
	CorrectionAccepted = "accepted"
	CorrectionRejected = "rejected"
)

// replaceKeyPrefix keeps replacement request keys apart from verdict submissions in the shared
// per-credential replay table.
const replaceKeyPrefix = "replace\x00"

// ReplaceInput replaces the agent identification of one source with another packet candidate.
type ReplaceInput struct {
	RequestKey string `json:"request_key" jsonschema:"unique key; the same key replays the original result"`
	SeriesID   int64  `json:"series_id"`
	Source     string `json:"source" jsonschema:"source of the identification to replace, e.g. bangumi"`
	EntryID    string `json:"entry_id" jsonschema:"new candidate entry_id from that source in the evidence packet"`
	Reason     string `json:"reason" jsonschema:"one checkable sentence, at most 300 characters"`
}

// ReplaceResult reports a replacement: the withdrawal of the old identification's unchanged
// fields and the supplementation from the new one, each its own receipt.
type ReplaceResult struct {
	SeriesID   int64                 `json:"series_id"`
	Outcome    string                `json:"outcome"`
	Reason     string                `json:"reason,omitempty"`
	Withdrawal *enrichment.Operation `json:"withdrawal,omitempty"`
	Supplement *enrichment.Operation `json:"supplement,omitempty"`
}

// CorrectionResult reports a field correction and its undoable receipt.
type CorrectionResult struct {
	SeriesID  int64                 `json:"series_id"`
	Outcome   string                `json:"outcome"`
	Reason    string                `json:"reason,omitempty"`
	Operation *enrichment.Operation `json:"operation,omitempty"`
}

const (
	refuseHumanIdentification = "a human confirmed this identification; agents cannot replace it. Report it with library_report_series_issue, category challenged_human_identification"
	refuseNotCorrectable      = "this value is not the one its source wrote (changed by hand, imported from ComicInfo, locked, or already corrected); leave it and report it with library_report_series_issue instead"
)

// Replace swaps an agent-confirmed identification of one source for another evidence-packet
// candidate: it withdraws the fields the old identification filled that nobody changed since,
// then confirms the new entry, which supplements as usual. Human-confirmed identifications and
// series before a human, up for recheck or owner-reviewed are refused. The same request key replays the stored result.
func (s *Service) Replace(ctx context.Context, subject delegated.Subject, in ReplaceInput) (ReplaceResult, error) {
	reason := strings.TrimSpace(in.Reason)
	if in.RequestKey == "" || len(in.RequestKey) > maxRequestKeyBytes || in.SeriesID <= 0 || in.Source == "" || in.EntryID == "" || reason == "" || utf8.RuneCountInString(reason) > maxReasonRunes {
		return ReplaceResult{}, delegated.ErrInvalid
	}
	raw, err := json.Marshal(in)
	if err != nil {
		return ReplaceResult{}, err
	}
	sum := sha256.Sum256(raw)
	hash := hex.EncodeToString(sum[:])
	key := replaceKeyPrefix + in.RequestKey
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return ReplaceResult{}, err
	}
	defer func() { _ = tx.Rollback() }()
	var library int64
	var status Status
	err = tx.QueryRowContext(ctx, `SELECT s.library_id, `+statusSQL+` FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id WHERE s.id=?`, in.SeriesID).Scan(&library, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return ReplaceResult{}, delegated.ErrDenied
	}
	if err != nil {
		return ReplaceResult{}, err
	}
	if err = delegated.AuthorizeTx(ctx, tx, subject, library, delegated.MetadataWrite); err != nil {
		return ReplaceResult{}, err
	}
	var storedHash, stored string
	err = tx.QueryRowContext(ctx, `SELECT request_hash, result FROM identification_submissions WHERE credential_id=? AND request_key=?`, subject.CredentialID, key).Scan(&storedHash, &stored)
	switch {
	case err == nil && storedHash != hash:
		return ReplaceResult{}, delegated.ErrInvalid
	case err == nil:
		var out ReplaceResult
		return out, json.Unmarshal([]byte(stored), &out)
	case !errors.Is(err, sql.ErrNoRows):
		return ReplaceResult{}, err
	}
	out := ReplaceResult{SeriesID: in.SeriesID, Outcome: CorrectionAccepted}
	if e := s.replace(ctx, tx, subject, in, reason, status, &out); e != nil {
		var reject rejection
		if !errors.As(e, &reject) {
			return ReplaceResult{}, e
		}
		// A refusal changes nothing; drop any partial write before recording it.
		if err = tx.Rollback(); err != nil {
			return ReplaceResult{}, err
		}
		if tx, err = s.db.BeginTx(ctx, nil); err != nil {
			return ReplaceResult{}, err
		}
		out = ReplaceResult{SeriesID: in.SeriesID, Outcome: CorrectionRejected, Reason: string(reject)}
	}
	if raw, err = json.Marshal(out); err != nil {
		return ReplaceResult{}, err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO identification_submissions(credential_id,request_key,request_hash,result,created_at) VALUES(?,?,?,?,?)`,
		subject.CredentialID, key, hash, string(raw), s.now().UTC()); err != nil {
		return ReplaceResult{}, err
	}
	if err = tx.Commit(); err != nil {
		return ReplaceResult{}, err
	}
	if out.Supplement != nil && (out.Supplement.Applied || out.Withdrawal.Applied) {
		s.enrichment.Published()
	}
	return out, nil
}

// replace performs the replacement inside tx, or returns a rejection.
func (s *Service) replace(ctx context.Context, tx *sql.Tx, subject delegated.Subject, in ReplaceInput, reason string, status Status, out *ReplaceResult) error {
	if e := refuseHumanStatus(status); e != nil {
		return e
	}
	if s.enrichment == nil {
		return errors.New("identification replacement needs supplementation")
	}
	var oldEntry, confirmer string
	err := tx.QueryRowContext(ctx, `SELECT entry_id, confirmer FROM series_identifications WHERE series_id=? AND source=?`, in.SeriesID, in.Source).Scan(&oldEntry, &confirmer)
	if errors.Is(err, sql.ErrNoRows) {
		return rejection(fmt.Sprintf("series is not identified on %s; submit a verdict instead", in.Source))
	}
	if err != nil {
		return err
	}
	if confirmer != ConfirmedByAgent {
		return rejection(refuseHumanIdentification)
	}
	if oldEntry == in.EntryID {
		return rejection(fmt.Sprintf("series is already identified on %s as %s", in.Source, oldEntry))
	}
	packet, err := storedEvidence(ctx, tx, in.SeriesID)
	if errors.Is(err, ErrNotFound) {
		return rejection("this series has no evidence packet; research it first")
	}
	if err != nil {
		return err
	}
	excluded, err := excludedCandidates(ctx, tx, in.SeriesID)
	if err != nil {
		return err
	}
	pick := VerdictIdentification{Source: in.Source, EntryID: in.EntryID}
	if excluded[in.Source+"\x00"+in.EntryID] {
		return rejection(fmt.Sprintf("candidate %s/%s was excluded by a human; pick another or report", in.Source, in.EntryID))
	}
	c, ok := packetCandidate(packet, pick)
	if !ok {
		return rejection(fmt.Sprintf("candidate %s/%s is not in this series' evidence packet; research it first", in.Source, in.EntryID))
	}
	full, err := candidateMetadata(ctx, tx, in.SeriesID, pick)
	if err != nil {
		return err
	}
	withdrawal, supplement, err := s.swapIdentification(ctx, tx, subject, in.SeriesID, oldEntry, Conclusion{Source: in.Source, EntryID: c.EntryID, EntryURL: c.EntryURL, SourceTitle: c.Title, OriginalName: c.OriginalTitle, Aliases: []string{},
		Confirmer: ConfirmedByAgent, ConfirmerUserID: subject.UserID, CredentialID: subject.CredentialID, Reason: reason, ConfirmedAt: s.now().UTC(), Metadata: full})
	if err != nil {
		return err
	}
	out.Withdrawal, out.Supplement = &withdrawal, &supplement
	return nil
}

// CorrectField corrects one source-backed field of a series. A value without a matching source
// record is refused with a hint to report it instead.
func (s *Service) CorrectField(ctx context.Context, subject delegated.Subject, in enrichment.CorrectionInput) (CorrectionResult, error) {
	if s.enrichment == nil {
		return CorrectionResult{}, errors.New("field correction needs supplementation")
	}
	op, err := s.enrichment.Correct(ctx, subject, in)
	if errors.Is(err, enrichment.ErrNotCorrectable) {
		return CorrectionResult{SeriesID: in.SeriesID, Outcome: CorrectionRejected, Reason: refuseNotCorrectable}, nil
	}
	if err != nil {
		return CorrectionResult{}, err
	}
	return CorrectionResult{SeriesID: in.SeriesID, Outcome: CorrectionAccepted, Operation: &op}, nil
}

// swapIdentification replaces the conclusion of next.Source, now naming oldEntry, inside the
// caller's transaction: it withdraws the fields oldEntry brought and nobody changed since, drops
// the old conclusion with its stored metadata, and confirms next, which supplements. Who may
// replace what, and whether oldEntry becomes an excluded candidate, is the caller's decision.
func (s *Service) swapIdentification(ctx context.Context, tx *sql.Tx, actor delegated.Subject, seriesID int64, oldEntry string, next Conclusion) (withdrawal, supplement enrichment.Operation, err error) {
	if withdrawal, err = s.enrichment.Withdraw(ctx, tx, actor, enrichment.Withdrawal{SeriesID: seriesID, Source: next.Source, EntryID: oldEntry, Reason: next.Reason}); err != nil {
		return
	}
	for _, table := range []string{"series_identifications", "series_identification_sources"} {
		if _, err = tx.ExecContext(ctx, `DELETE FROM `+table+` WHERE series_id=? AND source=?`, seriesID, next.Source); err != nil {
			return
		}
	}
	supplement, err = s.confirmIdentification(ctx, tx, actor, seriesID, []Conclusion{next})
	return
}
