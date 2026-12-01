package api

import (
	"fmt"
	"net/http"
	"strings"

	"yomifolio/internal/database"
)

// getHealthReport lists the library's health issues, optionally of one library and one type.
func (c *administrationHTTP) getHealthReport(r *http.Request) (database.HealthReport, error) {
	libraryID, err := parseQueryInt(r, "library_id", 0)
	if err != nil {
		return database.HealthReport{}, err
	}
	limit, err := parseQueryInt(r, "limit", 50)
	if err != nil {
		return database.HealthReport{}, err
	}
	if limit <= 0 {
		return database.HealthReport{}, fmt.Errorf("%w: limit %d", errInvalidQuery, limit)
	}
	return c.store.GetHealthReport(r.Context(), database.HealthIssueFilters{
		LibraryID:    int64(libraryID),
		Type:         strings.TrimSpace(r.URL.Query().Get("type")),
		Limit:        limit,
		SkipKOReader: !c.currentConfig().KOReader.Enabled,
	})
}
