// External library sessions through the real route table: what each route answers, and each refusal
// in both interface languages.

package api

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"yomifolio/internal/database"
)

func TestExternalSessionRefusesRootsOverlappingOrUnresolvableLibrariesAsConflicts(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Owner", "Series", "book.cbz", 1)
	other := t.TempDir()
	if _, err := store.CreateLibrary(context.Background(), database.CreateLibraryParams{Name: "Other", Path: other, ScanMode: "none", ScanFormats: "cbz", ScanInterval: 60}); err != nil {
		t.Fatal(err)
	}
	admin := libraryAdmin(t, c)
	session := fmt.Sprintf("/api/libraries/%d/external-libraries/session", lib.ID)

	refusedInBothLanguages(t, admin.refused(http.MethodPost, session, map[string]string{"external_path": other}, http.StatusConflict, "external_root_overlap"))

	if _, err := store.CreateLibrary(context.Background(), database.CreateLibraryParams{Name: "Unresolvable", Path: "relative-root", ScanMode: "none", ScanFormats: "cbz", ScanInterval: 60}); err != nil {
		t.Fatal(err)
	}
	refusedInBothLanguages(t, admin.refused(http.MethodPost, session, map[string]string{"external_path": t.TempDir()}, http.StatusConflict, "external_root_unresolvable"))
}

func TestExternalSessionRefusesDirectoriesItCannotCompare(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Owner", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	session := fmt.Sprintf("/api/libraries/%d/external-libraries/session", lib.ID)
	file := filepath.Join(t.TempDir(), "file.cbz")
	if err := os.WriteFile(file, []byte("not a directory"), 0o644); err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		path   string
		status int
		code   string
	}{
		{"  ", http.StatusBadRequest, "external_path_required"},
		{"relative/device", http.StatusBadRequest, "external_path_invalid"},
		{file, http.StatusBadRequest, "external_path_invalid"},
		{filepath.Join(t.TempDir(), "unplugged"), http.StatusBadRequest, "external_path_missing"},
	} {
		refusedInBothLanguages(t, admin.refused(http.MethodPost, session, map[string]string{"external_path": tc.path}, tc.status, tc.code))
	}
	admin.refused(http.MethodPost, session, "{", http.StatusBadRequest, "invalid_body")
	admin.refused(http.MethodPost, "/api/libraries/999/external-libraries/session", map[string]string{"external_path": t.TempDir()}, http.StatusNotFound, "library_not_found")
}

func TestExternalSessionRoutesRefuseSessionsTheyDoNotKnow(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Owner", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	unknown := fmt.Sprintf("/api/libraries/%d/external-libraries/session/expired", lib.ID)

	refusedInBothLanguages(t, admin.refused(http.MethodGet, unknown, nil, http.StatusNotFound, "external_session_not_found"))
	admin.refused(http.MethodGet, unknown+"/series", nil, http.StatusNotFound, "external_session_not_found")
	admin.refused(http.MethodPost, unknown+"/transfer", map[string][]int64{"series_ids": {1}}, http.StatusNotFound, "external_session_not_found")
	admin.refused(http.MethodGet, unknown+"/series?ids=1,first", nil, http.StatusBadRequest, "invalid_query")
}

func TestExternalTransferRefusesSelectionsItCannotCopy(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, _ := seedBookFixture(t, store, root, "Owner", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	admin.call(http.MethodPost, "/api/system/tasks/pause-all", nil, http.StatusOK, nil)
	var started ExternalSessionStart
	admin.call(http.MethodPost, fmt.Sprintf("/api/libraries/%d/external-libraries/session", lib.ID), map[string]string{"external_path": t.TempDir()}, http.StatusAccepted, &started)
	if started.Session.Status != "scanning" || started.TaskKey == "" {
		t.Fatalf("started session %+v", started)
	}
	transfer := fmt.Sprintf("/api/libraries/%d/external-libraries/session/%s/transfer", lib.ID, started.Session.SessionID)

	refusedInBothLanguages(t, admin.refused(http.MethodPost, transfer, map[string][]int64{"series_ids": {series.ID}}, http.StatusConflict, "external_session_not_ready"))
	refusedInBothLanguages(t, admin.refused(http.MethodPost, transfer, map[string][]int64{"series_ids": {}}, http.StatusBadRequest, "external_series_required"))
	tooMany := make([]int64, maxExternalTransferSeries+1)
	answer := admin.refused(http.MethodPost, transfer, map[string][]int64{"series_ids": tooMany}, http.StatusBadRequest, "external_too_many_series")
	refusedInBothLanguages(t, answer)
	if !strings.Contains(answer.EN, fmt.Sprint(maxExternalTransferSeries)) {
		t.Fatalf("the limit is not named: %q", answer.EN)
	}
}

func TestExternalSessionRoutesAnswerAnUnavailableLibraryAndAreNotCached(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Owner", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	var started ExternalSessionStart
	admin.call(http.MethodPost, fmt.Sprintf("/api/libraries/%d/external-libraries/session", lib.ID), map[string]string{"external_path": t.TempDir()}, http.StatusAccepted, &started)
	session := fmt.Sprintf("/api/libraries/%d/external-libraries/session/%s", lib.ID, started.Session.SessionID)

	resp, _ := admin.do(http.MethodGet, session, "", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("session read: %d cache %q", resp.StatusCode, resp.Header.Get("Cache-Control"))
	}

	// Creating the session started the scan comparing it, and a running scan holds the library: wait
	// for that run to end before taking the library exclusively.
	scans, err := c.taskEngine.listRunSnapshots(t.Context(), taskFilters{Type: "scan_external_library", Scope: taskScopeLibrary, ScopeID: &lib.ID})
	if err != nil || len(scans) != 1 {
		t.Fatalf("session scans %+v %v", scans, err)
	}
	if err := c.taskEngine.awaitRunOutcome(t.Context(), scans[0].RunID); err != nil {
		t.Fatalf("session scan: %v", err)
	}
	release, err := c.taskEngine.engine.AcquireLibraryExclusive(context.Background(), lib.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	answer := admin.refused(http.MethodGet, session+"/series", nil, http.StatusServiceUnavailable, "library_unavailable")
	if conflicts, isList := answer.Body["conflicts"].([]any); !isList || len(conflicts) != 0 || answer.Header.Get("Retry-After") != "1" || answer.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("unavailable library answered %+v %v", answer.Body, answer.Header)
	}
}
