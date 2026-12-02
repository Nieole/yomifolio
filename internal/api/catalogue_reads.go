// 阅读家庭经 adapter 登记的目录读取：书架分页、全局搜索、系列自身字段与它的标签、作者、链接、自定义字段，
// 这位读者的短评与在系列里读到哪儿，以及全库的标签与作者。

package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"yomifolio/internal/application/identification"
	"yomifolio/internal/database"
	"yomifolio/internal/reading"
)

// identificationStatuses are the identification statuses the library filter accepts. Only an
// administrator may filter by them: identification is the owner's maintenance view.
var identificationStatuses = []string{identification.StatusUnprocessed, identification.StatusIdentified, identification.StatusAwaitingOwner,
	identification.StatusNeedsRecheck, identification.StatusNotFound, identification.StatusOwnerReviewed}

// errSeriesNotFound is a series ID no series has.
var errSeriesNotFound = errors.New("series not found")

// errIdentificationFilterDenied refuses a reader who is not an administrator a shelf filtered by
// identification status.
var errIdentificationFilterDenied = errors.New("only an administrator filters series by identification")

// searchSeriesPaged answers a page of a library's series under the shelf's filters.
func (c *ReaderHTTP) searchSeriesPaged(r *http.Request) (SeriesPage, error) {
	ctx := r.Context()
	query := r.URL.Query()
	libID, err := requiredQueryInt64(r, "libraryId")
	if err != nil {
		return SeriesPage{}, err
	}

	// 上限保护：limit 只有下限校验时，一个 limit=1000000 就能让本端点物化并 JSON 编码整库
	// (~24 列含 summary 长文本) 的全部系列，等同单请求 OOM/超时。UI 最大页大小为 100，200 留足余量。
	limit := queryLimit(r, "limit", 50, maxSeriesPageLimit)
	// page 同样必须钳制：无上界时 (page-1)*limit 会溢出，offset 再经 int32 截断成 0，
	// 极大页码会静默返回第一页而不是空页。
	page := queryPage(r, "page")
	offset := int(pageOffset(page, limit))

	var tags []string
	if tagsParam := query.Get("tags"); tagsParam != "" {
		tags = strings.Split(tagsParam, ",")
	}
	var authors []string
	if authorsParam := query.Get("authors"); authorsParam != "" {
		authors = strings.Split(authorsParam, ",")
	}

	identified := strings.TrimSpace(query.Get("identification"))
	if identified != "" {
		if !slices.Contains(identificationStatuses, identified) {
			return SeriesPage{}, fmt.Errorf("%w: identification %q", errInvalidQuery, identified)
		}
		if user, ok := userFromContext(ctx); !ok || !user.IsAdmin() {
			return SeriesPage{}, errIdentificationFilterDenied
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
		return SeriesPage{}, err
	}
	view, err := c.catalogue.Search(ctx, subject, reading.CatalogueSearch{
		LibraryID: libID, Filters: filters, Limit: int32(limit), Offset: int32(offset),
		SortBy: query.Get("sortBy"), Cursor: strings.TrimSpace(query.Get("cursor")),
	})
	if err != nil {
		return SeriesPage{}, err
	}
	out := SeriesPage{Items: make([]SeriesListItem, len(view.Items)), Total: view.Total, Page: page, Limit: limit, NextCursor: view.NextCursor, HasMore: view.HasMore}
	for i, row := range view.Items {
		out.Items[i] = seriesListItemOf(row)
	}
	return out, nil
}

// getSeriesInfo answers a series' own fields.
func (c *ReaderHTTP) getSeriesInfo(r *http.Request) (SeriesView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesView{}, err
	}
	series, err := c.seriesOf(r.Context(), seriesID)
	if err != nil {
		return SeriesView{}, err
	}
	return seriesViewOf(series), nil
}

// seriesOf reads the series seriesID; a series that is not there is errSeriesNotFound.
func (c *ReaderHTTP) seriesOf(ctx context.Context, seriesID int64) (database.Series, error) {
	return seriesFound(c.store.GetSeries(ctx, seriesID))
}

// seriesFound passes a series read on, naming a series that is not there errSeriesNotFound.
func seriesFound(series database.Series, err error) (database.Series, error) {
	if errors.Is(err, sql.ErrNoRows) {
		return database.Series{}, fmt.Errorf("%w: %w", errSeriesNotFound, err)
	}
	return series, err
}

