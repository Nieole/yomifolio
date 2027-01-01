// 仪表盘与统计页的读视图：书库概览、活动热力图、继续阅读、推荐，以及这位读者的连续天数、阅读时长与期间回顾。

package api

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/reading"
)

// DashboardStats is the dashboard's overview: the library's size, shared by every reader, and this
// reader's own reading.
type DashboardStats struct {
	TotalSeries int `json:"total_series"`
	TotalBooks  int `json:"total_books"`
	ReadBooks   int `json:"read_books"`
	TotalPages  int `json:"total_pages"`
	// ActiveDays7 counts the days of the last seven the reader read on, as the heatmap shows them.
	ActiveDays7  int           `json:"active_days_7"`
	LibrarySizes []LibrarySize `json:"library_sizes"`
}

// LibrarySize is how many bytes a library's books take.
type LibrarySize struct {
	LibraryID   int64  `json:"library_id"`
	LibraryName string `json:"library_name"`
	TotalSize   int64  `json:"total_size"`
}

// ActivityDay is the pages the reader read on one local calendar day (YYYY-MM-DD).
type ActivityDay struct {
	Date      string `json:"date"`
	PageCount int    `json:"page_count"`
}

// ContinueReadingItem identifies a resumable book or the next unread book.
type ContinueReadingItem struct {
	SeriesID     int64      `json:"series_id"`
	SeriesName   string     `json:"series_name"`
	BookID       int64      `json:"book_id"`
	BookName     string     `json:"book_name"`
	BookTitle    *string    `json:"book_title"`
	CoverPath    string     `json:"cover_path"`
	LastReadPage *int64     `json:"last_read_page"`
	LastReadAt   *time.Time `json:"last_read_at"`
	PageCount    int64      `json:"page_count"`
}

// Recommendation is a related series or a personalized pick.
type Recommendation struct {
	RelationType     string `json:"relation_type,omitempty"`
	SourceSeriesName string `json:"source_series_name,omitempty"`
	SeriesID         int64  `json:"series_id"`
	Reason           string `json:"reason"`
	Title            string `json:"title"`
	CoverPath        string `json:"cover_path"`
}

// ReadingStreak is the reader's current and longest run of consecutive reading days.
type ReadingStreak struct {
	Current int `json:"current"`
	Longest int `json:"longest"`
}

// ReadingTimeStats is the reader's total active reading time and the books they spent most of it on.
type ReadingTimeStats struct {
	TotalSeconds int64             `json:"total_seconds"`
	Top          []BookReadingTime `json:"top"`
}

// BookReadingTime is the reader's active reading time in one book.
type BookReadingTime struct {
	BookID       int64  `json:"book_id"`
	BookName     string `json:"book_name"`
	BookTitle    string `json:"book_title"`
	SeriesID     int64  `json:"series_id"`
	SeriesName   string `json:"series_name"`
	TotalSeconds int64  `json:"total_seconds"`
}

// PeriodStats reviews the reader's reading in one year or one month of it.
type PeriodStats struct {
	Pages          int64             `json:"pages"`
	ReadSeconds    int64             `json:"read_seconds"`
	ActiveDays     int64             `json:"active_days"`
	BooksTouched   int64             `json:"books_touched"`
	BooksCompleted int64             `json:"books_completed"`
	TopSeries      []PeriodTopSeries `json:"top_series"`
}

// PeriodTopSeries is a series the reader read the most pages of in the period.
type PeriodTopSeries struct {
	SeriesID   int64  `json:"series_id"`
	SeriesName string `json:"series_name"`
	Pages      int64  `json:"pages"`
}

// mountInsights serves the dashboard and stats panels under /api.
func (c *ReaderHTTP) mountInsights(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/recommendations", http.StatusOK, readerRefusals, c.getRecommendations)
	jsonRoute(r, http.MethodGet, "/stats/dashboard", http.StatusOK, readerRefusals, c.getDashboardStats)
	jsonRoute(r, http.MethodGet, "/stats/activity-heatmap", http.StatusOK, readerRefusals, c.getActivityHeatmap)
	jsonRoute(r, http.MethodGet, "/stats/recent-read", http.StatusOK, readerRefusals, c.getRecentReadAll)
	jsonRoute(r, http.MethodGet, "/history", http.StatusOK, readerRefusals, c.history)
	jsonRoute(r, http.MethodDelete, "/history/{bookId}", http.StatusOK, readerRefusals, c.removeHistoryBook)
	jsonRoute(r, http.MethodGet, "/stats/recommendations", http.StatusOK, readerRefusals, c.getRecommendations)
	jsonRoute(r, http.MethodGet, "/stats/streak", http.StatusOK, readerRefusals, c.getReadingStreak)
	jsonRoute(r, http.MethodGet, "/stats/reading-time", http.StatusOK, readerRefusals, c.getReadingTimeStats)
	jsonRoute(r, http.MethodGet, "/stats/period", http.StatusOK, readerRefusals, c.getPeriodStats)
}

