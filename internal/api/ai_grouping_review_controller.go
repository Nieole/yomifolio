package api

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"yomifolio/internal/database"
	"yomifolio/internal/organize"
)

// AIGroupingStatus is where an AI grouping review, or one of its candidate collections, stands.
type AIGroupingStatus string

const (
	// AIGroupingPending waits for an administrator's decision; a review does while any candidate does.
	AIGroupingPending AIGroupingStatus = "pending"
	// AIGroupingApplied created its collection; a review settles applied when at least one candidate was.
	AIGroupingApplied AIGroupingStatus = "applied"
	// AIGroupingRejected was turned down; a review settles rejected when every candidate was.
	AIGroupingRejected AIGroupingStatus = "rejected"
)

// AIGroupingSeriesView is a series a candidate collection names that is still in the library.
type AIGroupingSeriesView struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Title string `json:"title"`
}

// AIGroupingCollectionView is one candidate collection of a review. Its series, series_ids and
// series_count speak of the series still in the library only.
type AIGroupingCollectionView struct {
	ID          int64                  `json:"id"`
	ReviewID    int64                  `json:"review_id"`
	Name        string                 `json:"name"`
	Description string                 `json:"description"`
	SeriesIDs   []int64                `json:"series_ids"`
	Series      []AIGroupingSeriesView `json:"series"`
	SeriesCount int64                  `json:"series_count"`
	Status      AIGroupingStatus       `json:"status"`
	// CreatedCollectionID is the collection applying this candidate created; null until then.
	CreatedCollectionID *int64 `json:"created_collection_id"`
}

// AIGroupingReviewView is one AI grouping review with its candidate collections.
type AIGroupingReviewView struct {
	ID              int64                      `json:"id"`
	LibraryID       int64                      `json:"library_id"`
	LibraryName     string                     `json:"library_name"`
	Provider        string                     `json:"provider"`
	Status          AIGroupingStatus           `json:"status"`
	Summary         string                     `json:"summary"`
	CandidateCount  int64                      `json:"candidate_count"`
	CollectionCount int64                      `json:"collection_count"`
	CreatedAt       time.Time                  `json:"created_at"`
	UpdatedAt       time.Time                  `json:"updated_at"`
	AppliedAt       *time.Time                 `json:"applied_at"`
	RejectedAt      *time.Time                 `json:"rejected_at"`
	Collections     []AIGroupingCollectionView `json:"collections"`
}

// AIGroupingReviewPage is one page of AI grouping reviews, newest first.
type AIGroupingReviewPage struct {
	Items  []AIGroupingReviewView `json:"items"`
	Total  int64                  `json:"total"`
	Limit  int64                  `json:"limit"`
	Offset int64                  `json:"offset"`
}

// AIGroupingCollectionEdit replaces a pending candidate's name, description and series; the series
// must come from the same review.
type AIGroupingCollectionEdit struct {
	Name        string  `json:"name"`
	Description string  `json:"description"`
	SeriesIDs   []int64 `json:"series_ids"`
}

// AIGroupingDecision is the review as a rejection left it, read in the same transaction: the page
// shows it as it is rather than guessing what the decision did (mm-adr-0014).
type AIGroupingDecision struct {
	Review AIGroupingReviewView `json:"review"`
}

// AIGroupingCollectionApplication is the review as applying one candidate left it, and the
// collection that candidate created.
type AIGroupingCollectionApplication struct {
	Review              AIGroupingReviewView `json:"review"`
	CreatedCollectionID int64                `json:"created_collection_id"`
}

// AIGroupingReviewApplication is the review as applying every pending candidate left it: how many
// created their collection, and how many were skipped because none of their series is left.
type AIGroupingReviewApplication struct {
	Review  AIGroupingReviewView `json:"review"`
	Applied int                  `json:"applied"`
	Skipped int                  `json:"skipped"`
}

func aiGroupingParseSeriesIDs(raw string) []int64 { return organize.AIGroupingSeriesIDs(raw) }

