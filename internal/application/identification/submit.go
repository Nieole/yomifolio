package identification

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"unicode/utf8"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/metadata"
)

// Verdict kinds.
const (
	VerdictIdentify = "identify"
	VerdictNotFound = "not_found"
	VerdictReport   = "report"
)

// Verdict outcomes.
const (
	OutcomeAccepted = "accepted"
	OutcomeRejected = "rejected"
)

const (
	maxReasonRunes     = 300
	maxRequestKeyBytes = 128
)

// VerdictIdentification names one evidence-packet candidate.
type VerdictIdentification struct {
	Source  string `json:"source" jsonschema:"source key from the evidence packet, e.g. bangumi"`
	EntryID string `json:"entry_id" jsonschema:"candidate entry_id from that source in the evidence packet"`
}

// Verdict is the judgment on one series.
type Verdict struct {
	SeriesID        int64                   `json:"series_id" jsonschema:"claimed series"`
	Verdict         string                  `json:"verdict" jsonschema:"identify, not_found or report"`
	Identifications []VerdictIdentification `json:"identifications,omitempty" jsonschema:"identify only: one candidate per source, from the evidence packet"`
	Category        ReportCategory          `json:"category,omitempty" jsonschema:"report only: ambiguous_candidates, uncertain_edition, suspected_unlisted (series go to a human); suspected_misgrouping, suspected_duplicate, tag_problem (note only)"`
	Reason          string                  `json:"reason" jsonschema:"one checkable sentence, at most 300 characters"`
}

// SubmitInput carries one verdict per series under a request key.
type SubmitInput struct {
	RequestKey string    `json:"request_key" jsonschema:"unique key; the same key replays the original result"`
	Verdicts   []Verdict `json:"verdicts" jsonschema:"1-20 verdicts, one per series"`
}

// VerdictResult is the outcome for one series; Status is the identification status afterwards.
type VerdictResult struct {
	SeriesID int64  `json:"series_id"`
	Outcome  string `json:"outcome"`
	Reason   string `json:"reason,omitempty"`
	Status   Status `json:"status,omitempty"`
}

// SubmitResult reports every verdict separately; the batch is not atomic.
type SubmitResult struct {
	RequestKey string          `json:"request_key"`
	Results    []VerdictResult `json:"results"`
}

// rejection is a verdict refused with an agent-facing reason.
type rejection string

func (r rejection) Error() string { return string(r) }

const rejectDenied rejection = "series unavailable to this credential's metadata_write grant; claim series first"

// Submit judges and records each verdict in its own transaction, rechecking the credential's
// current authority before writing. Each transaction also records its verdict's result under the
// request key, so a retry after a transient failure, or a concurrent submission under the same
// key, runs only the verdicts not yet recorded; a fully recorded key replays the stored result.
// Reusing a key for a different submission is invalid.
func (s *Service) Submit(ctx context.Context, subject delegated.Subject, in SubmitInput) (SubmitResult, error) {
	if in.RequestKey == "" || len(in.RequestKey) > maxRequestKeyBytes || len(in.Verdicts) == 0 || len(in.Verdicts) > MaxClaim {
		return SubmitResult{}, delegated.ErrInvalid
	}
	raw, err := json.Marshal(in)
	if err != nil {
		return SubmitResult{}, err
	}
	sum := sha256.Sum256(raw)
	key := submissionKey{credential: subject.CredentialID, request: in.RequestKey, hash: hex.EncodeToString(sum[:])}
	stored, err := key.read(ctx, s.db)
	if err != nil {
		return SubmitResult{}, err
	}
	if stored.complete(len(in.Verdicts)) {
		return stored, nil
	}
	out := SubmitResult{RequestKey: in.RequestKey, Results: make([]VerdictResult, 0, len(in.Verdicts))}
	for i, v := range in.Verdicts {
		result, e := s.judge(ctx, subject, key, len(in.Verdicts), i, v)
		if e != nil {
			if ctx.Err() != nil {
				return SubmitResult{}, ctx.Err()
			}
			if errors.Is(e, delegated.ErrInvalid) {
				return SubmitResult{}, e
			}
			// A transient failure is not recorded, so the same key retries this verdict.
			slog.WarnContext(ctx, "Identification verdict failed", "series_id", v.SeriesID, "error", e)
			result = VerdictResult{SeriesID: v.SeriesID, Outcome: OutcomeRejected, Reason: "not recorded; retry with the same request_key"}
		}
		out.Results = append(out.Results, result)
	}
	return out, nil
}

