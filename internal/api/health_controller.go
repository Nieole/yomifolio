package api

import (
	"math"
	"net/http"

	"yomifolio/internal/database"
)

// getHealthReport lists the library's health issues, optionally of one library and one type, at most
// limit (1 to database.MaxHealthIssues, 50 when left out) of each.
func (c *administrationHTTP) getHealthReport(r *http.Request) (database.HealthReport, error) {
	libraryID, err := parseQueryInt(r, "library_id", int64(0), 1, math.MaxInt64)
	if err != nil {
		return database.HealthReport{}, err
	}
	limit, err := parseQueryInt(r, "limit", 50, 1, database.MaxHealthIssues)
	if err != nil {
		return database.HealthReport{}, err
	}
	issueType, err := parseQueryChoice(r, "type", database.HealthIssueTypes()...)
	if err != nil {
		return database.HealthReport{}, err
	}
	return c.store.GetHealthReport(r.Context(), database.HealthIssueFilters{
		LibraryID:    libraryID,
		Type:         issueType,
		Limit:        limit,
		SkipKOReader: !c.currentConfig().KOReader.Enabled,
	})
}
