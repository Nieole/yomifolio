package api

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strings"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application"
	"yomifolio/internal/booksort"
	"yomifolio/internal/database"
)

// maxSeriesPageLimit 是 /api/series/search 单页返回的硬上限，防止超大 limit 拉全库导致 OOM/超时。
const maxSeriesPageLimit = 200

// getRecentReadSeries 返回该资源库下含有书籍最新阅读记录的系列

// mountSeriesMaintenance serves opening a series' folder, saving its custom fields, and
// managing its book ordering inside the shared /api/series subrouter.
func (c *catalogMaintenanceHTTP) mountSeriesMaintenance(r chi.Router) {
	jsonRoute(r, http.MethodPost, "/{seriesId}/open-dir", http.StatusOK, seriesEditRefusals, c.openSeriesDirectory)
	jsonBodyRoute(r, http.MethodPut, "/{seriesId}/custom-fields", http.StatusOK, seriesEditRefusals, c.replaceSeriesCustomFields)
	jsonBodyRoute(r, http.MethodPut, "/{seriesId}/book-order/mode", http.StatusOK, seriesEditRefusals, c.updateSeriesBookSortMode)
	jsonBodyRoute(r, http.MethodPut, "/{seriesId}/book-order/manual", http.StatusOK, seriesEditRefusals, c.saveSeriesManualBookOrder)
	jsonBodyRoute(r, http.MethodPost, "/{seriesId}/book-order/reset", http.StatusOK, seriesEditRefusals, c.resetSeriesManualBookOrder, optionalBody)
}

// SeriesDirectory names the series whose folder the server opened.
type SeriesDirectory struct {
	SeriesID int64 `json:"series_id"`
}

// SeriesCustomFieldsRequest replaces a series' custom fields wholesale.
type SeriesCustomFieldsRequest struct {
	Fields []SeriesCustomFieldView `json:"fields"`
}

// SeriesBookSortModeRequest switches the persistent book ordering strategy of a series.
type SeriesBookSortModeRequest struct {
	Mode SeriesBookSortMode `json:"mode"`
}

// SeriesManualBookOrderRequest saves an explicit book sequence within one volume (or standalone
// when volume is empty) and activates manual book ordering on the series.
type SeriesManualBookOrderRequest struct {
	Volume  string  `json:"volume"`
	BookIDs []int64 `json:"book_ids"`
}

// SeriesBookOrderResetRequest clears saved manual book ordering for either one volume (when
// volume is provided; empty string targets standalone books) or the entire series (when volume is
// omitted), optionally switching to a target mode.
type SeriesBookOrderResetRequest struct {
	Volume *string             `json:"volume,omitempty"`
	Mode   *SeriesBookSortMode `json:"mode,omitempty"`
}

// SeriesBookOrderState reports a series' active book ordering mode after an order update.
type SeriesBookOrderState struct {
	SeriesID     int64              `json:"series_id"`
	BookSortMode SeriesBookSortMode `json:"book_sort_mode"`
}

// openSeriesDirectory opens the series' folder in the file manager of the machine the server runs on.
func (c *catalogMaintenanceHTTP) openSeriesDirectory(r *http.Request) (SeriesDirectory, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesDirectory{}, err
	}
	series, err := seriesFound(c.store.GetSeries(r.Context(), seriesID))
	if err != nil {
		return SeriesDirectory{}, err
	}
	release, err := c.engine.AcquireLibraryRead(series.LibraryID)
	if err != nil {
		return SeriesDirectory{}, err
	}
	defer release()
	// The series may have moved while the library was closed to reads.
	series, err = seriesFound(c.store.GetSeries(r.Context(), seriesID))
	if err != nil {
		return SeriesDirectory{}, err
	}
	path := strings.TrimSpace(series.Path)
	if info, statErr := os.Stat(path); path == "" || statErr != nil || !info.IsDir() {
		return SeriesDirectory{}, fmt.Errorf("%w: %q", errSeriesDirectoryMissing, path)
	}
	opener := c.openPath
	if opener == nil {
		opener = openPathInDefaultFileManager
	}
	if err := opener(path); err != nil {
		slog.ErrorContext(r.Context(), "open series directory failed", "series_id", seriesID, "path", path, "error", err)
		return SeriesDirectory{}, fmt.Errorf("%w: %w", errSeriesDirectoryOpenFailed, err)
	}
	return SeriesDirectory{SeriesID: seriesID}, nil
}

