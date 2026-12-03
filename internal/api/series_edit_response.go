package api

import "yomifolio/internal/application/seriesediting"

// SeriesSelectionEdit is what a selection edit committed. The whole selection commits or none of it
// does; updated counts the requested IDs, committed_series_ids the series that exist among them, and
// refresh_failed_series_ids those whose statistics did not refresh after the commit (their metadata
// is saved all the same).
type SeriesSelectionEdit struct {
	Updated          int     `json:"updated"`
	Committed        bool    `json:"committed"`
	SeriesIDs        []int64 `json:"committed_series_ids"`
	RefreshFailedIDs []int64 `json:"refresh_failed_series_ids"`
}

func seriesSelectionEdit(result seriesediting.SelectionResult) SeriesSelectionEdit {
	return SeriesSelectionEdit{Updated: result.Updated, Committed: result.Committed, SeriesIDs: result.SeriesIDs, RefreshFailedIDs: result.RefreshFailedIDs}
}
