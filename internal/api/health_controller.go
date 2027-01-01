package api

import (
	"math"
	"net/http"

	"yomifolio/internal/database"
)

// HealthReport is the libraries' health issues: how many of each type there are, and at most Limit
// of each type.
type HealthReport struct {
	Summary []HealthIssueSummary `json:"summary"`
	Issues  []HealthIssue        `json:"issues"`
	Limit   int                  `json:"limit"`
}

// HealthIssueSummary counts the issues of one type.
type HealthIssueSummary struct {
	Type     string `json:"type"`
	Severity string `json:"severity"`
	Count    int64  `json:"count"`
}

// HealthIssue is one issue: what it is about, and the run that last worked on its library or series
// (null when none has), whose details the page opens. The ids are null when the issue is about no such
// thing; the names are empty with them.
type HealthIssue struct {
	Type        string `json:"type"`
	Severity    string `json:"severity"`
	LibraryID   *int64 `json:"library_id"`
	LibraryName string `json:"library_name"`
	SeriesID    *int64 `json:"series_id"`
	SeriesName  string `json:"series_name"`
	BookID      *int64 `json:"book_id"`
	BookName    string `json:"book_name"`
	Path        string `json:"path"`
	Detail      string `json:"detail"`
	Count       int64  `json:"count"`
	LastRunID   *int64 `json:"last_run_id"`
}

// getHealthReport lists the library's health issues, optionally of one library and one type, at most
// limit (1 to database.MaxHealthIssues, 50 when left out) of each.
func (c *administrationHTTP) getHealthReport(r *http.Request) (HealthReport, error) {
	libraryID, err := parseQueryInt(r, "library_id", int64(0), 1, math.MaxInt64)
	if err != nil {
		return HealthReport{}, err
	}
	limit, err := parseQueryInt(r, "limit", 50, 1, database.MaxHealthIssues)
	if err != nil {
		return HealthReport{}, err
	}
	issueType, err := parseQueryChoice(r, "type", database.HealthIssueTypes()...)
	if err != nil {
		return HealthReport{}, err
	}
	selection, err := parseQueryChoice(r, "scope", "library", "site")
	if err != nil {
		return HealthReport{}, err
	}
	user, ok := userFromContext(r.Context())
	admin := ok && user.IsAdmin()
	scope := database.HealthAll
	switch {
	case selection == "site":
		if !admin || libraryID != 0 {
			return HealthReport{}, errInvalidQuery
		}
		scope = database.HealthSite
	case !admin || libraryID != 0 || selection == "library":
		scope = database.HealthLibrary
	}
	report, err := c.store.GetHealthReport(r.Context(), database.HealthIssueFilters{
		Scope:        scope,
		LibraryID:    libraryID,
		Type:         issueType,
		Limit:        limit,
		SkipKOReader: !c.currentConfig().KOReader.Enabled,
	})
	if err != nil {
		return HealthReport{}, err
	}
	return healthReportOf(report), nil
}

func healthReportOf(report database.HealthReport) HealthReport {
	view := HealthReport{Summary: make([]HealthIssueSummary, len(report.Summary)), Issues: make([]HealthIssue, len(report.Issues)), Limit: report.Limit}
	for i, summary := range report.Summary {
		view.Summary[i] = HealthIssueSummary(summary)
	}
	for i, issue := range report.Issues {
		view.Issues[i] = HealthIssue{
			Type: issue.Type, Severity: issue.Severity, LibraryID: nonZeroID(issue.LibraryID), LibraryName: issue.LibraryName,
			SeriesID: issue.SeriesID, SeriesName: issue.SeriesName, BookID: issue.BookID, BookName: issue.BookName,
			Path: issue.Path, Detail: issue.Detail, Count: issue.Count, LastRunID: nonZeroID(issue.LastRunID),
		}
	}
	return view
}

// nonZeroID is id, or nil for the zero that stands for none.
func nonZeroID(id int64) *int64 {
	if id <= 0 {
		return nil
	}
	return &id
}