// replaceSeriesCustomFields 整体替换某系列的自定义字段，答复留下来的字段：键去掉首尾空白，空键与重复键不留。
func (c *catalogMaintenanceHTTP) replaceSeriesCustomFields(r *http.Request, req SeriesCustomFieldsRequest) ([]SeriesCustomFieldView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return nil, err
	}
	if _, err := seriesFound(c.store.GetSeries(r.Context(), seriesID)); err != nil {
		return nil, err
	}
	fields := make([]database.SeriesCustomField, len(req.Fields))
	for i, field := range req.Fields {
		fields[i] = database.SeriesCustomField{Key: field.Key, Value: field.Value}
	}
	if err := c.store.ReplaceSeriesCustomFields(r.Context(), seriesID, fields); err != nil {
		return nil, err
	}
	kept, err := c.store.ListSeriesCustomFields(r.Context(), seriesID)
	out := make([]SeriesCustomFieldView, len(kept))
	for i, field := range kept {
		out[i] = SeriesCustomFieldView{Key: field.Key, Value: field.Value}
	}
	return out, err
}

// updateSeriesBookSortMode switches a series' persistent book ordering strategy and recomputes
// its materialized canonical order and cached cover statistics inside one transaction.
func (c *catalogMaintenanceHTTP) updateSeriesBookSortMode(r *http.Request, req SeriesBookSortModeRequest) (SeriesBookOrderState, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesBookOrderState{}, err
	}
	mode, ok := booksort.ParseMode(strings.TrimSpace(string(req.Mode)))
	if !ok {
		return SeriesBookOrderState{}, errInvalidBookSortMode
	}
	series, err := seriesFound(c.store.UpdateSeriesBookSortMode(r.Context(), seriesID, mode))
	if err != nil {
		if errors.Is(err, database.ErrInvalidBookSortMode) {
			return SeriesBookOrderState{}, errInvalidBookSortMode
		}
		return SeriesBookOrderState{}, err
	}
	if c.publish != nil {
		c.publish(application.Refresh{LibraryID: series.LibraryID, SeriesID: seriesID, Areas: catalogueChanged})
	}
	return SeriesBookOrderState{
		SeriesID:     seriesID,
		BookSortMode: SeriesBookSortMode(mode),
	}, nil
}

// saveSeriesManualBookOrder saves a manual book ordering sequence for one volume (or standalone)
// of a series, switches the series to manual mode, and refreshes canonical_order and series_stats.
func (c *catalogMaintenanceHTTP) saveSeriesManualBookOrder(r *http.Request, req SeriesManualBookOrderRequest) (SeriesBookOrderState, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesBookOrderState{}, err
	}
	series, err := seriesFound(c.store.SaveSeriesManualBookOrder(r.Context(), seriesID, req.Volume, req.BookIDs))
	if err != nil {
		return SeriesBookOrderState{}, err
	}
	if c.publish != nil {
		c.publish(application.Refresh{LibraryID: series.LibraryID, SeriesID: seriesID, Areas: catalogueChanged})
	}
	return SeriesBookOrderState{
		SeriesID:     seriesID,
		BookSortMode: SeriesBookSortMode(booksort.NormalizeMode(series.BookSortMode)),
	}, nil
}

