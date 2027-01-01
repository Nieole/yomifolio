package api

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application/libraries"
	"yomifolio/internal/database"
	"yomifolio/internal/scanner"
	"yomifolio/internal/task"
)

// mountLibraries serves library administration: the list every signed-in reader sees, and the
// administrator's saves, deletions, scans and cleanups.
func (c *libraryHTTP) mountLibraries(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/libraries", http.StatusOK, libraryRefusals, c.listLibraries)
	jsonBodyRoute(r, http.MethodPut, "/preferences/libraries", http.StatusOK, libraryRefusals, c.saveLibraryOrder)
	jsonRoute(r, http.MethodGet, "/preferences/home", http.StatusOK, libraryRefusals, c.homePreferences)
	jsonBodyRoute(r, http.MethodPut, "/preferences/home", http.StatusOK, libraryRefusals, c.saveHomePreferences)
	jsonBodyRoute(r, http.MethodPost, "/libraries", http.StatusCreated, libraryRefusals, c.createLibrary)
	jsonBodyRoute(r, http.MethodPost, "/libraries/preview", http.StatusOK, libraryPreviewRefusals, c.previewLibrary)
	jsonBodyRoute(r, http.MethodPut, "/libraries/{libraryId}", http.StatusOK, libraryRefusals, c.updateLibrary)
	jsonRoute(r, http.MethodGet, "/libraries/{libraryId}/removal-impact", http.StatusOK, libraryRefusals, c.removalImpact)
	jsonRoute(r, http.MethodDelete, "/libraries/{libraryId}", http.StatusOK, libraryDeleteRefusals, c.deleteLibrary)
	jsonRoute(r, http.MethodPost, "/libraries/{libraryId}/scan", http.StatusAccepted, libraryRefusals, c.scanLibrary)
	jsonRoute(r, http.MethodPost, "/libraries/{libraryId}/cleanup", http.StatusAccepted, libraryRefusals, c.cleanupLibrary)
}

// LibrarySettings are a library's own settings, as the administrator saves them.
type LibrarySettings struct {
	ID                  int64      `json:"id"`
	Name                string     `json:"name"`
	Path                string     `json:"path"`
	ScanMode            string     `json:"scan_mode"`
	KOReaderSyncEnabled bool       `json:"koreader_sync_enabled"`
	ScanInterval        int64      `json:"scan_interval"`
	ScanFormats         string     `json:"scan_formats"`
	CreatedAt           *time.Time `json:"created_at"`
}

func librarySettings(lib database.Library) LibrarySettings {
	settings := LibrarySettings{ID: lib.ID, Name: lib.Name, Path: lib.Path, ScanMode: lib.ScanMode, KOReaderSyncEnabled: lib.KoreaderSyncEnabled, ScanInterval: lib.ScanInterval, ScanFormats: lib.ScanFormats}
	if lib.CreatedAt.Valid {
		settings.CreatedAt = &lib.CreatedAt.Time
	}
	return settings
}

// LibraryView is a listed library: its settings, personal pin and relocation protection.
type LibraryView struct {
	Pinned bool `json:"pinned"`
	LibrarySettings
	RelocationProtected bool `json:"relocation_protected"`
}

func (c *libraryHTTP) listLibraries(r *http.Request) ([]LibraryView, error) {
	ctx := r.Context()
	libs, err := c.store.ListLibraries(ctx)
	if err != nil {
		return nil, err
	}
	ranks, err := c.orderLibraries(r, libs)
	if err != nil {
		return nil, err
	}
	views := make([]LibraryView, 0, len(libs))
	for _, lib := range libs {
		protection, err := c.store.LibraryRelocationProtection(ctx, lib.ID)
		if err != nil {
			return nil, err
		}
		views = append(views, LibraryView{Pinned: ranks[lib.ID].Pinned, LibrarySettings: librarySettings(lib), RelocationProtected: protection != nil})
	}
	return views, nil
}

// deleteLibrary deletes a library as mm-adr-0013 lays out. Whether it is deleted or kept, the answer
// carries the deletion's facts: runs whose cancellation was requested, runs that exited, and what still
// holds the library.
func (c *libraryHTTP) deleteLibrary(r *http.Request) (LibraryDeletion, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return LibraryDeletion{}, err
	}
	result, err := c.libraryManagement.Delete(r.Context(), id)
	deletion := LibraryDeletion(result)
	if err != nil {
		slog.WarnContext(r.Context(), "library not deleted", "library_id", id, "err", err)
		return deletion, &libraryNotDeleted{result: deletion, err: err}
	}
	return deletion, nil
}

// LibraryDeletion is what a library deletion did, whether it deleted the library or kept it.
type LibraryDeletion libraries.DeleteResult

// LibrarySaveResult is a saved library's settings and what saving set going: file watching, the
// first scan of a new library, and the browsers' refresh.
type LibrarySaveResult struct {
	LibrarySettings
	Saved            bool                         `json:"saved"`
	Watching         string                       `json:"watching"`
	InitialScan      *libraries.InitialScanResult `json:"initial_scan,omitempty"`
	RefreshRequested bool                         `json:"refresh_requested"`
	Warnings         []string                     `json:"warnings"`
}

