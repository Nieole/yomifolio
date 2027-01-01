// 阅读家庭下发给浏览器的读视图：书、系列与它的标签、作者、链接、分卷，以及系列上下文。
// 视图是本家庭自己的纯结构体，可空字段是指针，编码成 null。

package api

import (
	"database/sql"
	"strings"
	"time"

	"yomifolio/internal/booksort"
	"yomifolio/internal/database"
	"yomifolio/internal/reading"
	"yomifolio/internal/seriescontext"
)

// BookView is a book as typed routes answer it: what the reader shows about the book and this
// reader's progress in it. Paths, sizes, hashes and fingerprints stay on the server; has_cover says
// whether the cover endpoint has an image for it.
type BookView struct {
	ID             int64     `json:"id"`
	SeriesID       int64     `json:"series_id"`
	Name           string    `json:"name"`
	Title          *string   `json:"title"`
	Volume         string    `json:"volume"`
	PageCount      int64     `json:"page_count"`
	LastReadPage   *int64    `json:"last_read_page"`
	IsRead         bool      `json:"is_read"`
	HasCover       bool      `json:"has_cover"`
	FileModifiedAt time.Time `json:"file_modified_at"`
}

// SeriesBookSortMode identifies the persistent book ordering strategy of a series.
type SeriesBookSortMode string

const (
	SeriesBookSortModeAuto       SeriesBookSortMode = SeriesBookSortMode(booksort.ModeAuto)
	SeriesBookSortModeNatural    SeriesBookSortMode = SeriesBookSortMode(booksort.ModeNatural)
	SeriesBookSortModeModifiedAt SeriesBookSortMode = SeriesBookSortMode(booksort.ModeModifiedAt)
	SeriesBookSortModeManual     SeriesBookSortMode = SeriesBookSortMode(booksort.ModeManual)
)

// SeriesView is a series' own fields.
type SeriesView struct {
	PersonalFavorite bool     `json:"personal_favorite,omitempty"`
	ID               int64    `json:"id"`
	LibraryID        int64    `json:"library_id"`
	Name             string   `json:"name"`
	Title            *string  `json:"title"`
	Summary          *string  `json:"summary"`
	Publisher        *string  `json:"publisher"`
	Status           *string  `json:"status"`
	Rating           *float64 `json:"rating"`
	Language         *string  `json:"language"`
	// LockedFields names the fields metadata writes leave alone, comma separated.
	LockedFields *string            `json:"locked_fields"`
	NameInitial  string             `json:"name_initial"`
	Path         string             `json:"path"`
	CreatedAt    time.Time          `json:"created_at"`
	UpdatedAt    time.Time          `json:"updated_at"`
	IsFavorite   bool               `json:"is_favorite"`
	VolumeCount  int64              `json:"volume_count"`
	BookCount    int64              `json:"book_count"`
	TotalPages   int64              `json:"total_pages"`
	BookSortMode SeriesBookSortMode `json:"book_sort_mode"`
}

// TagView is one tag of a series.
type TagView struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// AuthorView is one author of a series with the role they had in it.
type AuthorView struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
	Role string `json:"role"`
}

// SeriesLinkView is one external link of a series.
type SeriesLinkView struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
	URL  string `json:"url"`
}

// SeriesVolumeSummary is one volume of a series: the books filed under the volume name, in reading
// order, with their page totals and the first of them that has a cover.
type SeriesVolumeSummary struct {
	Name        string  `json:"name"`
	BookCount   int     `json:"book_count"`
	TotalPages  int64   `json:"total_pages"`
	ReadPages   int64   `json:"read_pages"`
	CoverBookID *int64  `json:"cover_book_id"`
	BookIDs     []int64 `json:"book_ids"`
}

// SeriesContinue is where this reader stands in a series: the book to continue with, the one read
// last, and the read totals.
type SeriesContinue struct {
	// NextUnreadBookID is null once every book is read.
	NextUnreadBookID *int64 `json:"next_unread_book_id"`
	// LastReadBookID, LastReadPage and LastReadAt are null before this reader opens a book of the series.
	LastReadBookID *int64     `json:"last_read_book_id"`
	LastReadPage   *int64     `json:"last_read_page"`
	LastReadAt     *time.Time `json:"last_read_at"`
	TotalBooks     int        `json:"total_books"`
	ReadBooks      int        `json:"read_books"`
	TotalPages     int64      `json:"total_pages"`
	ReadPages      int64      `json:"read_pages"`
}

// SeriesContextResponse is everything the series page and the reader read about one series.
// Books are in reading order (booksort), and each volume names its books in that order.
type SeriesContextResponse struct {
	Series            SeriesView              `json:"series"`
	Books             []BookView              `json:"books"`
	Tags              []TagView               `json:"tags"`
	Authors           []AuthorView            `json:"authors"`
	Links             []SeriesLinkView        `json:"links"`
	Volumes           []SeriesVolumeSummary   `json:"volumes"`
	Relations         []SeriesRelation        `json:"relations"`
	MetadataReview    MetadataReviewResponse  `json:"metadata_review"`
	MetadataSummary   SeriesMetadataSummary   `json:"metadata_summary"`
	FailedTasks       []RunSnapshot           `json:"failed_tasks"`
	FailedTaskSummary SeriesFailedTaskSummary `json:"failed_task_summary"`
	Continue          SeriesContinue          `json:"continue"`
	// MetadataVersion 是本次下发的元数据版本，用户按下保存时原样带回（见 seriesmeta.Version）。
	MetadataVersion string `json:"metadata_version"`
}

