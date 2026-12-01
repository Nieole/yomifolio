package api

import (
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"yomifolio/internal/application/identification"
	"yomifolio/internal/database"
	"yomifolio/internal/reading"
)

func (c *ReaderHTTP) getBooksBySeries(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid series ID")
		return
	}

	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	view, err := c.books.SeriesBooks(ctx, subject, seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch books")
		return
	}

	books := readerBookResponses(view.Books)
	jsonResponse(w, http.StatusOK, books)
}

func (c *ReaderHTTP) getBookInfo(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	bookID, err := parseID(r, "bookId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid book ID")
		return
	}

	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	book, err := c.books.BookView(ctx, subject, bookID)
	if err != nil {
		jsonError(w, http.StatusNotFound, "Book not found")
		return
	}

	jsonResponse(w, http.StatusOK, readerBookResponse(book))
}

// identificationStatuses are the identification statuses the library filter accepts. Only an
// administrator may filter by them: identification is the owner's maintenance view.
var identificationStatuses = []string{identification.StatusUnprocessed, identification.StatusIdentified, identification.StatusAwaitingOwner,
	identification.StatusNeedsRecheck, identification.StatusNotFound, identification.StatusOwnerReviewed}

func (c *ReaderHTTP) searchSeriesPaged(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	libIDStr := r.URL.Query().Get("libraryId")
	libID, err := strconv.ParseInt(libIDStr, 10, 64)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid library ID")
		return
	}

	// 上限保护：limit 只有下限校验时，一个 limit=1000000 就能让本端点物化并 JSON 编码整库
	// (~24 列含 summary 长文本) 的全部系列，等同单请求 OOM/超时。UI 最大页大小为 100，200 留足余量。
	limit := queryLimit(r, "limit", 50, maxSeriesPageLimit)
	// page 同样必须钳制：无上界时 (page-1)*limit 会溢出，offset 再经 int32 截断成 0，
	// 极大页码会静默返回第一页而不是空页。
	page := queryPage(r, "page")
	offset := int(pageOffset(page, limit))

	var tags []string
	if tagsParam := r.URL.Query().Get("tags"); tagsParam != "" {
		tags = strings.Split(tagsParam, ",")
	}

	var authors []string
	if authorsParam := r.URL.Query().Get("authors"); authorsParam != "" {
		authors = strings.Split(authorsParam, ",")
	}

	sortBy := r.URL.Query().Get("sortBy")
	cursor := strings.TrimSpace(r.URL.Query().Get("cursor"))

	query := r.URL.Query()
	identified := strings.TrimSpace(query.Get("identification"))
	if identified != "" {
		if !slices.Contains(identificationStatuses, identified) {
			jsonError(w, http.StatusBadRequest, "Invalid identification status")
			return
		}
		if user, ok := userFromContext(ctx); !ok || !user.IsAdmin() {
			jsonError(w, http.StatusForbidden, apiText(requestLocale(r), "auth.admin_required"))
			return
		}
	}
	filters := reading.CatalogueFilters{
		Keyword:         query.Get("q"),
		Letter:          query.Get("letter"),
		Status:          query.Get("status"),
		Tags:            tags,
		Authors:         authors,
		ReadState:       parseReadState(query.Get("readState")),
		MinRating:       parseOptionalFloat(query.Get("minRating")),
		MaxRating:       parseOptionalFloat(query.Get("maxRating")),
		MinProgress:     parseOptionalFloat(query.Get("minProgress")),
		MaxProgress:     parseOptionalFloat(query.Get("maxProgress")),
		AddedWithinDays: parseNonNegativeInt(query.Get("addedWithinDays")),
		Identification:  identified,
	}

	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	view, err := c.catalogue.Search(ctx, subject, reading.CatalogueSearch{
		LibraryID: libID, Filters: filters, Limit: int32(limit), Offset: int32(offset), SortBy: sortBy, Cursor: cursor,
	})
	if err != nil {
		slog.Error("Series search failed", "error", err)
		jsonError(w, http.StatusInternalServerError, "Failed to fetch series")
		return
	}
	items := view.Items
	if items == nil {
		items = []database.SearchSeriesPagedRow{}
	}
	jsonResponse(w, http.StatusOK, map[string]interface{}{
		"items": items, "total": view.Total, "page": page, "limit": limit, "next_cursor": view.NextCursor, "has_more": view.HasMore,
	})
}

func (c *ReaderHTTP) getRecentReadSeries(w http.ResponseWriter, r *http.Request) {
	libIDStr := r.URL.Query().Get("libraryId")
	if libIDStr == "" {
		jsonError(w, http.StatusBadRequest, "libraryId is required")
		return
	}
	libID, err := strconv.ParseInt(libIDStr, 10, 64)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid libraryId")
		return
	}

	// 与 /api/series/search 统一口径：limit 必须有上限，否则 limit=1000000 会让单请求物化整库。
	limit := int64(queryLimit(r, "limit", 10, maxSeriesPageLimit))

	ctx := r.Context()
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	view, err := c.catalogue.Recent(ctx, subject, libID, limit)
	if err != nil {
		slog.Error("GetRecentReadSeries Failed", "error", err)
		jsonError(w, http.StatusInternalServerError, "Failed to fetch recent read series")
		return
	}

	jsonResponse(w, http.StatusOK, map[string]interface{}{
		"items": view.Items,
	})
}

