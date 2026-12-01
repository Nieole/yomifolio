package api

import (
	"net/http"

	"github.com/go-chi/chi/v5"
)

// SetupRoutes mounts the session-authenticated reader API inside /api.
func (c *ReaderHTTP) SetupRoutes(r chi.Router) {
	c.setupRootRoutes(r)
	r.Route("/series", c.setupSeriesRoutes)
	r.Route("/books", c.setupBooksRoutes)
	r.Route("/tags", c.setupTagsRoutes)
	r.Route("/authors", c.setupAuthorsRoutes)
}

func (c *ReaderHTTP) setupRootRoutes(r chi.Router) {
	r.Get("/search", c.searchBooks)
	r.Get("/recommendations", c.getRecommendations)
	r.Get("/stats/dashboard", c.getDashboardStats)
	r.Get("/stats/activity-heatmap", c.getActivityHeatmap)
	r.Get("/stats/recent-read", c.getRecentReadAll)
	r.Get("/stats/recommendations", c.getRecommendations)
	r.Get("/stats/streak", c.getReadingStreak)
	r.Get("/stats/reading-time", c.getReadingTimeStats)
	r.Get("/stats/period", c.getPeriodStats)
	c.mountBookInfoViews(r)
}

// mountBookInfoViews serves the reader family's typed routes for the book the reader opens and the
// books beside it, under /api.
func (c *ReaderHTTP) mountBookInfoViews(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/book-info/{bookId}", http.StatusOK, readerRefusals, c.getBookInfo)
	jsonRoute(r, http.MethodGet, "/book-next/{bookId}", http.StatusOK, readerRefusals, c.getNextBook)
	jsonRoute(r, http.MethodGet, "/book-prev/{bookId}", http.StatusOK, readerRefusals, c.getPrevBook)
}

func (c *ReaderHTTP) setupSeriesRoutes(r chi.Router) {
	c.mountSeriesViews(r)
	r.Get("/{libraryId}", c.getSeriesByLibrary)
	r.Get("/search", c.searchSeriesPaged)
	r.Get("/recent-read", c.getRecentReadSeries)
	r.Get("/info/{seriesId}", c.getSeriesInfo)
	r.Get("/{seriesId}/tags", c.getSeriesTags)
	r.Get("/{seriesId}/custom-fields", c.getSeriesCustomFields)
	r.Get("/{seriesId}/review", c.getSeriesReview)
	r.Put("/{seriesId}/review", c.putSeriesReview)
	r.Delete("/{seriesId}/review", c.deleteSeriesReview)
	r.Get("/{seriesId}/authors", c.getSeriesAuthors)
	r.Get("/{seriesId}/links", c.getSeriesLinks)
	r.Get("/{seriesId}/continue", c.getSeriesContinueEndpoint)
}

// mountSeriesViews serves the reader family's typed routes under /api/series.
func (c *ReaderHTTP) mountSeriesViews(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/{seriesId}/context", http.StatusOK, readerRefusals, c.getSeriesContext)
	jsonBodyRoute(r, http.MethodPost, "/bulk-progress", http.StatusOK, readerRefusals, c.bulkUpdateSeriesProgress)
}

// mountBookViews serves the reader family's typed routes under /api/books.
func (c *ReaderHTTP) mountBookViews(r chi.Router) {
	jsonBodyRoute(r, http.MethodPost, "/{bookId}/progress", http.StatusOK, readerRefusals, c.updateBookProgress)
	jsonBodyRoute(r, http.MethodPost, "/bulk-progress", http.StatusOK, readerRefusals, c.bulkUpdateBookProgress)
	jsonBodyRoute(r, http.MethodPost, "/bulk-progress/sync", http.StatusOK, readerRefusals, c.bulkSyncBookProgress)
}

func (c *ReaderHTTP) setupBooksRoutes(r chi.Router) {
	c.mountBookViews(r)
	r.Post("/{bookId}/reading-time", c.addBookReadingTime)
	r.Get("/{bookId}/bookmarks", c.listReadingBookmarks)
	r.Post("/{bookId}/bookmarks", c.upsertReadingBookmark)
	r.Delete("/{bookId}/bookmarks/{bookmarkId}", c.deleteReadingBookmark)
}

func (c *ReaderHTTP) setupTagsRoutes(r chi.Router) {
	r.Get("/all", c.getAllTags)
	r.Get("/search", c.searchTags)
}

func (c *ReaderHTTP) setupAuthorsRoutes(r chi.Router) {
	r.Get("/all", c.getAllAuthors)
	r.Get("/search", c.searchAuthors)
}