// SeriesFailedTaskSummary counts the series' failed runs and says when the latest one failed.
type SeriesFailedTaskSummary struct {
	Count int `json:"count"`
	// LatestAt is null when no run failed.
	LatestAt *time.Time `json:"latest_at"`
}

// SeriesMetadataSummary counts the series' pending metadata proposals and recorded field sources.
type SeriesMetadataSummary struct {
	PendingReviewCount int `json:"pending_review_count"`
	ProvenanceCount    int `json:"provenance_count"`
}

func bookViewOf(view reading.BookView) BookView {
	facts, state := view.Facts, view.State
	return BookView{
		ID: facts.ID, SeriesID: facts.SeriesID, Name: facts.Name, Title: nullableString(facts.Title),
		Volume: facts.Volume, PageCount: facts.PageCount, LastReadPage: nullableInt(state.LastReadPage),
		IsRead: state.IsRead, HasCover: facts.CoverPath.Valid && strings.TrimSpace(facts.CoverPath.String) != "",
		FileModifiedAt: facts.FileModifiedAt,
	}
}

func seriesViewOf(series database.Series) SeriesView {
	return SeriesView{
		ID: series.ID, LibraryID: series.LibraryID, Name: series.Name,
		Title: nullableString(series.Title), Summary: nullableString(series.Summary),
		Publisher: nullableString(series.Publisher), Status: nullableString(series.Status),
		Rating: nullableFloat(series.Rating), Language: nullableString(series.Language),
		LockedFields: nullableString(series.LockedFields), NameInitial: series.NameInitial, Path: series.Path,
		CreatedAt: series.CreatedAt, UpdatedAt: series.UpdatedAt, IsFavorite: series.IsFavorite,
		VolumeCount: series.VolumeCount, BookCount: series.BookCount, TotalPages: series.TotalPages,
		BookSortMode: SeriesBookSortMode(booksort.NormalizeMode(series.BookSortMode)),
	}
}

func seriesContinueOf(c reading.Continue) SeriesContinue {
	view := SeriesContinue{
		NextUnreadBookID: nonZeroID(c.NextUnreadBookID), LastReadBookID: nonZeroID(c.LastReadBookID),
		LastReadAt: c.LastReadAt, TotalBooks: c.TotalBooks, ReadBooks: c.ReadBooks,
		TotalPages: c.TotalPages, ReadPages: c.ReadPages,
	}
	if view.LastReadBookID != nil {
		page := c.LastReadPage
		view.LastReadPage = &page
	}
	return view
}

func seriesContextOf(out seriescontext.Result, failedTasks []RunSnapshot) SeriesContextResponse {
	view := SeriesContextResponse{
		Series:            seriesViewOf(out.Series),
		Books:             make([]BookView, len(out.Books.Books)),
		Tags:              make([]TagView, len(out.Tags)),
		Authors:           make([]AuthorView, len(out.Authors)),
		Links:             make([]SeriesLinkView, len(out.Links)),
		Relations:         out.Relations,
		MetadataReview:    metadataReviewResponseFrom(out.Proposals),
		MetadataSummary:   SeriesMetadataSummary{PendingReviewCount: out.PendingReviews, ProvenanceCount: out.ProvenanceCount},
		FailedTasks:       failedTasks,
		FailedTaskSummary: SeriesFailedTaskSummary{Count: len(out.FailedRuns), LatestAt: out.LatestFailure},
		Continue:          seriesContinueOf(out.Books.Continue),
		MetadataVersion:   out.MetadataVersion,
	}
	for i, book := range out.Books.Books {
		view.Books[i] = bookViewOf(book)
	}
	for i, tag := range out.Tags {
		view.Tags[i] = TagView{ID: tag.ID, Name: tag.Name}
	}
	for i, author := range out.Authors {
		view.Authors[i] = AuthorView{ID: author.ID, Name: author.Name, Role: author.Role}
	}
	for i, link := range out.Links {
		view.Links[i] = SeriesLinkView{ID: link.ID, Name: link.Name, URL: link.Url}
	}
	for _, volume := range seriescontext.Volumes(out.Books.Books) {
		summary := SeriesVolumeSummary{Name: volume.Name, BookCount: volume.BookCount, TotalPages: volume.TotalPages, ReadPages: volume.ReadPages, BookIDs: volume.BookIDs}
		if volume.CoverBookID != 0 {
			cover := volume.CoverBookID
			summary.CoverBookID = &cover
		}
		view.Volumes = append(view.Volumes, summary)
	}
	return view
}

func nullableString(v sql.NullString) *string {
	if !v.Valid {
		return nil
	}
	return &v.String
}

func nullableInt(v sql.NullInt64) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}

func nullableFloat(v sql.NullFloat64) *float64 {
	if !v.Valid {
		return nil
	}
	return &v.Float64
}
