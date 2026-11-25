package identification

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"yomifolio/internal/application/delegated"
)

// ErrConflict wraps an owner action the series' current state no longer allows; the message says why.
var ErrConflict = errors.New("identification conflict")

// ErrReportNotFound reports a report that does not exist.
var ErrReportNotFound = errors.New("report not found")

// CategoryNeedsRecheck filters the pending page to series marked needs-recheck.
const CategoryNeedsRecheck = "needs_recheck"

// Report resolutions an owner action closes reports with.
const (
	resolutionIdentified = "identified"
	resolutionNotFound   = "not_found"
	resolutionDismissed  = "dismissed"
)

// excludedByOwner is the origin of a candidate vetoed on the pending page.
const excludedByOwner = "owner_veto"

const (
	defaultPendingPageSize = 20
	maxPendingPageSize     = 100
)

// PendingReport is one open report on a pending series.
type PendingReport struct {
	ID                   int64          `json:"id"`
	Category             ReportCategory `json:"category"`
	BlocksIdentification bool           `json:"blocks_identification"`
	Reason               string         `json:"reason"`
	ReporterUserID       int64          `json:"reporter_user_id"`
	CredentialID         string         `json:"credential_id"`
	CreatedAt            time.Time      `json:"created_at"`
}

// PendingItem is one series before the owner: its open reports, recheck reason, current
// identifications and evidence packet without excluded candidates.
type PendingItem struct {
	SeriesID        int64           `json:"series_id"`
	LibraryID       int64           `json:"library_id"`
	Name            string          `json:"name"`
	Title           string          `json:"title"`
	Status          Status          `json:"status"`
	RecheckReason   string          `json:"recheck_reason,omitempty"`
	Reports         []PendingReport `json:"reports"`
	Identifications []Conclusion    `json:"identifications"`
	Evidence        *EvidencePacket `json:"evidence"`
}

// PendingPage is one page of the owner's pending list.
type PendingPage struct {
	Items    []PendingItem `json:"items"`
	Total    int           `json:"total"`
	Page     int           `json:"page"`
	PageSize int           `json:"page_size"`
}

// PendingQuery filters and pages the pending list; Category is a report category,
// CategoryNeedsRecheck, or empty for all.
type PendingQuery struct {
	Category string
	Page     int
	PageSize int
}

// PendingOutcome is the authoritative answer to an owner action: the series' status afterwards
// and its pending item, nil once it has left the page.
type PendingOutcome struct {
	SeriesID int64        `json:"series_id"`
	Status   Status       `json:"status"`
	Item     *PendingItem `json:"item"`
}

// ownerPendingSQL selects series ids on the pending page from rows p(id, status) for category ?1
// (repeated): needs-recheck series, and series with an open report that is a note or keeps the
// series before a human.
const ownerPendingSQL = `SELECT p.id FROM (SELECT s.id, ` + statusSQL + ` AS status FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id) p
WHERE (p.status='needs_recheck' AND ? IN ('','needs_recheck'))
 OR EXISTS(SELECT 1 FROM series_identification_reports r WHERE r.series_id=p.id AND r.closed_at IS NULL AND (?='' OR r.category=?) AND (NOT r.blocks_identification OR p.status='needs_human'))`

