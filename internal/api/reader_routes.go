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
	c.mountInsights(r)
	r.Get("/book-info/{bookId}", c.getBookInfo)
	r.Get("/book-next/{bookId}", c.getNextBook)
	r.Get("/book-prev/{bookId}", c.getPrevBook)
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
	jsonBodyRoute(r, http.MethodPost, "/{bookId}/reading-time", http.StatusOK, readerRefusals, c.addBookReadingTime)
	jsonRoute(r, http.MethodGet, "/{bookId}/bookmarks", http.StatusOK, readerRefusals, c.listReadingBookmarks)
	jsonBodyRoute(r, http.MethodPost, "/{bookId}/bookmarks", http.StatusOK, readerRefusals, c.upsertReadingBookmark)
	jsonRoute(r, http.MethodDelete, "/{bookId}/bookmarks/{bookmarkId}", http.StatusOK, readerRefusals, c.deleteReadingBookmark)
}

func (c *ReaderHTTP) setupBooksRoutes(r chi.Router) {
	c.mountBookViews(r)
	r.Get("/{seriesId}", c.getBooksBySeries)
}

func (c *ReaderHTTP) setupTagsRoutes(r chi.Router) {
	r.Get("/all", c.getAllTags)
	r.Get("/search", c.searchTags)
}

func (c *ReaderHTTP) setupAuthorsRoutes(r chi.Router) {
	r.Get("/all", c.getAllAuthors)
	r.Get("/search", c.searchAuthors)
}