func (c *ReaderHTTP) getDashboardStats(r *http.Request) (DashboardStats, error) {
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return DashboardStats{}, err
	}
	stats, err := c.stats.Load(r.Context(), c.store, subject)
	if err != nil {
		return DashboardStats{}, fmt.Errorf("load dashboard stats: %w", err)
	}
	sizes := make([]LibrarySize, 0, len(stats.LibrarySizes))
	if user, ok := userFromContext(r.Context()); ok && user.IsAdmin() {
		for _, size := range stats.LibrarySizes {
			sizes = append(sizes, LibrarySize(size))
		}
	}
	return DashboardStats{TotalSeries: stats.TotalSeries, TotalBooks: stats.TotalBooks, ReadBooks: stats.ReadBooks, TotalPages: stats.TotalPages, ActiveDays7: stats.ActiveDays7, LibrarySizes: sizes}, nil
}

// getActivityHeatmap answers the reader's pages per day over the last weeks (1 to 52, 16 when not
// given).
func (c *ReaderHTTP) getActivityHeatmap(r *http.Request) ([]ActivityDay, error) {
	weeks, err := parseQueryInt(r, "weeks", 16, 1, 52)
	if err != nil {
		return nil, err
	}
	offset := fmt.Sprintf("-%d days", weeks*7)
	// A signed-in reader reads their own activity; without accounts the global activity stands in.
	if uid := c.currentUserID(r); uid > 0 {
		days, err := c.store.GetUserActivityHeatmap(r.Context(), uid, offset)
		if err != nil {
			return nil, fmt.Errorf("load activity heatmap of user %d: %w", uid, err)
		}
		out := make([]ActivityDay, 0, len(days))
		for _, day := range days {
			out = append(out, ActivityDay(day))
		}
		return out, nil
	}
	// The lower bound is the local calendar day computed here: activity dates are local days
	// (database.ActivityDayKey), and SQLite's DATE('now', ?) would count in UTC.
	rows, err := c.store.GetActivityHeatmap(r.Context(), database.HeatmapSinceDate(offset))
	if err != nil {
		return nil, fmt.Errorf("load activity heatmap: %w", err)
	}
	out := make([]ActivityDay, 0, len(rows))
	for _, row := range rows {
		out = append(out, ActivityDay{Date: row.Date, PageCount: int(row.PageCount.Float64)})
	}
	return out, nil
}

// getReadingStreak answers the reader's reading streak; without accounts there is none.
func (c *ReaderHTTP) getReadingStreak(r *http.Request) (ReadingStreak, error) {
	uid := c.currentUserID(r)
	if uid == 0 {
		return ReadingStreak{}, nil
	}
	current, longest, err := c.store.GetUserReadingStreak(r.Context(), uid)
	if err != nil {
		return ReadingStreak{}, fmt.Errorf("load reading streak of user %d: %w", uid, err)
	}
	return ReadingStreak{Current: current, Longest: longest}, nil
}

// getReadingTimeStats answers the reader's reading time with the limit (1 to 100, 10 when not given)
// books they spent most of it on; without accounts there is none.
func (c *ReaderHTTP) getReadingTimeStats(r *http.Request) (ReadingTimeStats, error) {
	limit, err := parseQueryInt(r, "limit", 10, 1, 100)
	if err != nil {
		return ReadingTimeStats{}, err
	}
	uid := c.currentUserID(r)
	if uid == 0 {
		return ReadingTimeStats{}, nil
	}
	total, err := c.store.GetUserTotalReadingTime(r.Context(), uid)
	if err != nil {
		return ReadingTimeStats{}, fmt.Errorf("load reading time of user %d: %w", uid, err)
	}
	top, err := c.store.GetUserBookReadingTimeTop(r.Context(), uid, limit)
	if err != nil {
		return ReadingTimeStats{}, fmt.Errorf("load reading time ranking of user %d: %w", uid, err)
	}
	out := ReadingTimeStats{TotalSeconds: total, Top: make([]BookReadingTime, 0, len(top))}
	for _, book := range top {
		out.Top = append(out.Top, BookReadingTime(book))
	}
	return out, nil
}

