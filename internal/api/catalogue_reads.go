// 阅读家庭经 adapter 登记的目录读取：书架分页、全局搜索、系列自身字段与它的标签、作者、链接、自定义字段，
// 这位读者的短评与在系列里读到哪儿，以及全库的标签与作者。

package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"net/http"
	"slices"
	"strings"

	"yomifolio/internal/application/identification"
	"yomifolio/internal/database"
	"yomifolio/internal/reading"
	"yomifolio/internal/task"
)

// errSeriesNotFound is a series ID no series has.
var errSeriesNotFound = errors.New("series not found")

// errIdentificationFilterDenied refuses a reader who is not an administrator a shelf filtered by
// identification status.
var errIdentificationFilterDenied = errors.New("only an administrator filters series by identification")

// searchSeriesPaged answers a page of a library's series (libraryId=0: every library's) under the
// shelf's filters.
func (c *ReaderHTTP) searchSeriesPaged(r *http.Request) (SeriesPage, error) {
	ctx := r.Context()
	libID, err := requiredQueryInt(r, "libraryId", 0, math.MaxInt64)
	if err != nil {
		return SeriesPage{}, err
	}

	filters, err := shelfFilters(r)
	if err != nil {
		return SeriesPage{}, err
	}
	sortBy, err := shelfSort(r)
	if err != nil {
		return SeriesPage{}, err
	}
	// limit 与 page 都有上界：limit=1000000 会让本端点物化整库；page 无上界时 (page-1)*limit 会溢出。
	limit, err := parseQueryInt(r, "limit", 50, 1, maxSeriesPageLimit)
	if err != nil {
		return SeriesPage{}, err
	}
	page, err := parseQueryInt(r, "page", 1, 1, maxPageNumber)
	if err != nil {
		return SeriesPage{}, err
	}
	offset := int(pageOffset(page, limit))

	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SeriesPage{}, err
	}
	// 游标是服务端发的：换了排序或筛选而用不上的，按 offset 分页取这一页（database.ErrSeriesCursorUnusable）。
	view, err := c.catalogue.Search(ctx, subject, reading.CatalogueSearch{
		LibraryID: libID, Filters: filters, Limit: int32(limit), Offset: int32(offset),
		SortBy: sortBy, Cursor: strings.TrimSpace(r.URL.Query().Get("cursor")),
	})
	if err != nil {
		return SeriesPage{}, err
	}
	out := SeriesPage{Items: make([]SeriesListItem, len(view.Items)), Total: view.Total, Page: page, Limit: limit, NextCursor: view.NextCursor, HasMore: view.HasMore}
	if len(view.Items) == 0 {
		if libID > 0 && view.Total == 0 {
			out.EmptyLibrary, err = c.emptyLibraryState(ctx, libID)
			if err != nil {
				return SeriesPage{}, err
			}
		}
		return out, nil
	}
	ids := make([]int64, len(view.Items))
	for i, row := range view.Items {
		ids[i] = row.Series.ID
	}
	authors, err := c.store.ListAuthorsBySeriesIDs(ctx, ids)
	if err != nil {
		return SeriesPage{}, err
	}
	names := make(map[int64][]string)
	for _, author := range authors {
		if !slices.Contains(names[author.SeriesID], author.Name) {
			names[author.SeriesID] = append(names[author.SeriesID], author.Name)
		}
	}
	for i, row := range view.Items {
		out.Items[i] = seriesListItemOf(row)
		values := append([]string{}, names[row.Series.ID]...)
		out.Items[i].AuthorNames = &values
	}
	return out, nil
}

// shelfFilters reads the shelf's filters off the query. The ranges are a smart shelf's: rating 0 to
// 10, progress 0 to 100 percent, added within 1 to 3650 days.
func shelfFilters(r *http.Request) (reading.CatalogueFilters, error) {
	query := r.URL.Query()
	filters := reading.CatalogueFilters{Keyword: query.Get("q"), Letter: query.Get("letter"), Status: query.Get("status")}
	if tag := query.Get("tag"); tag != "" {
		filters.Tags = []string{tag}
	} else if tags := query.Get("tags"); tags != "" {
		filters.Tags = strings.Split(tags, ",")
	}
	if author := query.Get("author"); author != "" {
		filters.Authors = []string{author}
	} else if authors := query.Get("authors"); authors != "" {
		filters.Authors = strings.Split(authors, ",")
	}
	var err error
	if filters.PersonalFavorites, err = parseQueryBool(r, "personalFavorites"); err != nil {
		return filters, err
	}
	if filters.StaffPicks, err = parseQueryBool(r, "staffPicks"); err != nil {
		return filters, err
	}
	if filters.Recent, err = parseQueryChoice(r, "recent", "added", "updated"); err != nil {
		return filters, err
	}
	// Only an administrator filters by identification status: identification is the owner's
	// maintenance view.
	if filters.Identification, err = parseQueryChoice(r, "identification", identification.Statuses()...); err != nil {
		return filters, err
	}
	if filters.Identification != "" {
		if user, ok := userFromContext(r.Context()); !ok || !user.IsAdmin() {
			return filters, errIdentificationFilterDenied
		}
	}
	readState, err := parseQueryChoice(r, "readState", database.SeriesReadStates()...)
	if err != nil {
		return filters, err
	}
	filters.ReadState = string(readState)
	for _, bound := range []struct {
		name        string
		into        **float64
		least, most float64
	}{
		{"minRating", &filters.MinRating, 0, 10},
		{"maxRating", &filters.MaxRating, 0, 10},
		{"minProgress", &filters.MinProgress, 0, 100},
		{"maxProgress", &filters.MaxProgress, 0, 100},
	} {
		if *bound.into, err = parseQueryFloat(r, bound.name, bound.least, bound.most); err != nil {
			return filters, err
		}
	}
	filters.AddedWithinDays, err = parseQueryInt(r, "addedWithinDays", 0, 1, 3650)
	return filters, err
}