func librarySaveResult(result libraries.SaveResult) LibrarySaveResult {
	return LibrarySaveResult{LibrarySettings: librarySettings(result.Library), Saved: result.Saved, Watching: result.Watching, InitialScan: result.InitialScan, RefreshRequested: result.RefreshRequested, Warnings: result.Warnings}
}

// LibraryInput is the settings the administrator saves a library with. An omitted KOReader sync is on
// for a new library and unchanged for an existing one.
type LibraryInput struct {
	Name                string `json:"name"`
	Path                string `json:"path"`
	ScanMode            string `json:"scan_mode"`
	KOReaderSyncEnabled *bool  `json:"koreader_sync_enabled,omitempty"`
	ScanInterval        int64  `json:"scan_interval"`
	ScanFormats         string `json:"scan_formats"`
}

func (c *libraryHTTP) createLibrary(r *http.Request, in LibraryInput) (LibrarySaveResult, error) {
	result, err := c.libraryManagement.Create(r.Context(), libraries.CreateInput(in))
	if err != nil {
		return LibrarySaveResult{}, err
	}
	return librarySaveResult(result), nil
}

func (c *libraryHTTP) updateLibrary(r *http.Request, in LibraryInput) (LibrarySaveResult, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return LibrarySaveResult{}, err
	}
	result, err := c.libraryManagement.Update(r.Context(), id, libraries.UpdateInput(in))
	if err != nil {
		return LibrarySaveResult{}, err
	}
	return librarySaveResult(result), nil
}

// launchLibraryScanTask adapts legacy callers to the application scan use case.
func (c *libraryHTTP) launchLibraryScanTask(lib database.Library, force bool, trigger task.Trigger) error {
	_, err := c.startLibraryScanRun(lib, force, trigger)
	return err
}

// startLibraryScanRun preserves the application launch result for the HTTP adapter.
func (c *libraryHTTP) startLibraryScanRun(lib database.Library, force bool, trigger task.Trigger) (task.Launched, error) {
	launched, err := c.scans.ScanLibrary(lib, force, trigger)
	return launched, taskLaunchError(err)
}

// scanCoalescedNoticeCode 交出这次资料库扫描发起该回给用户的那句话的 i18n **文案码**，
// 空串表示没有话要回、照常答「已发起」。
//
// 三个条件缺一不可，而**发起方**是最容易漏掉的那一个：守护扫描与监听扫描同样会被**合并**，
// 但它们没有人在等一句回话——守护 tick 什么都不做，监听器按既有的约定出口重新排期
// （见 application.Runs.AwaitWatched）。不带**强制**的手动发起也不回：并进的那条跑的正是同一件事，
// 用户要的东西已经排在那里了；只有强制那一次是「跑的和我要的不是一回事」。
func scanCoalescedNoticeCode(launched task.Launched, force bool, trigger task.Trigger) string {
	if !launched.Coalesced || !force || trigger != task.TriggerManual {
		return ""
	}
	return "library.scan.force_coalesced"
}

// LibraryRunOutcome says whether starting a library run queued a new run or merged into the one
// already queued for the same work.
type LibraryRunOutcome string

const (
	LibraryRunStarted   LibraryRunOutcome = "started"
	LibraryRunCoalesced LibraryRunOutcome = "coalesced"
)

// LibraryRunStart answers a library or series scan, or a cleanup, the administrator started: the run
// that does the work, which is the queued one when this start merged into it.
type LibraryRunStart struct {
	RunID   int64             `json:"run_id"`
	Outcome LibraryRunOutcome `json:"outcome"`
	// Message, in the interface language, says why the run is not what was asked for; see
	// scanCoalescedNoticeCode for the one start that has one.
	Message string `json:"message,omitempty"`
}

func libraryRunStart(launched task.Launched) LibraryRunStart {
	start := LibraryRunStart{RunID: launched.Run.ID, Outcome: LibraryRunStarted}
	if launched.Coalesced {
		start.Outcome = LibraryRunCoalesced
	}
	return start
}

