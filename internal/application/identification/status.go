package identification

import "yomifolio/internal/database"

// statusSQL derives the identification status of series row s joined with its decisions row d.
// Precedence: owner-reviewed overrides everything; a recheck only applies to an identified
// series; an open report that blocks identification puts the series before a human; any
// conclusion means identified; a not-found verdict only stands while no source identified it.
// Reopening a not-found series for a newly enabled source compares not_found_sources with the
// enabled sources at the reader that offers series for identification, not here.
const statusSQL = `CASE
 WHEN d.owner_reviewed_at IS NOT NULL THEN 'owner_reviewed'
 WHEN d.recheck_at IS NOT NULL AND EXISTS(SELECT 1 FROM series_identifications i WHERE i.series_id=s.id) THEN 'needs_recheck'
 WHEN EXISTS(SELECT 1 FROM series_identification_reports r WHERE r.series_id=s.id AND r.closed_at IS NULL AND r.blocks_identification) THEN 'needs_human'
 WHEN EXISTS(SELECT 1 FROM series_identifications i WHERE i.series_id=s.id) THEN 'identified'
 WHEN d.not_found_at IS NOT NULL THEN 'not_found'
 ELSE 'unprocessed' END`

// ValidStatus reports whether status is one of the derived identification statuses.
func ValidStatus(status Status) bool {
	switch status {
	case Unprocessed, Identified, NeedsHuman, NeedsRecheck, NotFound, OwnerReviewed:
		return true
	}
	return false
}

// StatusPredicate is the condition over series alias s that keeps series whose derived status
// is status; it composes with the library browse filters.
func StatusPredicate(status Status) database.SeriesPredicate {
	return database.SeriesPredicate{SQL: `(SELECT ` + statusSQL + ` FROM (SELECT 1) LEFT JOIN series_identification_decisions d ON d.series_id=s.id) = ?`, Args: []any{string(status)}}
}
