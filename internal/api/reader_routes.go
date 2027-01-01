package api

import (
	"net/http"

	"github.com/go-chi/chi/v5"
)

// SetupRoutes mounts the session-authenticated reader API inside /api.
func (c *ReaderHTTP) SetupRoutes(r chi.Router) {
	c.mountSearch(r)
	c.setupRootRoutes(r)
	r.Route("/series", c.setupSeriesRoutes)
	r.Route("/books", c.setupBooksRoutes)
	r.Route("/tags", c.mountTagViews)
	r.Route("/authors", c.mountAuthorViews)
}

func (c *ReaderHTTP) setupRootRoutes(r chi.Router) {
	c.mountInsights(r)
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
}

// mountSearch serves the reader family's typed routes at the /api root.
func (c *ReaderHTTP) mountSearch(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/search", http.StatusOK, readerRefusals, c.searchBooks)
}

// mountSeriesViews serves the reader family's typed routes under /api/series.
func (c *ReaderHTTP) mountSeriesViews(r chi.Router) {
	jsonBodyRoute(r, http.MethodPut, "/{seriesId}/personal-favorite", http.StatusOK, readerRefusals, c.setPersonalFavorite)
	jsonRoute(r, http.MethodGet, "/{seriesId}/context", http.StatusOK, readerRefusals, c.getSeriesContext)
	jsonRoute(r, http.MethodGet, "/search", http.StatusOK, readerRefusals, c.searchSeriesPaged)
	jsonRoute(r, http.MethodGet, "/matching-ids", http.StatusOK, readerRefusals, c.matchingSeriesIDs)
	jsonRoute(r, http.MethodGet, "/recent-read", http.StatusOK, readerRefusals, c.getRecentReadSeries)
	jsonRoute(r, http.MethodGet, "/info/{seriesId}", http.StatusOK, readerRefusals, c.getSeriesInfo)
	jsonRoute(r, http.MethodGet, "/{seriesId}/tags", http.StatusOK, readerRefusals, c.getSeriesTags)
	jsonRoute(r, http.MethodGet, "/{seriesId}/authors", http.StatusOK, readerRefusals, c.getSeriesAuthors)
	jsonRoute(r, http.MethodGet, "/{seriesId}/links", http.StatusOK, readerRefusals, c.getSeriesLinks)
	jsonRoute(r, http.MethodGet, "/{seriesId}/custom-fields", http.StatusOK, readerRefusals, c.getSeriesCustomFields)
	jsonRoute(r, http.MethodGet, "/{seriesId}/continue", http.StatusOK, readerRefusals, c.getSeriesContinue)
	jsonRoute(r, http.MethodGet, "/{seriesId}/review", http.StatusOK, readerRefusals, c.getSeriesReview)
	jsonBodyRoute(r, http.MethodPut, "/{seriesId}/review", http.StatusOK, readerRefusals, c.putSeriesReview)
	jsonRoute(r, http.MethodDelete, "/{seriesId}/review", http.StatusOK, readerRefusals, c.deleteSeriesReview)
	jsonBodyRoute(r, http.MethodPost, "/bulk-progress", http.StatusOK, readerRefusals, c.bulkUpdateSeriesProgress)
}

// mountBookViews serves the reader family's typed routes under /api/books.
func (c *ReaderHTTP) mountBookViews(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/search", http.StatusOK, readerRefusals, c.searchBooksPaged)
	jsonRoute(r, http.MethodGet, "/folder", http.StatusOK, readerRefusals, c.browseFolder)
	jsonBodyRoute(r, http.MethodPost, "/{bookId}/progress", http.StatusOK, readerRefusals, c.updateBookProgress)
	jsonBodyRoute(r, http.MethodPost, "/bulk-progress", http.StatusOK, readerRefusals, c.bulkUpdateBookProgress)
	jsonBodyRoute(r, http.MethodPost, "/bulk-progress/sync", http.StatusOK, readerRefusals, c.bulkSyncBookProgress)
	jsonBodyRoute(r, http.MethodPost, "/{bookId}/reading-time", http.StatusOK, readerRefusals, c.addBookReadingTime)
	jsonRoute(r, http.MethodGet, "/{bookId}/bookmarks", http.StatusOK, readerRefusals, c.listReadingBookmarks)
	jsonBodyRoute(r, http.MethodPost, "/{bookId}/bookmarks", http.StatusCreated, readerRefusals, c.upsertReadingBookmark)
	jsonRoute(r, http.MethodDelete, "/{bookId}/bookmarks/{bookmarkId}", http.StatusOK, readerRefusals, c.deleteReadingBookmark)
}

func (c *ReaderHTTP) setupBooksRoutes(r chi.Router) {
	c.mountBookViews(r)
}

// mountTagViews serves the reader family's typed routes under /api/tags.
func (c *ReaderHTTP) mountTagViews(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/all", http.StatusOK, readerRefusals, c.getAllTags)
	jsonRoute(r, http.MethodGet, "/search", http.StatusOK, readerRefusals, c.searchTags)
}

// mountAuthorViews serves the reader family's typed routes under /api/authors.
func (c *ReaderHTTP) mountAuthorViews(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/all", http.StatusOK, readerRefusals, c.getAllAuthors)
	jsonRoute(r, http.MethodGet, "/search", http.StatusOK, readerRefusals, c.searchAuthors)
}
