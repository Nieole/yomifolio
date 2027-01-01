package api

import (
	"errors"
	"net/http"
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

// reviewRefusals answers the metadata proposal review decisions' refusals.
var reviewRefusals = refusalTable{
	{err: errMetadataReviewNotFound, status: http.StatusNotFound, code: "metadata_review_not_found", message: "review.metadata.not_found"},
	{err: errMetadataReviewNotPending, status: http.StatusConflict, code: "metadata_review_not_pending", message: "review.metadata.not_pending"},
	{err: errMetadataReviewBatchTooLarge, status: http.StatusBadRequest, code: "metadata_review_batch_too_large", message: "review.metadata.batch_too_large"},
}

// reviewMessages are the texts of the review refusals.
var reviewMessages = map[string]map[string]string{
	"zh-CN": {
		"review.metadata.not_found":       "这条元数据提案不存在，可能已随系列一起删除。",
		"review.metadata.not_pending":     "这条元数据提案已经处理过了（可能在另一个标签页），刷新后再看。",
		"review.metadata.batch_too_large": "一次最多处理 100 条提案，请分批提交。",
	},
	"en-US": {
		"review.metadata.not_found":       "This metadata proposal does not exist; it may have been deleted with its series.",
		"review.metadata.not_pending":     "This metadata proposal has already been handled (perhaps in another tab). Refresh to see where it stands.",
		"review.metadata.batch_too_large": "At most 100 proposals can be handled at once; submit them in batches.",
	},
}