// aiGroupingViewData 是渲染审核视图所需的预取数据，避免按审核、按候选合集逐条查询
// 拖出两层 N+1（页大小 × 每条的候选合集数），也避免两步查询各自的错误被吞掉——
// 吞掉后 DB 故障时接口仍返回 200，候选合集会静默显示为空。
type aiGroupingViewData struct {
	collectionsByReview map[int64][]database.AiGroupingReviewCollection
	seriesByID          map[int64]database.GetSeriesNamesByIDsRow
}

// loadAIGroupingViewData 一次性取齐这批审核的候选合集与涉及的全部系列名。
func loadAIGroupingViewData(ctx context.Context, q GroupingQueries, reviewIDs []int64) (aiGroupingViewData, error) {
	data := aiGroupingViewData{
		collectionsByReview: map[int64][]database.AiGroupingReviewCollection{},
		seriesByID:          map[int64]database.GetSeriesNamesByIDsRow{},
	}
	if len(reviewIDs) == 0 {
		return data, nil
	}

	collections, err := q.ListAIGroupingReviewCollectionsByReviews(ctx, reviewIDs)
	if err != nil {
		return aiGroupingViewData{}, err
	}
	seriesIDSet := map[int64]struct{}{}
	for _, collection := range collections {
		data.collectionsByReview[collection.ReviewID] = append(data.collectionsByReview[collection.ReviewID], collection)
		for _, id := range aiGroupingParseSeriesIDs(collection.SeriesIds) {
			seriesIDSet[id] = struct{}{}
		}
	}
	if len(seriesIDSet) == 0 {
		return data, nil
	}

	seriesIDs := make([]int64, 0, len(seriesIDSet))
	for id := range seriesIDSet {
		seriesIDs = append(seriesIDs, id)
	}
	rows, err := q.GetSeriesNamesByIDs(ctx, seriesIDs)
	if err != nil {
		return aiGroupingViewData{}, err
	}
	for _, row := range rows {
		data.seriesByID[row.ID] = row
	}
	return data, nil
}

// loadAIGroupingViewDataForCollection 给「只渲染单个候选合集」的路径用。
func loadAIGroupingViewDataForCollection(ctx context.Context, q GroupingQueries, collection database.AiGroupingReviewCollection) (aiGroupingViewData, error) {
	data := aiGroupingViewData{
		collectionsByReview: map[int64][]database.AiGroupingReviewCollection{},
		seriesByID:          map[int64]database.GetSeriesNamesByIDsRow{},
	}
	ids := aiGroupingParseSeriesIDs(collection.SeriesIds)
	if len(ids) == 0 {
		return data, nil
	}
	rows, err := q.GetSeriesNamesByIDs(ctx, ids)
	if err != nil {
		return aiGroupingViewData{}, err
	}
	for _, row := range rows {
		data.seriesByID[row.ID] = row
	}
	return data, nil
}

func (d aiGroupingViewData) seriesViews(ids []int64) []AIGroupingSeriesView {
	views := make([]AIGroupingSeriesView, 0, len(ids))
	for _, id := range ids {
		row, ok := d.seriesByID[id]
		if !ok {
			// 系列已被删除：跳过而不是留空壳。ai_grouping_review_collections.series_ids
			// 是一串裸 ID，没有外键，所以这种情况是正常的。
			continue
		}
		views = append(views, AIGroupingSeriesView{
			ID:    row.ID,
			Name:  row.Name,
			Title: row.Title,
		})
	}
	return views
}

func aiGroupingReviewCollectionToView(data aiGroupingViewData, row database.AiGroupingReviewCollection) AIGroupingCollectionView {
	// series_ids、series 与 series_count 三者必须讲同一件事：只讲还在库里的系列。
	// 存储里的裸 ID 与 series_count 记的是 AI 提的那一份，其中已被删除的系列用户无从操作：
	// 照抄出去，界面会写着「2 个系列」却只列出 1 个，编辑草稿还会把那个既看不见
	// 也点不掉的悬空 ID 原样写回去。
	series := data.seriesViews(aiGroupingParseSeriesIDs(row.SeriesIds))
	ids := make([]int64, 0, len(series))
	for _, item := range series {
		ids = append(ids, item.ID)
	}
	view := AIGroupingCollectionView{
		ID:          row.ID,
		ReviewID:    row.ReviewID,
		Name:        row.Name,
		Description: strings.TrimSpace(row.Description),
		SeriesIDs:   ids,
		Series:      series,
		SeriesCount: int64(len(series)),
		Status:      AIGroupingStatus(row.Status),
	}
	if row.CreatedCollectionID.Valid {
		value := row.CreatedCollectionID.Int64
		view.CreatedCollectionID = &value
	}
	return view
}

