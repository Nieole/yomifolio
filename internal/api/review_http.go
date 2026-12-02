package api

import (
	"math"
	"net/http"

	"github.com/go-chi/chi/v5"
)

// mountReviews serves the review inbox outside /api/series: metadata proposals, AI grouping reviews
// and the pending counts across them. authGate keeps the decisions to administrators.
func (c *organizationHTTP) mountReviews(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/metadata/reviews", http.StatusOK, reviewRefusals, c.listMetadataReviewInbox)
	jsonBodyRoute(r, http.MethodPost, "/metadata/reviews/bulk-apply", http.StatusOK, reviewRefusals, c.bulkApplyMetadataReviews)
	jsonBodyRoute(r, http.MethodPost, "/metadata/reviews/bulk-reject", http.StatusOK, reviewRefusals, c.bulkRejectMetadataReviews)
	jsonRoute(r, http.MethodPost, "/metadata/reviews/{reviewId}/apply", http.StatusOK, reviewRefusals, c.applyMetadataReview)
	jsonRoute(r, http.MethodPost, "/metadata/reviews/{reviewId}/reject", http.StatusOK, reviewRefusals, c.rejectMetadataReview)

	jsonRoute(r, http.MethodGet, "/ai-grouping/reviews", http.StatusOK, reviewRefusals, c.listAIGroupingReviews)
	jsonRoute(r, http.MethodPost, "/ai-grouping/reviews/{reviewId}/apply", http.StatusOK, reviewRefusals, c.applyAIGroupingReview)
	jsonRoute(r, http.MethodPost, "/ai-grouping/reviews/{reviewId}/reject", http.StatusOK, reviewRefusals, c.rejectAIGroupingReview)
	jsonBodyRoute(r, http.MethodPut, "/ai-grouping/reviews/{reviewId}/collections/{collectionId}", http.StatusOK, reviewRefusals, c.updateAIGroupingReviewCollection)
	jsonRoute(r, http.MethodPost, "/ai-grouping/reviews/{reviewId}/collections/{collectionId}/apply", http.StatusOK, reviewRefusals, c.applyAIGroupingReviewCollection)
	jsonRoute(r, http.MethodPost, "/ai-grouping/reviews/{reviewId}/collections/{collectionId}/reject", http.StatusOK, reviewRefusals, c.rejectAIGroupingReviewCollection)

	jsonRoute(r, http.MethodGet, "/reviews/inbox/summary", http.StatusOK, reviewRefusals, c.getReviewInboxSummary)
}

// mountSeriesReviews serves one series' pending proposals and the selection edit inside the shared
// /api/series subrouter.
func (c *organizationHTTP) mountSeriesReviews(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/{seriesId}/metadata-review", http.StatusOK, reviewRefusals, c.listSeriesMetadataReview)
	jsonBodyRoute(r, http.MethodPost, "/bulk-edit", http.StatusOK, nil, c.bulkEditSeries)
}

const (
	// defaultReviewPage and maxReviewPage bound a review listing's limit.
	defaultReviewPage = 30
	maxReviewPage     = 100
)

// reviewLibraryFilter reads the library a review listing keeps; 0, or no library_id, keeps every
// library.
func reviewLibraryFilter(r *http.Request) (int64, error) {
	return parseQueryInt(r, "library_id", int64(0), 0, math.MaxInt64)
}

// reviewPage reads a review listing's limit (1 to maxReviewPage, defaultReviewPage when left out)
// and offset (0 or more).
func reviewPage(r *http.Request) (limit, offset int64, err error) {
	if limit, err = parseQueryInt(r, "limit", int64(defaultReviewPage), 1, maxReviewPage); err != nil {
		return 0, 0, err
	}
	offset, err = parseQueryInt(r, "offset", int64(0), 0, math.MaxInt64)
	return limit, offset, err
}
