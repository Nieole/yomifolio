package api

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"yomifolio/internal/application/diskjobs"
	"yomifolio/internal/external"

	"github.com/go-chi/chi/v5"
)

// mountExternalLibraries mounts the external library sessions of a library: comparing a directory
// outside every library with it, the coverage of its series, and copying the missing books there.
// Starting a scan or a transfer answers 202; the session answers are not cached.
func (c *diskHTTP) mountExternalLibraries(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(noStore)
		jsonBodyRoute(r, http.MethodPost, "/libraries/{libraryId}/external-libraries/session", http.StatusAccepted, externalRefusals, c.createExternalLibrarySession)
		jsonRoute(r, http.MethodGet, "/libraries/{libraryId}/external-libraries/session/{sessionId}", http.StatusOK, externalRefusals, c.getExternalLibrarySession)
		jsonRoute(r, http.MethodGet, "/libraries/{libraryId}/external-libraries/session/{sessionId}/series", http.StatusOK, externalRefusals, c.getExternalLibrarySeries)
		jsonBodyRoute(r, http.MethodPost, "/libraries/{libraryId}/external-libraries/session/{sessionId}/transfer", http.StatusAccepted, externalRefusals, c.transferToExternalLibrary)
	})
}

// ExternalSession is an external library session: the directory compared with the library, and how
// far scanning it has matched the library's books.
type ExternalSession external.SessionSnapshot

// ExternalSeriesCoverage is how much of one series of the library the external library holds.
type ExternalSeriesCoverage external.SeriesCoverage

// ExternalSessionInput is the directory, outside every library, to compare with the library; with
// ignore_extension a book matches a file of the same name in any format.
type ExternalSessionInput struct {
	ExternalPath    string `json:"external_path"`
	IgnoreExtension bool   `json:"ignore_extension"`
}

// ExternalSessionStart answers a started session: the session, and the key of the run scanning it.
type ExternalSessionStart struct {
	Session ExternalSession `json:"session"`
	TaskKey string          `json:"task_key"`
}

// ExternalTransferInput names the series whose missing books to copy into the external library.
type ExternalTransferInput struct {
	SeriesIDs []int64 `json:"series_ids"`
}

// ExternalTransferOutcome says whether a transfer queued a run copying the missing books, or found
// every book of the series already in the external library.
type ExternalTransferOutcome string

const (
	ExternalTransferQueued         ExternalTransferOutcome = "queued"
	ExternalTransferAlreadyPresent ExternalTransferOutcome = "already_present"
)

// ExternalTransferStart answers a transfer: its outcome and counts, and the key of the run copying the
// missing books (absent when none were missing).
type ExternalTransferStart struct {
	Outcome       ExternalTransferOutcome `json:"outcome"`
	SeriesCount   int                     `json:"series_count"`
	MissingBooks  int                     `json:"missing_books"`
	ExistingBooks int                     `json:"existing_books"`
	TaskKey       string                  `json:"task_key,omitempty"`
}

func (c *diskHTTP) createExternalLibrarySession(r *http.Request, in ExternalSessionInput) (ExternalSessionStart, error) {
	libraryID, err := parseID(r, "libraryId")
	if err != nil {
		return ExternalSessionStart{}, err
	}
	release, err := c.engine.AcquireLibraryRead(libraryID)
	if err != nil {
		return ExternalSessionStart{}, err
	}
	defer release()
	path := strings.TrimSpace(in.ExternalPath)
	if path == "" {
		return ExternalSessionStart{}, errExternalPathRequired
	}
	launch, err := c.diskJobs.CreateExternalSession(r.Context(), libraryID, path, in.IgnoreExtension)
	if err != nil {
		return ExternalSessionStart{}, taskLaunchError(err)
	}
	return ExternalSessionStart{Session: ExternalSession(launch.Session), TaskKey: diskjobs.ExternalScanKey(libraryID, launch.Session.SessionID)}, nil
}

func (c *diskHTTP) getExternalLibrarySession(r *http.Request) (ExternalSession, error) {
	libraryID, err := parseID(r, "libraryId")
	if err != nil {
		return ExternalSession{}, err
	}
	session, err := c.external.GetSession(libraryID, chi.URLParam(r, "sessionId"))
	return ExternalSession(session), err
}

func (c *diskHTTP) getExternalLibrarySeries(r *http.Request) ([]ExternalSeriesCoverage, error) {
	libraryID, err := parseID(r, "libraryId")
	if err != nil {
		return nil, err
	}
	release, err := c.engine.AcquireLibraryRead(libraryID)
	if err != nil {
		return nil, err
	}
	defer release()
	ids, err := externalSeriesIDs(r.URL.Query().Get("ids"))
	if err != nil {
		return nil, err
	}
	items, err := c.external.GetSeriesCoverage(libraryID, chi.URLParam(r, "sessionId"), ids)
	if err != nil {
		return nil, err
	}
	coverage := make([]ExternalSeriesCoverage, 0, len(items))
	for _, item := range items {
		coverage = append(coverage, ExternalSeriesCoverage(item))
	}
	return coverage, nil
}

// externalSeriesIDs reads the comma-separated series IDs of a coverage query; none asks for every
// series of the session.
func externalSeriesIDs(raw string) ([]int64, error) {
	ids := make([]int64, 0)
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		id, err := strconv.ParseInt(part, 10, 64)
		if err != nil || id <= 0 {
			return nil, fmt.Errorf("%w: ids %q", errInvalidQuery, raw)
		}
		ids = append(ids, id)
	}
	return ids, nil
}

func (c *diskHTTP) transferToExternalLibrary(r *http.Request, in ExternalTransferInput) (ExternalTransferStart, error) {
	libraryID, err := parseID(r, "libraryId")
	if err != nil {
		return ExternalTransferStart{}, err
	}
	release, err := c.engine.AcquireLibraryRead(libraryID)
	if err != nil {
		return ExternalTransferStart{}, err
	}
	defer release()
	switch {
	case len(in.SeriesIDs) == 0:
		return ExternalTransferStart{}, errExternalSeriesRequired
	// 传输会把系列展开为书，少量系列 id 也可能涉及大量读盘与复制。
	case len(in.SeriesIDs) > maxExternalTransferSeries:
		return ExternalTransferStart{}, errExternalTooManySeries
	}
	sessionID := chi.URLParam(r, "sessionId")
	launch, err := c.diskJobs.TransferExternal(r.Context(), libraryID, sessionID, in.SeriesIDs)
	if err != nil {
		return ExternalTransferStart{}, taskLaunchError(err)
	}
	plan := launch.Plan
	start := ExternalTransferStart{Outcome: ExternalTransferAlreadyPresent, SeriesCount: plan.SeriesCount, MissingBooks: plan.MissingBooks, ExistingBooks: plan.ExistingBooks}
	if plan.MissingBooks > 0 {
		start.Outcome, start.TaskKey = ExternalTransferQueued, diskjobs.ExternalTransferKey(libraryID, sessionID)
	}
	return start, nil
}