// getPeriodStats reviews the reader's year (1 to 9999, the current one by the server's local calendar
// when not given), or one month of it (1 to 12; 0 or not given is the whole year).
func (c *ReaderHTTP) getPeriodStats(r *http.Request) (PeriodStats, error) {
	// The local calendar, like the activity dates: in UTC the first hours of New Year's Day east of
	// UTC and the last of New Year's Eve west of it fall in the wrong year.
	current, _ := database.CurrentPeriod()
	year, err := parseQueryInt(r, "year", current, 1, 9999)
	if err != nil {
		return PeriodStats{}, err
	}
	month, err := parseQueryInt(r, "month", 0, 0, 12)
	if err != nil {
		return PeriodStats{}, err
	}
	uid := c.currentUserID(r)
	if uid == 0 {
		return PeriodStats{}, nil
	}
	stats, err := c.store.GetUserPeriodStats(r.Context(), uid, year, month)
	if err != nil {
		return PeriodStats{}, fmt.Errorf("load period %d-%d of user %d: %w", year, month, uid, err)
	}
	out := PeriodStats{Pages: stats.Pages, ReadSeconds: stats.ReadSeconds, ActiveDays: stats.ActiveDays, BooksTouched: stats.BooksTouched, BooksCompleted: stats.BooksCompleted, TopSeries: make([]PeriodTopSeries, 0, len(stats.TopSeries))}
	for _, series := range stats.TopSeries {
		out.TopSeries = append(out.TopSeries, PeriodTopSeries(series))
	}
	return out, nil
}

func (c *ReaderHTTP) getRecentReadAll(r *http.Request) ([]ContinueReadingItem, error) {
	limit, err := parseQueryInt(r, "limit", 20, 1, maxListLimit)
	if err != nil {
		return nil, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return nil, err
	}
	recent, err := reading.Continuations(r.Context(), c.store, subject, int64(limit))
	if err != nil {
		return nil, fmt.Errorf("load continuations: %w", err)
	}
	out := make([]ContinueReadingItem, 0, len(recent.Items))
	for _, item := range recent.Items {
		out = append(out, ContinueReadingItem{
			SeriesID:     item.SeriesID,
			SeriesName:   item.SeriesName,
			BookID:       item.BookID,
			BookName:     item.BookName,
			BookTitle:    nullableString(item.BookTitle),
			CoverPath:    item.CoverPath,
			LastReadPage: nullableInt(item.LastReadPage),
			LastReadAt:   nullableTime(item.LastReadAt),
			PageCount:    item.PageCount,
		})
	}
	return out, nil
}

func (c *ReaderHTTP) getRecommendations(r *http.Request) ([]Recommendation, error) {
	refresh, err := parseQueryBool(r, "refresh")
	if err != nil {
		return nil, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return nil, err
	}
	items, err := c.recommendations.Load(r.Context(), c.store, subject, requestLocale(r), refresh, func() metadata.Recommender {
		return c.sources.configuredAI(c.currentConfig())
	})
	if err != nil {
		return nil, fmt.Errorf("load recommendations: %w", err)
	}
	out := make([]Recommendation, 0, len(items))
	for _, item := range items {
		out = append(out, Recommendation{SeriesID: item.SeriesID, Title: item.Title, CoverPath: item.CoverPath, Reason: item.Reason, RelationType: item.RelationType, SourceSeriesName: item.SourceSeriesName})
	}
	return out, nil
}

func (c *ReaderHTTP) history(r *http.Request) (reading.HistoryPage, error) {
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return reading.HistoryPage{}, err
	}
	page, err := parseQueryInt(r, "page", 1, 1, 10000000)
	if err != nil {
		return reading.HistoryPage{}, err
	}
	limit, err := parseQueryInt(r, "limit", 20, 1, 100)
	if err != nil {
		return reading.HistoryPage{}, err
	}
	q := r.URL.Query()
	status := q.Get("status")
	if status != "" && status != "reading" && status != "completed" {
		return reading.HistoryPage{}, errInvalidQuery
	}
	return reading.History(r.Context(), c.store, subject, strings.TrimSpace(q.Get("q")), status, limit, (page-1)*limit)
}

type HistoryRemoved struct {
	BookID int64 `json:"book_id"`
}

func (c *ReaderHTTP) removeHistoryBook(r *http.Request) (HistoryRemoved, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return HistoryRemoved{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return HistoryRemoved{}, err
	}
	return HistoryRemoved{BookID: bookID}, reading.RemoveHistoryBook(r.Context(), c.store, subject, bookID)
}
