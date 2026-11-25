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
)

// reportBlocks maps every known category to whether it blocks identification.
var reportBlocks = map[ReportCategory]bool{
	ReportAmbiguousCandidates:  true,
	ReportUncertainEdition:     true,
	ReportSuspectedUnlisted:    true,
	ReportSuspectedMisgrouping: false,
	ReportSuspectedDuplicate:   false,
	ReportTagProblem:           false,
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
// reporter's authority and the category.
func (s *Service) fileReport(ctx context.Context, tx *sql.Tx, r Report) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO series_identification_reports(series_id,category,blocks_identification,reason,reporter_user_id,credential_id,created_at) VALUES(?,?,?,?,?,?,?)`,
		r.SeriesID, string(r.Category), r.Category.BlocksIdentification(), r.Reason, r.Reporter.UserID, r.Reporter.CredentialID, s.now().UTC())
	return err
}