// getSeriesTags answers a series' tags by name.
func (c *ReaderHTTP) getSeriesTags(r *http.Request) ([]TagView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return nil, err
	}
	tags, err := c.store.GetTagsForSeries(r.Context(), seriesID)
	return tagViews(tags), err
}

// getSeriesAuthors answers a series' authors by role and name.
func (c *ReaderHTTP) getSeriesAuthors(r *http.Request) ([]AuthorView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return nil, err
	}
	authors, err := c.store.GetAuthorsForSeries(r.Context(), seriesID)
	return authorViews(authors), err
}

// getSeriesLinks answers a series' external links in the order they were added.
func (c *ReaderHTTP) getSeriesLinks(r *http.Request) ([]SeriesLinkView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return nil, err
	}
	links, err := c.store.GetLinksForSeries(r.Context(), seriesID)
	out := make([]SeriesLinkView, len(links))
	for i, link := range links {
		out[i] = SeriesLinkView{ID: link.ID, Name: link.Name, URL: link.Url}
	}
	return out, err
}

// getSeriesCustomFields answers a series' custom fields by key.
func (c *ReaderHTTP) getSeriesCustomFields(r *http.Request) ([]SeriesCustomFieldView, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return nil, err
	}
	fields, err := c.store.ListSeriesCustomFields(r.Context(), seriesID)
	out := make([]SeriesCustomFieldView, len(fields))
	for i, field := range fields {
		out[i] = SeriesCustomFieldView{Key: field.Key, Value: field.Value}
	}
	return out, err
}

// getSeriesContinue answers where this reader stands in a series.
func (c *ReaderHTTP) getSeriesContinue(r *http.Request) (SeriesContinue, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesContinue{}, err
	}
	ctx := r.Context()
	if _, err := c.seriesOf(ctx, seriesID); err != nil {
		return SeriesContinue{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SeriesContinue{}, err
	}
	view, err := c.books.SeriesBooks(ctx, subject, seriesID)
	if err != nil {
		return SeriesContinue{}, err
	}
	return seriesContinueOf(view.Continue), nil
}

// getRecentReadSeries answers a library's series this reader read lately, the latest first.
func (c *ReaderHTTP) getRecentReadSeries(r *http.Request) (RecentSeriesList, error) {
	libID, err := requiredQueryInt64(r, "libraryId")
	if err != nil {
		return RecentSeriesList{}, err
	}
	// 与 /api/series/search 统一口径：limit 必须有上限，否则 limit=1000000 会让单请求物化整库。
	limit := int64(queryLimit(r, "limit", 10, maxSeriesPageLimit))
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return RecentSeriesList{}, err
	}
	view, err := c.catalogue.Recent(r.Context(), subject, libID, limit)
	if err != nil {
		return RecentSeriesList{}, err
	}
	out := RecentSeriesList{Items: make([]RecentSeries, len(view.Items))}
	for i, row := range view.Items {
		out.Items[i] = recentSeriesOf(row)
	}
	return out, nil
}

// getAllTags answers every tag by name, with how many series carry it.
func (c *ReaderHTTP) getAllTags(r *http.Request) ([]TagUsageView, error) {
	tags, err := c.store.GetAllTags(r.Context())
	out := make([]TagUsageView, len(tags))
	for i, tag := range tags {
		out[i] = TagUsageView{ID: tag.ID, Name: tag.Name, SeriesCount: tag.SeriesCount}
	}
	return out, err
}

// searchTags answers the tags whose name holds q, the most used first.
func (c *ReaderHTTP) searchTags(r *http.Request) ([]TagView, error) {
	tags, err := c.store.SearchTags(r.Context(), r.URL.Query().Get("q"), parseFacetSearchLimit(r))
	return tagViews(tags), err
}

// getAllAuthors answers every author by name.
func (c *ReaderHTTP) getAllAuthors(r *http.Request) ([]AuthorView, error) {
	authors, err := c.store.GetAllAuthors(r.Context())
	return authorViews(authors), err
}

// searchAuthors answers the authors whose name holds q, the most credited first, one per name.
func (c *ReaderHTTP) searchAuthors(r *http.Request) ([]AuthorView, error) {
	authors, err := c.store.SearchAuthors(r.Context(), r.URL.Query().Get("q"), parseFacetSearchLimit(r))
	return authorViews(authors), err
}