// resetSeriesManualBookOrder clears saved manual book ordering for one volume or the whole series,
// optionally switching the series mode, and refreshes canonical_order and series_stats.
func (c *catalogMaintenanceHTTP) resetSeriesManualBookOrder(r *http.Request, req SeriesBookOrderResetRequest) (SeriesBookOrderState, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesBookOrderState{}, err
	}
	var modePtr *booksort.Mode
	if req.Mode != nil {
		parsed, ok := booksort.ParseMode(strings.TrimSpace(string(*req.Mode)))
		if !ok {
			return SeriesBookOrderState{}, errInvalidBookSortMode
		}
		modePtr = &parsed
	}
	series, err := seriesFound(c.store.ResetSeriesManualBookOrder(r.Context(), seriesID, req.Volume, modePtr))
	if err != nil {
		if errors.Is(err, database.ErrInvalidBookSortMode) {
			return SeriesBookOrderState{}, errInvalidBookSortMode
		}
		return SeriesBookOrderState{}, err
	}
	if c.publish != nil {
		c.publish(application.Refresh{LibraryID: series.LibraryID, SeriesID: seriesID, Areas: catalogueChanged})
	}
	return SeriesBookOrderState{
		SeriesID:     seriesID,
		BookSortMode: SeriesBookSortMode(booksort.NormalizeMode(series.BookSortMode)),
	}, nil
}

// mountTagEdits serves renaming, merging and deleting tags inside the shared /api/tags subrouter.
func (c *catalogMaintenanceHTTP) mountTagEdits(r chi.Router) {
	jsonBodyRoute(r, http.MethodPatch, "/{tagId}", http.StatusOK, seriesEditRefusals, c.renameTag)
	jsonBodyRoute(r, http.MethodPost, "/{tagId}/merge", http.StatusOK, seriesEditRefusals, c.mergeTag)
	jsonRoute(r, http.MethodDelete, "/{tagId}", http.StatusOK, seriesEditRefusals, c.deleteTag)
}

// TagRenameRequest names a tag anew; the name is trimmed.
type TagRenameRequest struct {
	Name string `json:"name"`
}

// TagMergeRequest names the tag the path's tag merges into.
type TagMergeRequest struct {
	TargetID int64 `json:"target_id"`
}

// TagMerge is a tag merged into another: the target carries the source's series, and the source is
// gone.
type TagMerge struct {
	SourceID int64 `json:"source_id"`
	TargetID int64 `json:"target_id"`
}

// TagRef names the tag a deletion removed.
type TagRef struct {
	ID int64 `json:"id"`
}

// errTagNameRequired is a tag renamed to a blank name.
var errTagNameRequired = errors.New("tag name required")

// renameTag 重命名标签；与已有标签重名时拒绝，前端据此提示改用合并。
func (c *catalogMaintenanceHTTP) renameTag(r *http.Request, req TagRenameRequest) (TagView, error) {
	tagID, err := parseID(r, "tagId")
	if err != nil {
		return TagView{}, err
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return TagView{}, errTagNameRequired
	}
	if err := c.store.RenameTag(r.Context(), tagID, name); err != nil {
		return TagView{}, err
	}
	c.invalidateDashboardStatsCache("tag_rename")
	return TagView{ID: tagID, Name: name}, nil
}

// mergeTag 把 {tagId} 标签并入 target 标签（迁移全部系列关联后删除源标签）。
func (c *catalogMaintenanceHTTP) mergeTag(r *http.Request, req TagMergeRequest) (TagMerge, error) {
	tagID, err := parseID(r, "tagId")
	if err != nil {
		return TagMerge{}, err
	}
	if req.TargetID <= 0 {
		return TagMerge{}, fmt.Errorf("%w: target_id %d", errInvalidBody, req.TargetID)
	}
	if err := c.store.MergeTags(r.Context(), tagID, req.TargetID); err != nil {
		return TagMerge{}, err
	}
	c.invalidateDashboardStatsCache("tag_merge")
	return TagMerge{SourceID: tagID, TargetID: req.TargetID}, nil
}

// deleteTag 删除标签，它从每个系列上消失。
func (c *catalogMaintenanceHTTP) deleteTag(r *http.Request) (TagRef, error) {
	tagID, err := parseID(r, "tagId")
	if err != nil {
		return TagRef{}, err
	}
	if err := c.store.DeleteTag(r.Context(), tagID); err != nil {
		return TagRef{}, err
	}
	c.invalidateDashboardStatsCache("tag_delete")
	return TagRef{ID: tagID}, nil
}