// Pending lists one page of the series that need the owner. An unknown category is delegated.ErrInvalid.
func (s *Service) Pending(ctx context.Context, q PendingQuery) (PendingPage, error) {
	if q.Category != "" && q.Category != CategoryNeedsRecheck && !ReportCategory(q.Category).Valid() {
		return PendingPage{}, delegated.ErrInvalid
	}
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 {
		q.PageSize = defaultPendingPageSize
	}
	q.PageSize = min(q.PageSize, maxPendingPageSize)
	out := PendingPage{Items: []PendingItem{}, Page: q.Page, PageSize: q.PageSize}
	args := []any{q.Category, q.Category, q.Category}
	if err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM (`+ownerPendingSQL+`)`, args...).Scan(&out.Total); err != nil {
		return out, err
	}
	rows, err := s.db.QueryContext(ctx, ownerPendingSQL+` ORDER BY p.id LIMIT ? OFFSET ?`, append(args, q.PageSize, (q.Page-1)*q.PageSize)...)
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
	for _, id := range ids {
		item, err := s.pendingItem(ctx, id)
		if err != nil {
			return out, err
		}
		if item != nil {
			out.Items = append(out.Items, *item)
		}
	}
	return out, nil
}

// PendingOutcomeOf reads the series' status and pending item after an owner action.
func (s *Service) PendingOutcomeOf(ctx context.Context, seriesID int64) (PendingOutcome, error) {
	view, err := s.Get(ctx, seriesID)
	if err != nil {
		return PendingOutcome{}, err
	}
	item, err := s.pendingItem(ctx, seriesID)
	return PendingOutcome{SeriesID: seriesID, Status: view.Status, Item: item}, err
}

// pendingItem reads one series' pending item, or nil when it is not on the page.
func (s *Service) pendingItem(ctx context.Context, seriesID int64) (*PendingItem, error) {
	var on int
	err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM (`+ownerPendingSQL+`) WHERE id=?`, "", "", "", seriesID).Scan(&on)
	if err != nil || on == 0 {
		return nil, err
	}
	item := PendingItem{SeriesID: seriesID, Reports: []PendingReport{}}
	if err = s.db.QueryRowContext(ctx, `SELECT s.library_id, s.name, COALESCE(s.title,''), `+statusSQL+`, COALESCE(d.recheck_reason,'') FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id WHERE s.id=?`, seriesID).
		Scan(&item.LibraryID, &item.Name, &item.Title, &item.Status, &item.RecheckReason); err != nil {
		return nil, err
	}
	if item.Status != NeedsRecheck {
		item.RecheckReason = ""
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id, category, blocks_identification, reason, reporter_user_id, credential_id, created_at FROM series_identification_reports WHERE series_id=? AND closed_at IS NULL ORDER BY id`, seriesID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var r PendingReport
		if err = rows.Scan(&r.ID, &r.Category, &r.BlocksIdentification, &r.Reason, &r.ReporterUserID, &r.CredentialID, &r.CreatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		item.Reports = append(item.Reports, r)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}
	view, err := s.Get(ctx, seriesID)
	if err != nil {
		return nil, err
	}
	item.Identifications = view.Identifications
	packet, err := storedEvidence(ctx, s.db, seriesID)
	if err == nil {
		item.Evidence = &packet
	} else if !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	return &item, nil
}

// ownerTx opens an owner action on an existing series and returns its status.
func (s *Service) ownerTx(ctx context.Context, seriesID int64) (*sql.Tx, Status, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, "", err
	}
	var status Status
	err = tx.QueryRowContext(ctx, `SELECT `+statusSQL+` FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id WHERE s.id=?`, seriesID).Scan(&status)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	if err != nil {
		_ = tx.Rollback()
		return nil, "", err
	}
	return tx, status, nil
}

func conflict(reason string) error { return fmt.Errorf("%w: %s", ErrConflict, reason) }

// ConfirmByHuman records the owner's pick of an evidence-packet candidate as a human
// identification through confirmIdentification, which supplements the series at once. It closes
// the series' open identification reports and clears a recheck. Picking the entry the source is
// already identified as only resolves them; a different entry, an excluded candidate, a candidate
// missing from the packet, or an owner-reviewed series is ErrConflict.
func (s *Service) ConfirmByHuman(ctx context.Context, actor delegated.Subject, seriesID int64, ref CandidateRef, reason string) error {
	tx, status, err := s.ownerTx(ctx, seriesID)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if status == OwnerReviewed {
		return conflict("the series is owner-reviewed; withdraw the review first")
	}
	packet, err := storedEvidence(ctx, tx, seriesID)
	if errors.Is(err, ErrNotFound) {
		return conflict("the series has no evidence packet")
	}
	if err != nil {
		return err
	}
	c, ok := packetCandidate(packet, VerdictIdentification(ref))
	if !ok {
		return conflict(fmt.Sprintf("candidate %s/%s is not in the evidence packet; it may have been excluded", ref.Source, ref.EntryID))
	}
	var current string
	err = tx.QueryRowContext(ctx, `SELECT entry_id FROM series_identifications WHERE series_id=? AND source=?`, seriesID, ref.Source).Scan(&current)
	if err == nil && current != ref.EntryID {
		return conflict(fmt.Sprintf("the series is already identified on %s as %s; replace it on the series page", ref.Source, current))
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	full, err := candidateMetadata(ctx, tx, seriesID, VerdictIdentification(ref))
	if err != nil {
		return err
	}
	now := s.now().UTC()
	op, err := s.confirmIdentification(ctx, tx, actor, seriesID, []Conclusion{{Source: ref.Source, EntryID: c.EntryID, EntryURL: c.EntryURL, SourceTitle: c.Title, OriginalName: c.OriginalTitle,
		Aliases: []string{}, Confirmer: ConfirmedByHuman, ConfirmerUserID: actor.UserID, Reason: reason, ConfirmedAt: now, Metadata: full}})
	if err != nil {
		return err
	}
	if err = s.closeIdentificationReports(ctx, tx, seriesID, resolutionIdentified); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE series_identification_decisions SET recheck_at=NULL, recheck_reason='' WHERE series_id=?`, seriesID); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	if op.Applied {
		s.enrichment.Published()
	}
	return nil
}