func aiGroupingReviewToView(data aiGroupingViewData, review database.AiGroupingReview, libraryName string) AIGroupingReviewView {
	collections := data.collectionsByReview[review.ID]
	view := AIGroupingReviewView{
		ID:              review.ID,
		LibraryID:       review.LibraryID,
		LibraryName:     libraryName,
		Provider:        review.Provider,
		Status:          AIGroupingStatus(review.Status),
		Summary:         review.Summary,
		CandidateCount:  review.CandidateCount,
		CollectionCount: review.CollectionCount,
		CreatedAt:       review.CreatedAt,
		UpdatedAt:       review.UpdatedAt,
		AppliedAt:       nullableTime(review.AppliedAt),
		RejectedAt:      nullableTime(review.RejectedAt),
		Collections:     make([]AIGroupingCollectionView, 0, len(collections)),
	}
	for _, collection := range collections {
		view.Collections = append(view.Collections, aiGroupingReviewCollectionToView(data, collection))
	}
	return view
}

func aiGroupingReviewFromListRow(row database.ListAIGroupingReviewsRow) database.AiGroupingReview {
	return database.AiGroupingReview{
		ID:              row.ID,
		LibraryID:       row.LibraryID,
		Provider:        row.Provider,
		Status:          row.Status,
		Summary:         row.Summary,
		RawPayload:      row.RawPayload,
		CandidateCount:  row.CandidateCount,
		CollectionCount: row.CollectionCount,
		CreatedAt:       row.CreatedAt,
		UpdatedAt:       row.UpdatedAt,
		AppliedAt:       row.AppliedAt,
		RejectedAt:      row.RejectedAt,
	}
}

// aiGroupingStatusFilter reads the status a listing keeps: one of the review statuses, or every
// status when the query leaves it out or blank.
func aiGroupingStatusFilter(r *http.Request) (string, error) {
	status := strings.TrimSpace(r.URL.Query().Get("status"))
	switch AIGroupingStatus(status) {
	case "", AIGroupingPending, AIGroupingApplied, AIGroupingRejected:
		return status, nil
	default:
		return "", fmt.Errorf("%w: status %q", errInvalidQuery, status)
	}
}

func (c *organizationHTTP) listAIGroupingReviews(r *http.Request) (AIGroupingReviewPage, error) {
	libraryID, err := reviewLibraryFilter(r)
	if err != nil {
		return AIGroupingReviewPage{}, err
	}
	status, err := aiGroupingStatusFilter(r)
	if err != nil {
		return AIGroupingReviewPage{}, err
	}
	limit, offset, err := reviewPage(r)
	if err != nil {
		return AIGroupingReviewPage{}, err
	}
	total, err := c.groupingQueries.CountAIGroupingReviews(r.Context(), database.CountAIGroupingReviewsParams{LibraryID: libraryID, Status: status})
	if err != nil {
		return AIGroupingReviewPage{}, err
	}
	rows, err := c.groupingQueries.ListAIGroupingReviews(r.Context(), database.ListAIGroupingReviewsParams{LibraryID: libraryID, Status: status, Offset: offset, Limit: limit})
	if err != nil {
		return AIGroupingReviewPage{}, err
	}
	reviewIDs := make([]int64, 0, len(rows))
	for _, row := range rows {
		reviewIDs = append(reviewIDs, row.ID)
	}
	// 预取要么全成功要么整体报错：两步查询的错误都不能被 `_` 吞掉，否则 DB 故障时
	// 接口会返回 200 且候选合集全为空，用户会以为 AI 一个分组都没分出来。
	data, err := loadAIGroupingViewData(r.Context(), c.groupingQueries, reviewIDs)
	if err != nil {
		return AIGroupingReviewPage{}, err
	}
	page := AIGroupingReviewPage{Items: make([]AIGroupingReviewView, 0, len(rows)), Total: total, Limit: limit, Offset: offset}
	for _, row := range rows {
		page.Items = append(page.Items, aiGroupingReviewToView(data, aiGroupingReviewFromListRow(row), row.LibraryName))
	}
	return page, nil
}

