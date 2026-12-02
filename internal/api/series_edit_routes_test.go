// Editing one series as the browser does it: the metadata editor, custom fields, opening its folder
// and rescanning it. Through the full route table, signed in as an administrator.

package api

import (
	"errors"
	"net/http"
	"os"
	"strings"
	"testing"

	"yomifolio/internal/database"
)

// seriesEditRoutes is scrapeRoutes for the editing routes: an administrator, a library, a series and
// a book.
func seriesEditRoutes(t *testing.T) (*apiFixture, *routeSession, database.Series) {
	return scrapeRoutes(t)
}

func TestSavingTheMetadataEditorAnswersTheSavedSeries(t *testing.T) {
	_, admin, series := seriesEditRoutes(t)

	var saved SeriesView
	admin.call(http.MethodPut, "/api/series/info/"+itoa(series.ID), map[string]any{
		"title": "Edited", "summary": "Plot", "locked_fields": "title", "tags": []string{"Drama"},
		"authors": []map[string]string{{"name": "Writer", "role": "story"}}, "links": []map[string]string{},
	}, http.StatusOK, &saved)
	if saved.ID != series.ID || saved.Title == nil || *saved.Title != "Edited" || saved.Summary == nil || *saved.Summary != "Plot" ||
		saved.LockedFields == nil || *saved.LockedFields != "title" || saved.Publisher != nil {
		t.Fatalf("saved=%+v", saved)
	}
}

func TestAStaleMetadataSaveIsRefusedWithTheVersionToRetryWith(t *testing.T) {
	c, admin, series := seriesEditRoutes(t)
	stale := seriesMetadataVersionOf(t, c, series.ID)
	admin.call(http.MethodPut, "/api/series/info/"+itoa(series.ID), map[string]any{"title": "First", "expected_version": stale}, http.StatusOK, nil)

	conflict := admin.refused(http.MethodPut, "/api/series/info/"+itoa(series.ID), map[string]any{"title": "Second", "expected_version": stale}, http.StatusConflict, "series_metadata_changed")
	current, _ := conflict.Body["current_version"].(string)
	if current == "" || current == stale || conflict.ZH == conflict.EN {
		t.Fatalf("conflict=%+v", conflict)
	}
	admin.call(http.MethodPut, "/api/series/info/"+itoa(series.ID), map[string]any{"title": "Second", "expected_version": current}, http.StatusOK, nil)
}

func TestAMetadataSaveIsRefusedForAMissingSeriesOrABadBody(t *testing.T) {
	_, admin, series := seriesEditRoutes(t)
	admin.refused(http.MethodPut, "/api/series/info/999999", map[string]any{"title": "x"}, http.StatusNotFound, "series_not_found")
	admin.refused(http.MethodPut, "/api/series/info/"+itoa(series.ID), "{", http.StatusBadRequest, "invalid_body")
	// An empty version is a caller that should have one and lost it, not one that opted out.
	admin.refused(http.MethodPut, "/api/series/info/"+itoa(series.ID), map[string]any{"title": "x", "expected_version": ""}, http.StatusBadRequest, "invalid_body")
}

func TestSavingCustomFieldsAnswersTheFieldsAsKept(t *testing.T) {
	_, admin, series := seriesEditRoutes(t)

	var fields []SeriesCustomFieldView
	admin.call(http.MethodPut, seriesPath(series.ID, "/custom-fields"), map[string]any{"fields": []map[string]string{
		{"key": " isbn ", "value": "978-7"}, {"key": "", "value": "dropped"}, {"key": "isbn", "value": "duplicate"}, {"key": "shelf", "value": "B2"},
	}}, http.StatusOK, &fields)
	if len(fields) != 2 || fields[0] != (SeriesCustomFieldView{Key: "isbn", Value: "978-7"}) || fields[1] != (SeriesCustomFieldView{Key: "shelf", Value: "B2"}) {
		t.Fatalf("fields=%+v", fields)
	}

	if body := admin.call(http.MethodPut, seriesPath(series.ID, "/custom-fields"), map[string]any{"fields": nil}, http.StatusOK, nil); strings.TrimSpace(string(body)) != "[]" {
		t.Fatalf("clearing the fields answers %s, want []", body)
	}
	admin.refused(http.MethodPut, "/api/series/999999/custom-fields", map[string]any{"fields": []any{}}, http.StatusNotFound, "series_not_found")
	admin.refused(http.MethodPut, seriesPath(series.ID, "/custom-fields"), "[", http.StatusBadRequest, "invalid_body")
}

func TestOpeningASeriesFolderOpensItsPathOnTheServer(t *testing.T) {
	c, admin, series := seriesEditRoutes(t)
	var opened string
	c.catalogue.openPath = func(path string) error { opened = path; return nil }

	var answer SeriesDirectory
	admin.call(http.MethodPost, seriesPath(series.ID, "/open-dir"), nil, http.StatusOK, &answer)
	if opened != series.Path || answer.SeriesID != series.ID {
		t.Fatalf("opened %q answer=%+v, want %q", opened, answer, series.Path)
	}
}

func TestOpeningASeriesFolderIsRefusedWhenThereIsNoFolderOrNoFileManager(t *testing.T) {
	c, admin, series := seriesEditRoutes(t)
	c.catalogue.openPath = func(string) error { return errors.New("xdg-open: exit status 3") }

	admin.refused(http.MethodPost, "/api/series/999999/open-dir", nil, http.StatusNotFound, "series_not_found")
	failed := admin.refused(http.MethodPost, seriesPath(series.ID, "/open-dir"), nil, http.StatusInternalServerError, "series_directory_open_failed")
	if strings.Contains(failed.ZH+failed.EN, "xdg-open") {
		t.Fatalf("open failure leaks the opener's error: %+v", failed)
	}

	if err := os.RemoveAll(series.Path); err != nil {
		t.Fatal(err)
	}
	admin.refused(http.MethodPost, seriesPath(series.ID, "/open-dir"), nil, http.StatusBadRequest, "series_directory_missing")
}

func TestRescanningASeriesStartsItsScan(t *testing.T) {
	_, admin, series := seriesEditRoutes(t)

	var start LibraryRunStart
	admin.call(http.MethodPost, seriesPath(series.ID, "/rescan?force=true"), nil, http.StatusAccepted, &start)
	if start.RunID <= 0 || (start.Outcome != LibraryRunStarted && start.Outcome != LibraryRunCoalesced) {
		t.Fatalf("start=%+v", start)
	}
	admin.refused(http.MethodPost, seriesPath(series.ID, "/rescan?force=please"), nil, http.StatusBadRequest, "invalid_query")
	admin.refused(http.MethodPost, "/api/series/zero/rescan", nil, http.StatusBadRequest, "invalid_id")
}
