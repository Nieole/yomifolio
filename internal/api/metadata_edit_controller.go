package api

import (
	"errors"
	"math"
	"net/http"

	"yomifolio/internal/application"
	"yomifolio/internal/database"
	"yomifolio/internal/seriesmeta"
)

type UpdateAuthorRequest = seriesmeta.Author

type UpdateLinkRequest = seriesmeta.Link

// UpdateSeriesRequest is the metadata editor's whole form. A scalar left out is saved empty; a list
// left out stays as it is, and an empty list clears it.
type UpdateSeriesRequest struct {
	Title        string                `json:"title"`
	Summary      string                `json:"summary"`
	Publisher    string                `json:"publisher"`
	Status       string                `json:"status"`
	Rating       float64               `json:"rating"`
	Language     string                `json:"language"`
	LockedFields string                `json:"locked_fields"`
	Tags         []string              `json:"tags,omitempty"`
	Authors      []UpdateAuthorRequest `json:"authors,omitempty"`
	Links        []UpdateLinkRequest   `json:"links,omitempty"`
	// ExpectedVersion 是用户开始编辑时手里那份元数据的版本（见 seriesmeta.Version）。
	// 服务端此刻的版本与它不符，说明编辑期间有别的途径写过这个系列，保存被拒而不是照写不误——
	// 这份请求是「先清空再重建」的全量替换，照写会把别人新加的标签、作者、链接整批抹掉。
	//
	// 它是三态的，所以用指针：字段缺席表示调用方明示不参与并发控制（脚本、旧客户端），
	// 服务端不做检查，行为与从前一致；带了字段就必须带真版本，空串一律 400。空串只会来自
	// 「本该带版本却没拿到」的调用方，放行等于把防护栏静默关掉，用户还以为自己受着保护。
	ExpectedVersion *string `json:"expected_version"`
}

// BulkEditSeriesRequest 批量增量编辑多个系列的元数据；未提供的字段（nil/空）不改。
type BulkEditSeriesRequest struct {
	SeriesIDs  []int64  `json:"series_ids"`
	AddTags    []string `json:"add_tags"`
	RemoveTags []string `json:"remove_tags"`
	Status     *string  `json:"status"`
	Publisher  *string  `json:"publisher"`
}

// SeriesMetadataConflict is the version a stale metadata save was refused against: the editor keeps
// its input and saves again with this version to have its way.
type SeriesMetadataConflict struct {
	CurrentVersion string `json:"current_version"`
}

// seriesMetadataChanged is a save refused because the series' metadata moved past the version the
// editor started from (seriesmeta.ErrConflict).
type seriesMetadataChanged struct{ current string }

func (e *seriesMetadataChanged) Error() string { return seriesmeta.ErrConflict.Error() }
func (e *seriesMetadataChanged) Unwrap() error { return seriesmeta.ErrConflict }

// updateSeriesInfo saves the metadata editor's whole form and answers the saved series, refreshing
// the catalogue of that series and its library. The form replaces tags, authors and links wholesale,
// so a save carrying an expected_version the series has moved past is refused rather than wiping
// what another writer added.
func (c *organizationHTTP) updateSeriesInfo(r *http.Request, req UpdateSeriesRequest) (SeriesView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesView{}, err
	}
	result, err := c.metadata.Save(r.Context(), seriesID, seriesmeta.ManualInput{
		Title: req.Title, Summary: req.Summary, Publisher: req.Publisher,
		Status: req.Status, Rating: req.Rating, Language: req.Language,
		LockedFields: req.LockedFields, Tags: req.Tags, Authors: req.Authors,
		Links: req.Links, ExpectedVersion: req.ExpectedVersion,
	})
	switch {
	case errors.Is(err, seriesmeta.ErrConflict):
		return SeriesView{}, &seriesMetadataChanged{current: result.CurrentVersion}
	case err != nil:
		_, err = seriesFound(database.Series{}, err)
		return SeriesView{}, err
	}
	c.publish(application.Refresh{LibraryID: result.Series.LibraryID, SeriesID: result.Series.ID, Areas: catalogueChanged})
	return seriesViewOf(result.Series), nil
}

// bulkEditSeries edits the selection in one transaction; a failure commits nothing. A committed edit
// refreshes the catalogue of every library holding a selected series.
func (c *organizationHTTP) bulkEditSeries(r *http.Request, in BulkEditSeriesRequest) (SeriesSelectionEdit, error) {
	result, err := c.selection.Edit(r.Context(), in.SeriesIDs, seriesmeta.SelectionInput{
		AddTags: in.AddTags, RemoveTags: in.RemoveTags, Status: in.Status, Publisher: in.Publisher,
	})
	if err != nil {
		return SeriesSelectionEdit{}, err
	}
	refreshLibraries(c.publish, result.LibraryIDs, catalogueChanged)
	return seriesSelectionEdit(result), nil
}

type SeriesMaintenanceRequest struct {
	SeriesIDs  []int64  `json:"series_ids"`
	AddTags    []string `json:"add_tags"`
	RemoveTags []string `json:"remove_tags"`
	Status     *string  `json:"status"`
	Publisher  *string  `json:"publisher"`
	Execute    bool     `json:"execute"`
}
type MaintenanceTarget struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	LibraryID int64  `json:"library_id"`
}
type SeriesMaintenanceResult struct {
	Targets       []MaintenanceTarget `json:"targets"`
	Saved         []int64             `json:"saved"`
	Failed        []int64             `json:"failed"`
	Skipped       []int64             `json:"skipped"`
	RefreshFailed []int64             `json:"refresh_failed"`
}

func (c *organizationHTTP) maintainSelection(r *http.Request, in SeriesMaintenanceRequest) (SeriesMaintenanceResult, error) {
	lib, err := requiredQueryInt(r, "libraryId", 0, math.MaxInt64)
	if err != nil {
		return SeriesMaintenanceResult{}, err
	}
	result, err := c.selection.Maintain(r.Context(), lib, in.SeriesIDs, seriesmeta.SelectionInput{AddTags: in.AddTags, RemoveTags: in.RemoveTags, Publisher: in.Publisher, Status: in.Status}, in.Execute)
	if err != nil {
		return SeriesMaintenanceResult{}, err
	}
	refreshLibraries(c.publish, result.LibraryIDs, catalogueChanged)
	out := SeriesMaintenanceResult{Targets: []MaintenanceTarget{}, Saved: result.Saved, Failed: result.Failed, Skipped: result.Skipped, RefreshFailed: result.RefreshFailed}
	for _, row := range result.Targets {
		out.Targets = append(out.Targets, MaintenanceTarget{ID: row.ID, Name: row.Name, LibraryID: row.LibraryID})
	}
	return out, nil
}