func (c *ReaderHTTP) getSeriesInfo(w http.ResponseWriter, r *http.Request) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid series ID")
		return
	}
	series, err := c.store.GetSeries(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusNotFound, "Series not found")
		return
	}
	jsonResponse(w, http.StatusOK, series)
}

func (c *ReaderHTTP) getSeriesTags(w http.ResponseWriter, r *http.Request) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid series ID")
		return
	}
	tags, err := c.store.GetTagsForSeries(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to get tags")
		return
	}
	jsonResponse(w, http.StatusOK, tags)
}

func (c *ReaderHTTP) getSeriesAuthors(w http.ResponseWriter, r *http.Request) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid series ID")
		return
	}
	authors, err := c.store.GetAuthorsForSeries(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to get authors")
		return
	}
	jsonResponse(w, http.StatusOK, authors)
}

func (c *ReaderHTTP) getSeriesLinks(w http.ResponseWriter, r *http.Request) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid series ID")
		return
	}
	links, err := c.store.GetLinksForSeries(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to get links")
		return
	}
	if links == nil {
		links = []database.SeriesLink{}
	}
	jsonResponse(w, http.StatusOK, links)
}

// getSeriesContext answers the series page's and the reader's whole view of one series.
func (c *ReaderHTTP) getSeriesContext(r *http.Request) (SeriesContextResponse, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesContextResponse{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SeriesContextResponse{}, err
	}
	out, err := c.context.Load(r.Context(), subject, seriesID)
	if err != nil {
		return SeriesContextResponse{}, err
	}
	failedTasks, err := c.failedRuns(r.Context(), out.FailedRuns)
	if err != nil {
		return SeriesContextResponse{}, err
	}
	return seriesContextOf(out, failedTasks), nil
}

func (c *ReaderHTTP) getSeriesContinueEndpoint(w http.ResponseWriter, r *http.Request) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid series ID")
		return
	}

	ctx := r.Context()
	if _, err := c.store.GetSeries(ctx, seriesID); err != nil {
		jsonError(w, http.StatusNotFound, "Series not found")
		return
	}

	subject, err := c.currentReadingSubject(r)
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid reading subject")
		return
	}
	view, err := c.books.SeriesBooks(ctx, subject, seriesID)
	if err != nil {
		slog.Error("Failed to fetch books for continue", "series_id", seriesID, "error", err)
		jsonError(w, http.StatusInternalServerError, "Failed to compute continue position")
		return
	}
	jsonResponse(w, http.StatusOK, view.Continue)
}

func (c *ReaderHTTP) getAllTags(w http.ResponseWriter, r *http.Request) {
	tags, err := c.store.GetAllTags(r.Context())
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch all tags")
		return
	}
	if tags == nil {
		tags = []database.Tag{}
	}
	jsonResponse(w, http.StatusOK, tags)
}

func (c *ReaderHTTP) getSeriesCustomFields(w http.ResponseWriter, r *http.Request) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid series ID")
		return
	}
	fields, err := c.store.ListSeriesCustomFields(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch custom fields")
		return
	}
	if fields == nil {
		fields = []database.SeriesCustomField{}
	}
	jsonResponse(w, http.StatusOK, fields)
}

func (c *ReaderHTTP) searchTags(w http.ResponseWriter, r *http.Request) {
	items, err := c.store.SearchTags(r.Context(), r.URL.Query().Get("q"), parseFacetSearchLimit(r))
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to search tags")
		return
	}
	if items == nil {
		items = []database.Tag{}
	}
	jsonResponse(w, http.StatusOK, items)
}

func (c *ReaderHTTP) getAllAuthors(w http.ResponseWriter, r *http.Request) {
	authors, err := c.store.GetAllAuthors(r.Context())
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch all authors")
		return
	}
	if authors == nil {
		authors = []database.Author{}
	}
	jsonResponse(w, http.StatusOK, authors)
}

func (c *ReaderHTTP) searchAuthors(w http.ResponseWriter, r *http.Request) {
	items, err := c.store.SearchAuthors(r.Context(), r.URL.Query().Get("q"), parseFacetSearchLimit(r))
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to search authors")
		return
	}
	if items == nil {
		items = []database.Author{}
	}
	jsonResponse(w, http.StatusOK, items)
}

func (c *ReaderHTTP) getSeriesByLibrary(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	libID, err := parseID(r, "libraryId")
	if err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid library ID")
		return
	}

	series, err := c.store.ListSeriesByLibrary(ctx, libID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch series")
		return
	}

	if series == nil {
		series = []database.ListSeriesByLibraryRow{}
	}
	jsonResponse(w, http.StatusOK, series)
}
