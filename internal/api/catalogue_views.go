// 阅读家庭目录读取的视图：书架上的系列、最近读过的系列、标签与作者，以及系列的自定义字段与这位读者的短评。

package api

import (
	"database/sql"
	"strings"
	"time"

	"yomifolio/internal/database"
)

// SeriesListItem is one series on a shelf: its own fields, its cover, and this reader's progress
// in it.
type SeriesListItem struct {
	ArrivalCount int64  `json:"arrival_count,omitempty"`
	ArrivalUnit  string `json:"arrival_unit,omitempty"`
	SeriesView
	// AuthorNames lists distinct filter values on library pages. Smart shelf previews and members omit this projection (null).
	AuthorNames *[]string `json:"author_names"`
	// CoverPath is the series cover under /api/thumbnails/, null when the series has none.
	CoverPath *string `json:"cover_path"`
	// ReadPages counts the pages this reader has read in the series.
	ReadPages      int64      `json:"read_pages"`
	LastReadAt     *time.Time `json:"last_read_at"`
	LastReadBookID *int64     `json:"last_read_book_id"`
	LastReadPage   *int64     `json:"last_read_page"`
}

// EmptyLibraryState describes a single library with no indexed series.
type EmptyLibraryState string

const (
	LibraryMissing    EmptyLibraryState = "missing"
	LibraryUnscanned  EmptyLibraryState = "unscanned"
	LibraryScanned    EmptyLibraryState = "empty"
	LibraryIncomplete EmptyLibraryState = "incomplete"
	LibraryScanning   EmptyLibraryState = "scanning"
)

// SeriesPage is one page of a library's series under the shelf's filters and order.
type SeriesPage struct {
	EmptyLibrary EmptyLibraryState `json:"empty_library,omitempty"`
	Items        []SeriesListItem  `json:"items"`
	// Total counts the series under the filters. A page read by cursor does not count them and
	// answers 0.
	Total int `json:"total"`
	Page  int `json:"page"`
	Limit int `json:"limit"`
	// NextCursor reads the page after this one in the same order; empty when the order has no
	// cursor or this is the last page.
	NextCursor string `json:"next_cursor"`
	HasMore    bool   `json:"has_more"`
}

// RecentSeries is a series this reader read lately: its own fields, its cover, and the book they
// read last with where they stopped in it.
type RecentSeries struct {
	SeriesView
	CoverPath    *string    `json:"cover_path"`
	RecentBookID int64      `json:"recent_book_id"`
	LastReadAt   *time.Time `json:"last_read_at"`
	LastReadPage *int64     `json:"last_read_page"`
}

// RecentSeriesList is a library's series this reader read lately, the latest first.
type RecentSeriesList struct {
	Items []RecentSeries `json:"items"`
}

// TagUsageView is a tag with how many series carry it.
type TagUsageView struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	SeriesCount int64  `json:"series_count"`
}

// SeriesCustomFieldView is one key and value the owner recorded on a series.
type SeriesCustomFieldView struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

func tagViews(tags []database.Tag) []TagView {
	out := make([]TagView, len(tags))
	for i, tag := range tags {
		out[i] = TagView{ID: tag.ID, Name: tag.Name}
	}
	return out
}

func authorViews(authors []database.Author) []AuthorView {
	out := make([]AuthorView, len(authors))
	for i, author := range authors {
		out[i] = AuthorView{ID: author.ID, Name: author.Name, Role: author.Role}
	}
	return out
}

func seriesListItemOf(row database.SearchSeriesPagedRow) SeriesListItem {
	series := row.Series
	// The row's aggregates shadow the series columns of the same name, which stay unread.
	series.IsFavorite = row.IsFavorite
	series.VolumeCount = int64(row.VolumeCount)
	series.TotalPages = int64(row.TotalPages.Float64)
	view := seriesViewOf(series)
	view.PersonalFavorite = row.PersonalFavorite
	return SeriesListItem{
		ArrivalCount: row.ArrivalCount, ArrivalUnit: row.ArrivalUnit, SeriesView: view, CoverPath: nonEmptyString(row.CoverPath), ReadPages: int64(row.ReadCount),
		LastReadAt: nullableTime(row.LastReadAt), LastReadBookID: nullableInt(row.LastReadBookID), LastReadPage: nullableInt(row.LastReadPage),
	}
}

func recentSeriesOf(row database.GetRecentReadSeriesRow) RecentSeries {
	series := database.Series{
		ID: row.ID, LibraryID: row.LibraryID, Name: row.Name, Title: row.Title, Summary: row.Summary,
		Publisher: row.Publisher, Status: row.Status, Rating: row.Rating, Language: row.Language,
		LockedFields: row.LockedFields, NameInitial: row.NameInitial, Path: row.Path, CreatedAt: row.CreatedAt,
		UpdatedAt: row.UpdatedAt, IsFavorite: row.IsFavorite, VolumeCount: row.VolumeCount, BookCount: row.BookCount,
		TotalPages: row.TotalPages, BookSortMode: row.BookSortMode,
	}
	return RecentSeries{
		SeriesView: seriesViewOf(series), CoverPath: nonEmptyString(row.CoverPath), RecentBookID: row.RecentBookID,
		LastReadAt: nullableTime(row.LastReadAt), LastReadPage: nullableInt(row.LastReadPage),
	}
}

// nonEmptyString is v, or nil when v is null or blank.
func nonEmptyString(v sql.NullString) *string {
	if !v.Valid || strings.TrimSpace(v.String) == "" {
		return nil
	}
	return &v.String
}

func nullableTime(v sql.NullTime) *time.Time {
	if !v.Valid {
		return nil
	}
	return &v.Time
}