// submissionKey names the stored result of one request key.
type submissionKey struct{ credential, request, hash string }

// read returns the results recorded under the key so far, one slot per verdict with an empty
// outcome for a verdict not yet recorded; a key stored for a different submission is invalid.
func (k submissionKey) read(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}) (SubmitResult, error) {
	var storedHash, stored string
	err := q.QueryRowContext(ctx, `SELECT request_hash, result FROM identification_submissions WHERE credential_id=? AND request_key=?`, k.credential, k.request).Scan(&storedHash, &stored)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return SubmitResult{RequestKey: k.request}, nil
	case err != nil:
		return SubmitResult{}, err
	case storedHash != k.hash:
		return SubmitResult{}, delegated.ErrInvalid
	}
	var out SubmitResult
	return out, json.Unmarshal([]byte(stored), &out)
}

// complete reports whether every one of n verdicts has a recorded result.
func (r SubmitResult) complete(n int) bool {
	if len(r.Results) != n {
		return false
	}
	for _, v := range r.Results {
		if v.Outcome == "" {
			return false
		}
	}
	return true
}

// judge records verdict i of n under the request key and returns its result: the one already
// recorded, a rejection, or the series' status afterwards. Recording the result shares the
// verdict's transaction, so a verdict that took effect is never judged again.
func (s *Service) judge(ctx context.Context, subject delegated.Subject, key submissionKey, n, i int, v Verdict) (VerdictResult, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return VerdictResult{}, err
	}
	defer func() { _ = tx.Rollback() }()
	stored, err := key.read(ctx, tx)
	if err != nil {
		return VerdictResult{}, err
	}
	if len(stored.Results) == n && stored.Results[i].Outcome != "" {
		return stored.Results[i], nil
	}
	if len(stored.Results) != n {
		stored.Results = make([]VerdictResult, n)
	}
	if _, err = tx.ExecContext(ctx, `SAVEPOINT verdict`); err != nil {
		return VerdictResult{}, err
	}
	result := VerdictResult{SeriesID: v.SeriesID, Outcome: OutcomeAccepted}
	status, supplemented, err := s.judgeTx(ctx, tx, subject, v)
	var reject rejection
	switch {
	case errors.As(err, &reject):
		// A refusal changes nothing; drop any partial write before recording it.
		if _, err = tx.ExecContext(ctx, `ROLLBACK TO verdict`); err != nil {
			return VerdictResult{}, err
		}
		result.Outcome, result.Reason, supplemented = OutcomeRejected, string(reject), false
	case err != nil:
		return VerdictResult{}, err
	default:
		result.Status = status
	}
	if _, err = tx.ExecContext(ctx, `RELEASE verdict`); err != nil {
		return VerdictResult{}, err
	}
	stored.Results[i] = result
	raw, err := json.Marshal(stored)
	if err != nil {
		return VerdictResult{}, err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO identification_submissions(credential_id,request_key,request_hash,result,created_at) VALUES(?,?,?,?,?)
ON CONFLICT(credential_id,request_key) DO UPDATE SET result=excluded.result`, key.credential, key.request, key.hash, string(raw), s.now().UTC()); err != nil {
		return VerdictResult{}, err
	}
	if err = tx.Commit(); err != nil {
		return VerdictResult{}, err
	}
	if supplemented {
		s.enrichment.Published()
	}
	return result, nil
}

// judgeTx applies one verdict inside tx and returns the series' status afterwards, or a
// rejection. Agents judge unprocessed series and series their credential holds a live lease on;
// a series before a human, up for recheck or owner-reviewed is refused.
func (s *Service) judgeTx(ctx context.Context, tx *sql.Tx, subject delegated.Subject, v Verdict) (Status, bool, error) {
	var library int64
	var status Status
	err := tx.QueryRowContext(ctx, `SELECT s.library_id, `+statusSQL+` FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id WHERE s.id=?`, v.SeriesID).Scan(&library, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, rejectDenied
	}
	if err != nil {
		return "", false, err
	}
	if err = delegated.AuthorizeTx(ctx, tx, subject, library, delegated.MetadataWrite); errors.Is(err, delegated.ErrDenied) {
		return "", false, rejectDenied
	} else if err != nil {
		return "", false, err
	}
	reason := strings.TrimSpace(v.Reason)
	if reason == "" || utf8.RuneCountInString(reason) > maxReasonRunes {
		return "", false, rejection("reason must be one sentence of at most 300 characters")
	}
	if e := refuseHumanStatus(status); e != nil {
		return "", false, e
	}
	now := s.now().UTC()
	var holder string
	var expires int64
	err = tx.QueryRowContext(ctx, `SELECT credential_id, expires_at FROM series_identification_leases WHERE series_id=?`, v.SeriesID).Scan(&holder, &expires)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", false, err
	}
	leased := err == nil && expires > now.UnixNano()
	if leased && holder != subject.CredentialID {
		return "", false, rejection("your lease expired and another agent claimed this series; claim a new batch")
	}
	if !leased && status != Unprocessed {
		return "", false, rejection("this series is already processed; claim series with library_claim_identification_batch, or use library_replace_identification to correct your own identification")
	}
	supplemented := false
	switch v.Verdict {
	case VerdictIdentify:
		supplemented, err = s.identify(ctx, tx, subject, v, reason)
	case VerdictNotFound:
		err = s.notFound(ctx, tx, v.SeriesID)
	case VerdictReport:
		if !v.Category.Valid() {
			return "", false, rejection("report needs a category: ambiguous_candidates, uncertain_edition, suspected_unlisted, suspected_misgrouping, suspected_duplicate or tag_problem")
		}
		err = s.fileReport(ctx, tx, Report{SeriesID: v.SeriesID, Category: v.Category, Reason: reason, Reporter: subject})
	default:
		return "", false, rejection("verdict must be identify, not_found or report")
	}
	if err != nil {
		return "", false, err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM series_identification_leases WHERE series_id=?`, v.SeriesID); err != nil {
		return "", false, err
	}
	if err = tx.QueryRowContext(ctx, `SELECT `+statusSQL+` FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id WHERE s.id=?`, v.SeriesID).Scan(&status); err != nil {
		return "", false, err
	}
	return status, supplemented, nil
}

