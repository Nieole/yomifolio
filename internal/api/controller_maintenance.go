package api

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/task"
)

// mountRebuilds serves the maintenance page's rebuilds. Each one but the series initials starts a
// run and answers 202; the run itself arrives in the task center. A rebuild that cannot start
// answers a shared refusal (the same run already going, a library under relocation protection).
func (c *maintenanceHTTP) mountRebuilds(r chi.Router) {
	jsonRoute(r, http.MethodPost, "/system/rebuild-index", http.StatusAccepted, nil, c.rebuildIndex)
	jsonRoute(r, http.MethodPost, "/system/rebuild-thumbnails", http.StatusAccepted, nil, c.rebuildThumbnails)
	jsonRoute(r, http.MethodPost, "/system/cleanup-thumbnails", http.StatusAccepted, nil, c.cleanupThumbnails)
	jsonRoute(r, http.MethodPost, "/system/rebuild-file-identities", http.StatusAccepted, nil, c.rebuildFileIdentities)
	jsonRoute(r, http.MethodPost, "/system/rebuild-initials", http.StatusOK, nil, c.rebuildInitials)
}

// MaintenanceNotice is what a maintenance action tells the page to show, in the request's interface
// language.
type MaintenanceNotice struct {
	Message string `json:"message"`
}

// maintenanceNotice answers the notice key once the action went through.
func maintenanceNotice(r *http.Request, err error, key string) (MaintenanceNotice, error) {
	if err != nil {
		return MaintenanceNotice{}, err
	}
	return MaintenanceNotice{Message: apiText(requestLocale(r), key)}, nil
}

func (c *maintenanceHTTP) rebuildIndex(r *http.Request) (MaintenanceNotice, error) {
	return maintenanceNotice(r, c.launchRebuildIndexTask(task.TriggerManual), "maintenance.search_index_rebuilt")
}

func (c *maintenanceHTTP) rebuildThumbnails(r *http.Request) (MaintenanceNotice, error) {
	return maintenanceNotice(r, c.launchRebuildThumbnailsTask(task.TriggerManual), "maintenance.thumbnails_rebuilding")
}

func (c *maintenanceHTTP) cleanupThumbnails(r *http.Request) (MaintenanceNotice, error) {
	return maintenanceNotice(r, c.launchCleanupThumbnailsTask(task.TriggerManual), "maintenance.cover_cleanup_started")
}

func (c *maintenanceHTTP) rebuildFileIdentities(r *http.Request) (MaintenanceNotice, error) {
	return maintenanceNotice(r, c.launchRebuildFileIdentitiesTask(task.TriggerManual), "maintenance.file_identity_rebuild_started")
}

// rebuildInitials backfills every series' initial letter within the request.
func (c *maintenanceHTTP) rebuildInitials(r *http.Request) (MaintenanceNotice, error) {
	return maintenanceNotice(r, c.initials.BackfillSeriesInitials(r.Context()), "maintenance.initials_rebuilt")
}
func (c *maintenanceHTTP) launchRebuildThumbnailsTask(trigger task.Trigger) error {
	return taskLaunchError(c.maintenance.RebuildThumbnails(trigger))
}

func (c *maintenanceHTTP) launchCleanupThumbnailsTask(trigger task.Trigger) error {
	return taskLaunchError(c.maintenance.CleanupThumbnails(trigger))
}

func (c *maintenanceHTTP) launchRebuildFileIdentitiesTask(trigger task.Trigger) error {
	return taskLaunchError(c.maintenance.RebuildFileIdentities(trigger))
}

func (c *maintenanceHTTP) launchLowPriorityBookHashBackfillTask(reason string, trigger task.Trigger) error {
	return taskLaunchError(c.maintenance.BackfillBookHashes(reason, trigger))
}

func (c *maintenanceHTTP) launchRebuildBookHashesTask(trigger task.Trigger) error {
	return taskLaunchError(c.maintenance.RebuildBookHashes(trigger))
}

func (c *maintenanceHTTP) launchReconcileKOReaderProgressTask(trigger task.Trigger) error {
	return taskLaunchError(c.maintenance.ReconcileKOReaderProgress(trigger))
}

func (c *maintenanceHTTP) launchRefreshKOReaderMatchingTask(trigger task.Trigger) error {
	return taskLaunchError(c.maintenance.RefreshKOReaderMatching(trigger))
}

func (c *maintenanceHTTP) launchRebuildIndexTask(trigger task.Trigger) error {
	_, err := c.maintenance.RebuildIndex(trigger)
	return taskLaunchError(err)
}