// aiGroupingCandidateIDs reads the review and candidate collection a candidate route names.
func aiGroupingCandidateIDs(r *http.Request) (reviewID, collectionID int64, err error) {
	if reviewID, err = parseID(r, "reviewId"); err != nil {
		return 0, 0, err
	}
	collectionID, err = parseID(r, "collectionId")
	return reviewID, collectionID, err
}

func (c *organizationHTTP) updateAIGroupingReviewCollection(r *http.Request, in AIGroupingCollectionEdit) (AIGroupingCollectionView, error) {
	reviewID, id, err := aiGroupingCandidateIDs(r)
	if err != nil {
		return AIGroupingCollectionView{}, err
	}
	updated, err := c.grouping.EditCollection(r.Context(), reviewID, id, organize.EditAIGroupingCollection{Name: in.Name, Description: in.Description, SeriesIDs: in.SeriesIDs})
	if err != nil {
		return AIGroupingCollectionView{}, err
	}
	data, err := loadAIGroupingViewDataForCollection(r.Context(), c.groupingQueries, updated)
	if err != nil {
		return AIGroupingCollectionView{}, err
	}
	return aiGroupingReviewCollectionToView(data, updated), nil
}

func (c *organizationHTTP) applyAIGroupingReviewCollection(r *http.Request) (AIGroupingCollectionApplication, error) {
	reviewID, id, err := aiGroupingCandidateIDs(r)
	if err != nil {
		return AIGroupingCollectionApplication{}, err
	}
	result, err := c.grouping.ApplyCollection(r.Context(), reviewID, id)
	if err != nil {
		return AIGroupingCollectionApplication{}, err
	}
	return AIGroupingCollectionApplication{Review: aiGroupingOutcomeView(result.Snapshot), CreatedCollectionID: result.CreatedCollectionID}, nil
}

func (c *organizationHTTP) applyAIGroupingReview(r *http.Request) (AIGroupingReviewApplication, error) {
	id, err := parseID(r, "reviewId")
	if err != nil {
		return AIGroupingReviewApplication{}, err
	}
	result, err := c.grouping.ApplyReview(r.Context(), id)
	if err != nil {
		return AIGroupingReviewApplication{}, err
	}
	return AIGroupingReviewApplication{Review: aiGroupingOutcomeView(result.Snapshot), Applied: result.Applied, Skipped: result.Skipped}, nil
}

func (c *organizationHTTP) rejectAIGroupingReviewCollection(r *http.Request) (AIGroupingDecision, error) {
	reviewID, id, err := aiGroupingCandidateIDs(r)
	if err != nil {
		return AIGroupingDecision{}, err
	}
	result, err := c.grouping.RejectCollection(r.Context(), reviewID, id)
	if err != nil {
		return AIGroupingDecision{}, err
	}
	return AIGroupingDecision{Review: aiGroupingOutcomeView(result.Snapshot)}, nil
}

func (c *organizationHTTP) rejectAIGroupingReview(r *http.Request) (AIGroupingDecision, error) {
	id, err := parseID(r, "reviewId")
	if err != nil {
		return AIGroupingDecision{}, err
	}
	result, err := c.grouping.RejectReview(r.Context(), id)
	if err != nil {
		return AIGroupingDecision{}, err
	}
	return AIGroupingDecision{Review: aiGroupingOutcomeView(result.Snapshot)}, nil
}

func aiGroupingOutcomeView(snapshot organize.AIGroupingReview) AIGroupingReviewView {
	data := aiGroupingViewData{collectionsByReview: map[int64][]database.AiGroupingReviewCollection{snapshot.Review.ID: snapshot.Collections}, seriesByID: map[int64]database.GetSeriesNamesByIDsRow{}}
	for _, row := range snapshot.Series {
		data.seriesByID[row.ID] = row
	}
	return aiGroupingReviewToView(data, snapshot.Review, snapshot.LibraryName)
}