// refuseHumanStatus refuses an agent write to a series that waits for or was settled by a human.
func refuseHumanStatus(status Status) error {
	switch status {
	case OwnerReviewed:
		return rejection("the owner reviewed this series; leave it as it is")
	case NeedsHuman:
		return rejection("this series waits for the owner's decision; leave it, or add a note with library_report_series_issue")
	case NeedsRecheck:
		return rejection("this series waits for the owner's recheck; leave it, or add a note with library_report_series_issue")
	}
	return nil
}

// identify checks each named candidate against the series' evidence packet and confirms them.
func (s *Service) identify(ctx context.Context, tx *sql.Tx, subject delegated.Subject, v Verdict, reason string) (bool, error) {
	if len(v.Identifications) == 0 {
		return false, rejection("identify needs identifications: one {source, entry_id} per source from the evidence packet")
	}
	packet, err := storedEvidence(ctx, tx, v.SeriesID)
	if errors.Is(err, ErrNotFound) {
		return false, rejection("this series has no evidence packet yet; claim it once prefetch is ready")
	}
	if err != nil {
		return false, err
	}
	excluded, err := excludedCandidates(ctx, tx, v.SeriesID)
	if err != nil {
		return false, err
	}
	current := map[string]string{}
	rows, err := tx.QueryContext(ctx, `SELECT source, entry_id FROM series_identifications WHERE series_id=?`, v.SeriesID)
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var source, entry string
		if err = rows.Scan(&source, &entry); err != nil {
			rows.Close()
			return false, err
		}
		current[source] = entry
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return false, err
	}
	now := s.now().UTC()
	var conclusions []Conclusion
	seen := map[string]bool{}
	for _, id := range v.Identifications {
		if seen[id.Source] {
			return false, rejection(fmt.Sprintf("source %s named twice; give one candidate per source", id.Source))
		}
		seen[id.Source] = true
		if excluded[id.Source+"\x00"+id.EntryID] {
			return false, rejection(fmt.Sprintf("candidate %s/%s was excluded by a human; pick another or report", id.Source, id.EntryID))
		}
		c, ok := packetCandidate(packet, id)
		if !ok {
			return false, rejection(fmt.Sprintf("candidate %s/%s is not in this series' evidence packet", id.Source, id.EntryID))
		}
		if entry, identified := current[id.Source]; identified && entry != id.EntryID {
			return false, rejection(fmt.Sprintf("series is already identified on %s as %s; report it instead", id.Source, entry))
		}
		full, err := candidateMetadata(ctx, tx, v.SeriesID, id)
		if err != nil {
			return false, err
		}
		conclusions = append(conclusions, Conclusion{Source: id.Source, EntryID: c.EntryID, EntryURL: c.EntryURL, SourceTitle: c.Title, OriginalName: c.OriginalTitle, Aliases: []string{},
			Confirmer: ConfirmedByAgent, ConfirmerUserID: subject.UserID, CredentialID: subject.CredentialID, Reason: reason, ConfirmedAt: now, Metadata: full})
	}
	op, err := s.confirmIdentification(ctx, tx, subject, v.SeriesID, conclusions)
	return op.Applied, err
}

