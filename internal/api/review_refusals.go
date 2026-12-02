package api

import (
	"errors"
	"net/http"

	"yomifolio/internal/organize"
)

var (
	// errMetadataReviewNotFound is a decision on a proposal that does not exist, deleted with its
	// series perhaps.
	errMetadataReviewNotFound = errors.New("metadata review not found")
	// errMetadataReviewNotPending is a decision on a proposal another request decided first.
	errMetadataReviewNotPending = errors.New("metadata review is not pending")
	// errMetadataReviewBatchTooLarge is a batch decision over more proposals than one request takes.
	errMetadataReviewBatchTooLarge = errors.New("too many metadata reviews in one request")
)

// reviewRefusals answers the metadata proposal and AI grouping review decisions' refusals.
var reviewRefusals = refusalTable{
	{err: errMetadataReviewNotFound, status: http.StatusNotFound, code: "metadata_review_not_found", message: "review.metadata.not_found"},
	{err: errMetadataReviewNotPending, status: http.StatusConflict, code: "metadata_review_not_pending", message: "review.metadata.not_pending"},
	{err: errMetadataReviewBatchTooLarge, status: http.StatusBadRequest, code: "metadata_review_batch_too_large", message: "review.metadata.batch_too_large"},
	{err: organize.ErrAIGroupingNotFound, status: http.StatusNotFound, code: "ai_grouping_not_found", message: "review.ai_grouping.not_found"},
	{err: organize.ErrAIGroupingNotPending, status: http.StatusConflict, code: "ai_grouping_not_pending", message: "review.ai_grouping.not_pending"},
	{err: organize.ErrAIGroupingSeriesGone, status: http.StatusConflict, code: "ai_grouping_series_gone", message: "review.ai_grouping.series_gone"},
	{err: organize.ErrCollectionNameTaken, status: http.StatusConflict, code: "ai_grouping_name_taken", message: "review.ai_grouping.name_taken"},
	{err: organize.ErrAIGroupingNameRequired, status: http.StatusBadRequest, code: "ai_grouping_name_required", message: "review.ai_grouping.name_required"},
	{err: organize.ErrAIGroupingSeriesRequired, status: http.StatusBadRequest, code: "ai_grouping_series_required", message: "review.ai_grouping.series_required"},
	{err: organize.ErrAIGroupingForeignSeries, status: http.StatusBadRequest, code: "ai_grouping_series_foreign", message: "review.ai_grouping.series_foreign"},
}

// reviewMessages are the texts of the review refusals.
var reviewMessages = map[string]map[string]string{
	"zh-CN": {
		"review.metadata.not_found":          "这条元数据提案不存在，可能已随系列一起删除。",
		"review.metadata.not_pending":        "这条元数据提案已经处理过了（可能在另一个标签页），刷新后再看。",
		"review.metadata.batch_too_large":    "一次最多处理 100 条提案，请分批提交。",
		"review.ai_grouping.not_found":       "这条 AI 分组提案或候选合集不存在，可能已被删除。",
		"review.ai_grouping.not_pending":     "这条 AI 分组提案已经处理过了（可能在另一个标签页），刷新后再看。",
		"review.ai_grouping.series_gone":     "这条候选合集里的系列都已从库中删除，建不出合集，请驳回它。",
		"review.ai_grouping.name_taken":      "已经有同名合集了，先给这条候选改个名再应用。",
		"review.ai_grouping.name_required":   "合集名称不能为空。",
		"review.ai_grouping.series_required": "至少保留一个系列。",
		"review.ai_grouping.series_foreign":  "只能选这条提案里出现过的系列。",
	},
	"en-US": {
		"review.metadata.not_found":          "This metadata proposal does not exist; it may have been deleted with its series.",
		"review.metadata.not_pending":        "This metadata proposal has already been handled (perhaps in another tab). Refresh to see where it stands.",
		"review.metadata.batch_too_large":    "At most 100 proposals can be handled at once; submit them in batches.",
		"review.ai_grouping.not_found":       "This AI grouping proposal or candidate collection does not exist; it may have been deleted.",
		"review.ai_grouping.not_pending":     "This AI grouping proposal has already been handled (perhaps in another tab). Refresh to see where it stands.",
		"review.ai_grouping.series_gone":     "Every series in this proposed collection has been deleted from the library, so nothing can be created — reject it.",
		"review.ai_grouping.name_taken":      "A collection with this name already exists. Rename this candidate before applying it.",
		"review.ai_grouping.name_required":   "The collection name cannot be empty.",
		"review.ai_grouping.series_required": "Keep at least one series.",
		"review.ai_grouping.series_foreign":  "Only series proposed in this review can be chosen.",
	},
}
