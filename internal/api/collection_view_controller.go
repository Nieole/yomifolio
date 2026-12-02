package api

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
	"yomifolio/internal/organize"
	"yomifolio/internal/reading"
)

// CollectionView 是合集页左栏的一个列表项，手工合集与智能书架共用。
// 两者的差异全部收在 SmartFilter 里：它只在智能书架上出现，手工合集的 JSON 一个筛选字段都不多带。
type CollectionView = organize.CollectionView

// SmartCollectionSeriesResponse is one page of a smart collection's members, in its saved order.
type SmartCollectionSeriesResponse struct {
	Items []SeriesListItem `json:"items"`
	// Total counts every member; Items is the page at Offset of at most Limit of them.
	Total    int                         `json:"total"`
	Limit    int                         `json:"limit"`
	Offset   int                         `json:"offset"`
	Filter   SmartFilter                 `json:"filter"`
	Kind     organize.CollectionViewKind `json:"kind"`
	ViewID   string                      `json:"view_id"`
	ViewName string                      `json:"view_name"`
}

// SmartCollectionSnapshotPreview is what a snapshot of a smart collection would hold now: its first
// members, how many it would copy, and whether its name is already taken. A snapshot checks again
// when it is made.
type SmartCollectionSnapshotPreview struct {
	FilterID      int64            `json:"filter_id"`
	Name          string           `json:"name"`
	Description   string           `json:"description"`
	Items         []SeriesListItem `json:"items"`
	Total         int              `json:"total"`
	PreviewLimit  int              `json:"preview_limit"`
	SnapshotLimit int              `json:"snapshot_limit"`
	SnapshotCount int              `json:"snapshot_count"`
	Truncated     bool             `json:"truncated"`
	NameConflict  bool             `json:"name_conflict"`
	Filter        SmartFilter      `json:"filter"`
}

// SmartCollectionSnapshotRequest names the collection a snapshot makes (the shelf's name when blank)
// and caps how many members it copies (1000 when 0).
type SmartCollectionSnapshotRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Limit       int    `json:"limit"`
}

// SmartCollectionSnapshot is the hand-made collection a snapshot made: series_count members copied
// of total, truncated when the cap left some out.
type SmartCollectionSnapshot struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	SeriesCount int    `json:"series_count"`
	Total       int    `json:"total"`
	Truncated   bool   `json:"truncated"`
}

type collectionSeriesListItem struct {
	ID         int64
	LibraryID  int64
	Name       string
	Title      string
	Summary    string
	Status     string
	UpdatedAt  time.Time
	BookCount  int64
	TotalPages int64
	CoverPath  string
}

const defaultSmartCollectionPageLimit = organize.DefaultSmartCollectionPageLimit
const maxSmartCollectionPageLimit = organize.MaxSmartCollectionPageLimit

// mountCollectionViews serves the collection page's left column and its smart collections. Reading
// them is open to every signed-in reader; authGate keeps snapshots to administrators.
func (c *organizationHTTP) mountCollectionViews(r chi.Router) {
	refusals := smartCollectionRefusals
	jsonRoute(r, http.MethodGet, "/collection-views", http.StatusOK, refusals, c.listCollectionViews)
	jsonRoute(r, http.MethodGet, "/collection-views/smart/{filterId}/series", http.StatusOK, refusals, c.getSmartCollectionSeries)
	jsonRoute(r, http.MethodGet, "/collection-views/smart/{filterId}/snapshot-preview", http.StatusOK, refusals, c.previewSmartCollectionSnapshot)
	jsonBodyRoute(r, http.MethodPost, "/collection-views/smart/{filterId}/snapshot", http.StatusCreated, refusals, c.snapshotSmartCollection, optionalBody)
}

func (c *organizationHTTP) listCollectionViews(r *http.Request) ([]CollectionView, error) {
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return nil, err
	}
	return c.loadCollectionViews(r.Context(), subject)
}

func (c *organizationHTTP) loadCollectionViews(ctx context.Context, subject reading.Subject) ([]CollectionView, error) {
	return c.shelves.Views(ctx, subject)
}

func (c *organizationHTTP) loadStaticCollectionSeries(ctx context.Context, collectionID int64, limit, offset int) (CollectionView, []collectionSeriesListItem, int, error) {
	row, err := c.staticCollections.GetStaticCollectionView(ctx, collectionID)
	if err != nil {
		return CollectionView{}, nil, 0, err
	}
	view := CollectionView{
		Kind:        organize.CollectionViewKind(row.Kind),
		NumericID:   row.ID,
		Name:        row.Name,
		Description: row.Description.String,
		SeriesCount: int(row.SeriesCount),
		SourceType:  row.SourceType,
		SortOrder:   int(row.SortOrder),
		CreatedAt:   row.CreatedAt.Time,
		UpdatedAt:   row.UpdatedAt.Time,
	}
	if id, ok := row.ViewID.(string); ok {
		view.ViewID = id
	}
	if row.SourceReviewID.Valid {
		value := row.SourceReviewID.Int64
		view.SourceReviewID = &value
	}

	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	rawRows, err := c.staticCollections.ListStaticCollectionSeriesPaged(ctx, database.ListStaticCollectionSeriesPagedParams{
		CollectionID: collectionID,
		LimitCount:   int64(limit),
		OffsetValue:  int64(offset),
	})
	if err != nil {
		return CollectionView{}, nil, 0, err
	}
	items := make([]collectionSeriesListItem, 0, len(rawRows))
	for _, r := range rawRows {
		items = append(items, collectionSeriesListItem{
			ID:         r.ID,
			LibraryID:  r.LibraryID,
			Name:       r.Name,
			Title:      r.Title,
			Summary:    r.Summary,
			Status:     r.Status,
			UpdatedAt:  r.UpdatedAt,
			BookCount:  r.BookCount,
			TotalPages: r.TotalPages,
			CoverPath:  r.CoverPath,
		})
	}
	return view, items, view.SeriesCount, nil
}