// scanLibrary 是手动扫描端点。它走 startLibraryScanRun 而不是那层薄壳，因为这里有人在等答案。
//
// 这个库已经排着一条扫描时，本次发起被**合并**进那一条：本次的声明与任务体一起作废，跑的是
// 先排上那份。带着**强制**来的用户因此什么都没得到——他要的重扫并没有发生，而排在前面那条
// 不是强制的。这一种回一句说明，其余只回运行与结果。
//
// 合并的语义在这里一个字不改：不顶替排队那条的声明、不新建第二条运行、不把**强制**立成**变体**。
// 变了的只有这次发起交回给用户的那句话。
func (c *libraryHTTP) scanLibrary(r *http.Request) (LibraryRunStart, error) {
	libID, err := parseID(r, "libraryId")
	if err != nil {
		return LibraryRunStart{}, err
	}
	isForce, err := parseQueryBool(r, "force")
	if err != nil {
		return LibraryRunStart{}, err
	}
	lib, err := database.LibraryFound(c.store.GetLibrary(r.Context(), libID))
	if err != nil {
		return LibraryRunStart{}, err
	}
	launched, err := c.startLibraryScanRun(lib, isForce, task.TriggerManual)
	if err != nil {
		return LibraryRunStart{}, err
	}
	start := libraryRunStart(launched)
	if code := scanCoalescedNoticeCode(launched, isForce, task.TriggerManual); code != "" {
		start.Message = apiText(requestLocale(r), code)
	}
	return start, nil
}

// launchSeriesScanTask adapts legacy series inputs to the application use case.
func (c *libraryHTTP) launchSeriesScanTask(seriesID int64, force bool, trigger task.Trigger) (task.Launched, error) {
	launched, err := c.scans.ScanSeries(seriesID, force, trigger)
	return launched, taskLaunchError(err)
}

// mountSeriesScan serves rescanning one series inside the shared /api/series subrouter.
func (c *libraryHTTP) mountSeriesScan(r chi.Router) {
	jsonRoute(r, http.MethodPost, "/{seriesId}/rescan", http.StatusAccepted, libraryRefusals, c.scanSeries)
}

// scanSeries starts rescanning one series, force rereading books whose files look unchanged.
func (c *libraryHTTP) scanSeries(r *http.Request) (LibraryRunStart, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return LibraryRunStart{}, err
	}
	force, err := parseQueryBool(r, "force")
	if err != nil {
		return LibraryRunStart{}, err
	}
	launched, err := c.launchSeriesScanTask(seriesID, force, task.TriggerManual)
	if err != nil {
		return LibraryRunStart{}, err
	}
	return libraryRunStart(launched), nil
}

// startCleanupLibraryRun exposes the shared cleanup launch result.
func (c *libraryHTTP) startCleanupLibraryRun(libraryID int64, trigger task.Trigger) (task.Launched, error) {
	launched, err := c.scans.CleanupLibrary(libraryID, trigger)
	return launched, taskLaunchError(err)
}

// runWatchedLibraryScan is the lifecycle-owned filesystem watcher scan adapter.
func (c *libraryHTTP) runWatchedLibraryScan(ctx context.Context, libraryID int64) error {
	return c.scans.WatchLibrary(ctx, libraryID)
}

func (c *libraryHTTP) runWatchedLibraryCleanup(ctx context.Context, libraryID int64) error {
	return c.scans.WatchCleanup(ctx, libraryID)
}

func (c *libraryHTTP) cleanupLibrary(r *http.Request) (LibraryRunStart, error) {
	libraryID, err := parseID(r, "libraryId")
	if err != nil {
		return LibraryRunStart{}, err
	}
	launched, err := c.startCleanupLibraryRun(libraryID, task.TriggerManual)
	if err != nil {
		return LibraryRunStart{}, err
	}
	return libraryRunStart(launched), nil
}

// LibraryPreviewInput selects the proposed root and archive extensions.
type LibraryPreviewInput struct {
	Path        string `json:"path"`
	ScanFormats string `json:"scan_formats"`
}

// LibraryPreview describes directory assignments in scanner discovery order.
type LibraryPreview scanner.PreviewResult

func (c *libraryHTTP) previewLibrary(r *http.Request, in LibraryPreviewInput) (LibraryPreview, error) {
	result, err := scanner.Preview(r.Context(), in.Path, in.ScanFormats)
	if r.Context().Err() != nil {
		return LibraryPreview{}, r.Context().Err()
	}
	if err != nil {
		return LibraryPreview{}, &libraries.ValidationError{Issues: []libraries.ValidationIssue{{Field: "path", Code: "library.validation.path_missing"}}}
	}
	return LibraryPreview(result), nil
}

// LibraryRemovalImpact is the current scope of a library removal, without reader identities.
type LibraryRemovalImpact struct {
	LibraryID           int64  `json:"library_id"`
	Name                string `json:"name"`
	Path                string `json:"path"`
	RelocationProtected bool   `json:"relocation_protected"`
	Series              int64  `json:"series"`
	Books               int64  `json:"books"`
	CustomFields        int64  `json:"custom_fields"`
	Progress            int64  `json:"progress"`
}

func (c *libraryHTTP) removalImpact(r *http.Request) (LibraryRemovalImpact, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return LibraryRemovalImpact{}, err
	}
	row, err := c.store.LibraryRemovalImpact(r.Context(), id)
	if err != nil {
		return LibraryRemovalImpact{}, err
	}
	return LibraryRemovalImpact{LibraryID: row.ID, Name: row.Name, Path: row.Path, RelocationProtected: row.Protected, Series: row.Series, Books: row.Books, CustomFields: row.CustomFields, Progress: row.Progress}, nil
}