// shelfSort reads the shelf's order, a field and a direction such as name_asc; by name when left out.
func shelfSort(r *http.Request) (string, error) {
	raw := strings.TrimSpace(r.URL.Query().Get("sortBy"))
	if raw == "" {
		return "", nil
	}
	field, dir, _ := strings.Cut(raw, "_")
	if !slices.Contains(database.SeriesSortFields(), database.SeriesSortField(field)) || (dir != "asc" && dir != "desc") {
		return "", fmt.Errorf("%w: sortBy %q", errInvalidQuery, raw)
	}
	return raw, nil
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
	libID, err := requiredQueryInt(r, "libraryId", 0, math.MaxInt64)
	if err != nil {
		return RecentSeriesList{}, err
	}
	limit, err := parseQueryInt(r, "limit", int64(10), 1, maxSeriesPageLimit)
	if err != nil {
		return RecentSeriesList{}, err
	}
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
	limit, err := facetSearchLimit(r)
	if err != nil {
		return nil, err
	}
	tags, err := c.store.SearchTags(r.Context(), r.URL.Query().Get("q"), limit)
	return tagViews(tags), err
}

// getAllAuthors answers every author by name.
func (c *ReaderHTTP) getAllAuthors(r *http.Request) ([]AuthorView, error) {
	authors, err := c.store.GetAllAuthors(r.Context())
	return authorViews(authors), err
}

// searchAuthors answers the authors whose name holds q, the most credited first, one per name.
func (c *ReaderHTTP) searchAuthors(r *http.Request) ([]AuthorView, error) {
	limit, err := facetSearchLimit(r)
	if err != nil {
		return nil, err
	}
	authors, err := c.store.SearchAuthors(r.Context(), r.URL.Query().Get("q"), limit)
	return authorViews(authors), err
}

// facetSearchLimit reads how many tags or authors a facet search lists: 1 to 100, 30 when left out.
func facetSearchLimit(r *http.Request) (int, error) {
	return parseQueryInt(r, "limit", 30, 1, 100)
}

// emptyLibraryState distinguishes a missing target from an empty shelf without exposing task details.
func (c *ReaderHTTP) emptyLibraryState(ctx context.Context, id int64) (EmptyLibraryState, error) {
	count, err := c.store.CountSeriesByLibrary(ctx, id)
	if err != nil || count > 0 {
		return "", err
	}
	if _, err = c.store.GetLibrary(ctx, id); errors.Is(err, sql.ErrNoRows) {
		return LibraryMissing, nil
	} else if err != nil {
		return "", err
	}
	runs, err := c.runs.ListSnapshots(ctx, task.RunFilter{Types: []task.Type{"scan_library"}, Scope: task.ScopeLibrary, ScopeID: &id, Order: task.OrderIDDesc, Limit: 1})
	if err != nil {
		return "", err
	}
	if len(runs) == 0 {
		return LibraryUnscanned, nil
	}
	status := runs[0].Run.Status
	if status == task.StatusCompleted {
		return LibraryScanned, nil
	}
	if status.IsTerminal() {
		return LibraryIncomplete, nil
	}
	return LibraryScanning, nil
}

func (c *ReaderHTTP) matchingSeriesIDs(r *http.Request) ([]int64, error) {
	libID, err := requiredQueryInt(r, "libraryId", 0, math.MaxInt64)
	if err != nil {
		return nil, err
	}
	filters, err := shelfFilters(r)
	if err != nil {
		return nil, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return nil, err
	}
	return c.catalogue.MatchingSeriesIDs(r.Context(), subject, libID, filters)
}
