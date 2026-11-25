package identification

import (
	"context"
	"database/sql"

	"yomifolio/internal/application/delegated"
)

// ReportCategory classifies a report. Identification categories put the series before a human;
// the others only attach a note and leave the identification status alone.
type ReportCategory string

const (
	ReportAmbiguousCandidates  ReportCategory = "ambiguous_candidates"
	ReportUncertainEdition     ReportCategory = "uncertain_edition"
	ReportSuspectedUnlisted    ReportCategory = "suspected_unlisted"
	ReportSuspectedMisgrouping ReportCategory = "suspected_misgrouping"
	ReportSuspectedDuplicate   ReportCategory = "suspected_duplicate"
	ReportTagProblem           ReportCategory = "tag_problem"
	// ReportChallengedHumanIdentification disputes a human-confirmed identification: the series
	// goes up for recheck and keeps its fields.
	ReportChallengedHumanIdentification ReportCategory = "challenged_human_identification"
)

// RecheckReasonChallenged prefixes the recheck reason recorded for a challenged human
// identification; the report's reason follows the colon.
const RecheckReasonChallenged = "challenged_human_identification:"

// reportBlocks maps every known category to whether it blocks identification.
var reportBlocks = map[ReportCategory]bool{
	ReportAmbiguousCandidates:           true,
	ReportUncertainEdition:              true,
	ReportSuspectedUnlisted:             true,
	ReportSuspectedMisgrouping:          false,
	ReportSuspectedDuplicate:            false,
	ReportTagProblem:                    false,
	ReportChallengedHumanIdentification: false,
}

// Valid reports whether the category is known.
func (c ReportCategory) Valid() bool {
	_, ok := reportBlocks[c]
	return ok
}

// BlocksIdentification reports whether an open report of this category puts the series before a human.
func (c ReportCategory) BlocksIdentification() bool { return reportBlocks[c] }

// Report is one filed report of a series.
type Report struct {
	SeriesID int64
	Category ReportCategory
	Reason   string
	Reporter delegated.Subject
}

// fileReport stores an open report inside the caller's transaction; the caller has checked the
// reporter's authority and the category. A challenge of a human identification needs one to
// challenge and marks the series for recheck unless the owner reviewed it.
func (s *Service) fileReport(ctx context.Context, tx *sql.Tx, r Report) error {
	if r.Category == ReportChallengedHumanIdentification {
		var human bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM series_identifications WHERE series_id=? AND confirmer=?)`, r.SeriesID, ConfirmedByHuman).Scan(&human); err != nil {
			return err
		}
		if !human {
			return rejection("series has no human-confirmed identification to challenge")
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO series_identification_decisions(series_id,recheck_at,recheck_reason) VALUES(?,?,?)
ON CONFLICT(series_id) DO UPDATE SET recheck_at=excluded.recheck_at, recheck_reason=excluded.recheck_reason
WHERE series_identification_decisions.recheck_at IS NULL AND series_identification_decisions.owner_reviewed_at IS NULL`,
			r.SeriesID, s.now().UTC(), RecheckReasonChallenged+r.Reason); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO series_identification_reports(series_id,category,blocks_identification,reason,reporter_user_id,credential_id,created_at) VALUES(?,?,?,?,?,?,?)`,
		r.SeriesID, string(r.Category), r.Category.BlocksIdentification(), r.Reason, r.Reporter.UserID, r.Reporter.CredentialID, s.now().UTC())
	return err
}