// candidateMetadata reads the full source metadata kept beside the evidence packet, if any.
func candidateMetadata(ctx context.Context, tx *sql.Tx, seriesID int64, id VerdictIdentification) (*metadata.SeriesMetadata, error) {
	var raw string
	err := tx.QueryRowContext(ctx, `SELECT metadata FROM series_evidence_sources WHERE series_id=? AND source=? AND entry_id=?`, seriesID, id.Source, id.EntryID).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var m metadata.SeriesMetadata
	if err = json.Unmarshal([]byte(raw), &m); err != nil {
		return nil, err
	}
	return &m, nil
}

func packetCandidate(packet EvidencePacket, id VerdictIdentification) (EvidenceCandidate, bool) {
	for _, source := range packet.Sources {
		if source.Source != id.Source {
			continue
		}
		for _, c := range source.Candidates {
			if c.EntryID == id.EntryID {
				return c, true
			}
		}
	}
	return EvidenceCandidate{}, false
}

// notFound records the verdict with the sources the evidence packet searched successfully and
// every source it listed, each added to an earlier verdict's when a new source reopened the series.
func (s *Service) notFound(ctx context.Context, tx *sql.Tx, seriesID int64) error {
	packet, err := storedEvidence(ctx, tx, seriesID)
	if errors.Is(err, ErrNotFound) {
		return rejection("this series has no evidence packet yet; claim it once prefetch is ready")
	}
	if err != nil {
		return err
	}
	searched, covered, err := notFoundSources(ctx, tx, seriesID)
	if err != nil {
		return err
	}
	searched = slices.Clone(searched)
	for _, source := range packet.Sources {
		covered = append(covered, source.Source)
		if source.Status == EvidenceAvailable {
			searched = append(searched, source.Source)
		}
	}
	rawSearched, err := sortedJSON(searched)
	if err != nil {
		return err
	}
	rawCovered, err := sortedJSON(covered)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO series_identification_decisions(series_id,not_found_at,not_found_sources,not_found_considered) VALUES(?,?,?,?)
ON CONFLICT(series_id) DO UPDATE SET not_found_at=excluded.not_found_at, not_found_sources=excluded.not_found_sources, not_found_considered=excluded.not_found_considered`, seriesID, s.now().UTC(), rawSearched, rawCovered)
	return err
}

// sortedJSON encodes a set of source names as a sorted, duplicate-free JSON array.
func sortedJSON(names []string) (string, error) {
	out := append([]string{}, names...)
	slices.Sort(out)
	raw, err := json.Marshal(slices.Compact(out))
	return string(raw), err
}