func (c *organizationHTTP) loadSmartCollectionSeries(ctx context.Context, filter SmartFilter, limit, offset int, subject reading.Subject) ([]database.SearchSeriesPagedRow, int, error) {
	page, err := c.shelves.Members(ctx, filter.ID, subject, limit, offset)
	return page.Items, page.Total, err
}
func (c *organizationHTTP) getSmartFilterByID(r *http.Request, id int64) (SmartFilter, error) {
	return c.shelves.Get(r.Context(), id)
}

// getSmartCollectionSeries pages a smart collection's members: limit 1 to
// organize.MaxSmartCollectionPageLimit, the shelf's own page size when left out.
func (c *organizationHTTP) getSmartCollectionSeries(r *http.Request) (SmartCollectionSeriesResponse, error) {
	id, err := parseID(r, "filterId")
	if err != nil {
		return SmartCollectionSeriesResponse{}, err
	}
	limit, err := parseQueryInt(r, "limit", 0, 1, organize.MaxSmartCollectionPageLimit)
	if err != nil {
		return SmartCollectionSeriesResponse{}, err
	}
	offset, err := parseQueryInt(r, "offset", 0, 0, math.MaxInt32)
	if err != nil {
		return SmartCollectionSeriesResponse{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SmartCollectionSeriesResponse{}, err
	}
	page, err := c.shelves.Members(r.Context(), id, subject, limit, offset)
	if err != nil {
		return SmartCollectionSeriesResponse{}, err
	}
	return SmartCollectionSeriesResponse{
		Items: seriesListItems(page.Items), Total: page.Total, Limit: page.Limit, Offset: page.Offset, Filter: page.Filter,
		Kind: organize.CollectionViewSmart, ViewID: "smart:" + strconv.FormatInt(id, 10), ViewName: page.Filter.Name,
	}, nil
}

// previewSmartCollectionSnapshot previews a snapshot named by ?name= and ?description=, copying at most
// ?limit= members (1 to organize.MaxCollectionBatchSize, that many when left out), with its first
// ?preview_limit= members (1 to 50, 12 when left out).
func (c *organizationHTTP) previewSmartCollectionSnapshot(r *http.Request) (SmartCollectionSnapshotPreview, error) {
	id, err := parseID(r, "filterId")
	if err != nil {
		return SmartCollectionSnapshotPreview{}, err
	}
	snapshotLimit, err := parseQueryInt(r, "limit", 0, 1, organize.MaxCollectionBatchSize)
	if err != nil {
		return SmartCollectionSnapshotPreview{}, err
	}
	previewLimit, err := parseQueryInt(r, "preview_limit", 0, 1, organize.MaxSnapshotPreview)
	if err != nil {
		return SmartCollectionSnapshotPreview{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SmartCollectionSnapshotPreview{}, err
	}
	query := r.URL.Query()
	req := organize.SmartSnapshotRequest{Name: query.Get("name"), Description: query.Get("description"), Limit: snapshotLimit}
	preview, err := c.shelves.PreviewSnapshot(r.Context(), id, subject, req, previewLimit)
	if err != nil {
		return SmartCollectionSnapshotPreview{}, err
	}
	return SmartCollectionSnapshotPreview{
		FilterID: preview.FilterID, Name: preview.Name, Description: preview.Description, Items: seriesListItems(preview.Items),
		Total: preview.Total, PreviewLimit: preview.PreviewLimit, SnapshotLimit: preview.SnapshotLimit, SnapshotCount: preview.SnapshotCount,
		Truncated: preview.Truncated, NameConflict: preview.NameConflict, Filter: preview.Filter,
	}, nil
}

// snapshotSmartCollection copies a smart collection's members, as this reader sees them now, into a
// new hand-made collection that never follows the shelf again.
func (c *organizationHTTP) snapshotSmartCollection(r *http.Request, in SmartCollectionSnapshotRequest) (SmartCollectionSnapshot, error) {
	id, err := parseID(r, "filterId")
	if err != nil {
		return SmartCollectionSnapshot{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SmartCollectionSnapshot{}, err
	}
	result, err := c.shelves.Snapshot(r.Context(), id, subject, organize.SmartSnapshotRequest{Name: in.Name, Description: in.Description, Limit: in.Limit})
	if err != nil {
		return SmartCollectionSnapshot{}, err
	}
	return SmartCollectionSnapshot{ID: result.ID, Name: result.Name, SeriesCount: result.SeriesCount, Total: result.Total, Truncated: result.Truncated}, nil
}

func seriesListItems(rows []database.SearchSeriesPagedRow) []SeriesListItem {
	out := make([]SeriesListItem, len(rows))
	for i, row := range rows {
		out[i] = seriesListItemOf(row)
	}
	return out
}