// ExcludeCandidate records the owner's veto of a candidate; it leaves the evidence packet and
// can no longer be identified. Vetoing a candidate the source is identified as, or on an
// owner-reviewed series, is ErrConflict.
func (s *Service) ExcludeCandidate(ctx context.Context, seriesID int64, ref CandidateRef) error {
	tx, status, err := s.ownerTx(ctx, seriesID)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if status == OwnerReviewed {
		return conflict("the series is owner-reviewed; withdraw the review first")
	}
	excluded, err := excludedCandidates(ctx, tx, seriesID)
	if err != nil {
		return err
	}
	if excluded[ref.Source+"\x00"+ref.EntryID] {
		return nil
	}
	var identified int
	if err = tx.QueryRowContext(ctx, `SELECT count(*) FROM series_identifications WHERE series_id=? AND source=? AND entry_id=?`, seriesID, ref.Source, ref.EntryID).Scan(&identified); err != nil {
		return err
	}
	if identified > 0 {
		return conflict("the series is identified as this candidate; replace it on the series page")
	}
	packet, err := storedPacket(ctx, tx, seriesID)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return err
	}
	c, ok := packetCandidate(packet, VerdictIdentification(ref))
	if !ok {
		return conflict(fmt.Sprintf("candidate %s/%s is not in the evidence packet", ref.Source, ref.EntryID))
	}
	if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO series_excluded_candidates(series_id,source,entry_id,entry_url,origin,created_at) VALUES(?,?,?,?,?,?)`,
		seriesID, ref.Source, c.EntryID, c.EntryURL, excludedByOwner, s.now().UTC()); err != nil {
		return err
	}
	return tx.Commit()
}

// JudgeNotFound records the owner's not-found verdict with the sources the evidence packet
// searched, and closes the open identification reports. A series with identifications, without
// a packet, or owner-reviewed is ErrConflict.
func (s *Service) JudgeNotFound(ctx context.Context, seriesID int64) error {
	tx, status, err := s.ownerTx(ctx, seriesID)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if status == OwnerReviewed {
		return conflict("the series is owner-reviewed; withdraw the review first")
	}
	var identified int
	if err = tx.QueryRowContext(ctx, `SELECT count(*) FROM series_identifications WHERE series_id=?`, seriesID).Scan(&identified); err != nil {
		return err
	}
	if identified > 0 {
		return conflict("the series is identified; replace its identifications on the series page")
	}
	if err = s.notFound(ctx, tx, seriesID); err != nil {
		var r rejection
		if errors.As(err, &r) {
			return conflict("the series has no evidence packet")
		}
		return err
	}
	if err = s.closeIdentificationReports(ctx, tx, seriesID, resolutionNotFound); err != nil {
		return err
	}
	return tx.Commit()
}

// CloseNote closes an open note and returns its series; closing leaves the identification
// status alone. An identification report is ErrConflict, since only a decision resolves it.
func (s *Service) CloseNote(ctx context.Context, reportID int64) (int64, error) {
	var seriesID int64
	var blocks bool
	err := s.db.QueryRowContext(ctx, `SELECT series_id, blocks_identification FROM series_identification_reports WHERE id=?`, reportID).Scan(&seriesID, &blocks)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrReportNotFound
	}
	if err != nil {
		return 0, err
	}
	if blocks {
		return seriesID, conflict("an identification report closes with a decision on the series, not by itself")
	}
	_, err = s.db.ExecContext(ctx, `UPDATE series_identification_reports SET closed_at=?, resolution=? WHERE id=? AND closed_at IS NULL`, s.now().UTC(), resolutionDismissed, reportID)
	return seriesID, err
}

// closeIdentificationReports closes the reports an owner decision resolves: those that block
// identification and challenges of a human identification.
func (s *Service) closeIdentificationReports(ctx context.Context, tx *sql.Tx, seriesID int64, resolution string) error {
	_, err := tx.ExecContext(ctx, `UPDATE series_identification_reports SET closed_at=?, resolution=? WHERE series_id=? AND closed_at IS NULL AND (blocks_identification OR category=?)`,
		s.now().UTC(), resolution, seriesID, string(ReportChallengedHumanIdentification))
	return err
}
