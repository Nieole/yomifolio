package api

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"

	"yomifolio/internal/application/diskjobs"
	"yomifolio/internal/bookcontent"
	"yomifolio/internal/database"
	"yomifolio/internal/parser"
	"yomifolio/internal/seriesmeta"

	"github.com/go-chi/chi/v5"
)

func (c *diskHTTP) exportSeriesComicInfoArchive(w http.ResponseWriter, r *http.Request) {
	seriesID, err := strconv.ParseInt(chi.URLParam(r, "seriesId"), 10, 64)
	if err != nil || seriesID <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid series ID")
		return
	}

	series, err := c.store.GetSeries(r.Context(), seriesID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "Series not found")
			return
		}
		jsonError(w, http.StatusInternalServerError, "Failed to get series")
		return
	}

	books, err := c.store.ListBooksBySeries(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to list series books")
		return
	}
	if len(books) == 0 {
		jsonError(w, http.StatusNotFound, "Series has no books")
		return
	}

	tags, err := c.store.GetTagsForSeries(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to get series tags")
		return
	}

	authors, err := c.store.GetAuthorsForSeries(r.Context(), seriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to get series authors")
		return
	}

	data, err := buildSeriesComicInfoArchive(series, books, tags, authors)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to export ComicInfo archive")
		return
	}

	// 真实（可能含中文）标题走 filename*=；ASCII 兜底用 series id，永远可解析。
	displayName := sanitizeDownloadFilename(firstNonEmpty(nullString(series.Title), series.Name)) + "-ComicInfo.zip"
	asciiName := fmt.Sprintf("series-%d-ComicInfo.zip", series.ID)
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", contentDispositionAttachment(asciiName, displayName))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (c *diskHTTP) exportBookComicInfo(w http.ResponseWriter, r *http.Request) {
	bookID, err := strconv.ParseInt(chi.URLParam(r, "bookId"), 10, 64)
	if err != nil || bookID <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid book ID")
		return
	}

	book, err := c.store.GetBook(r.Context(), bookID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "Book not found")
			return
		}
		jsonError(w, http.StatusInternalServerError, "Failed to get book")
		return
	}

	series, err := c.store.GetSeries(r.Context(), book.SeriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to get series")
		return
	}

	tags, err := c.store.GetTagsForSeries(r.Context(), book.SeriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to get series tags")
		return
	}

	authors, err := c.store.GetAuthorsForSeries(r.Context(), book.SeriesID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to get series authors")
		return
	}

	info := buildComicInfoForBook(book, series, tags, authors)
	data, err := parser.MarshalComicInfo(info)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to export ComicInfo")
		return
	}

	displayName := sanitizeDownloadFilename(strings.TrimSuffix(book.Name, filepath.Ext(book.Name))) + "-ComicInfo.xml"
	asciiName := fmt.Sprintf("book-%d-ComicInfo.xml", book.ID)
	w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	w.Header().Set("Content-Disposition", contentDispositionAttachment(asciiName, displayName))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

// mountBookComicInfo serves writing one book's ComicInfo back into its archive inside the shared
// /api/books subrouter.
func (c *diskHTTP) mountBookComicInfo(r chi.Router) {
	jsonRoute(r, http.MethodPost, "/{bookId}/comicinfo", http.StatusOK, seriesEditRefusals, c.writeBookComicInfo)
}

// mountSeriesComicInfo serves writing a whole series' ComicInfo back inside the shared /api/series
// subrouter.
func (c *diskHTTP) mountSeriesComicInfo(r chi.Router) {
	jsonBodyRoute(r, http.MethodPost, "/{seriesId}/comicinfo", http.StatusAccepted, seriesEditRefusals, c.writeSeriesComicInfo)
}

// ComicInfoWritten names the book whose archive now carries its ComicInfo.xml.
type ComicInfoWritten struct {
	BookID int64 `json:"book_id"`
}

// ComicInfoWriteStart is a started write of a series' ComicInfo: the run that writes it, its task key
// and how many books it goes through (rar/cbr ones are skipped, not failed).
type ComicInfoWriteStart struct {
	RunID   int64  `json:"run_id"`
	TaskKey string `json:"task_key"`
	Total   int    `json:"total"`
}

// errComicInfoWriteFailed is an archive the ComicInfo write-back could not rewrite; why stays in the
// server log.
var errComicInfoWriteFailed = errors.New("comicinfo write failed")

// writeBookComicInfo 把单本书的 ComicInfo.xml 合并写回其 cbz/zip 归档（原子替换、不备份）。
// rar/cbr 与无法安全合并的原文档都拒绝；这是修改用户原始文件的敏感操作，由前端二次确认后触发。
func (c *diskHTTP) writeBookComicInfo(r *http.Request) (ComicInfoWritten, error) {
	ctx := r.Context()
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return ComicInfoWritten{}, err
	}
	release, err := c.content.AcquireRead(ctx, bookID, c.engine)
	if errors.Is(err, bookcontent.ErrSourceMissing) {
		return ComicInfoWritten{}, fmt.Errorf("%w: %w", errBookNotFound, err)
	}
	if err != nil {
		return ComicInfoWritten{}, err
	}
	defer release()

	book, err := c.store.GetBook(ctx, bookID)
	if errors.Is(err, sql.ErrNoRows) {
		return ComicInfoWritten{}, fmt.Errorf("%w: %w", errBookNotFound, err)
	}
	if err != nil {
		return ComicInfoWritten{}, err
	}
	info, err := c.buildBookComicInfo(r, book)
	if err != nil {
		return ComicInfoWritten{}, err
	}
	err = parser.WriteComicInfoIntoArchive(book.Path, info)
	switch {
	case err == nil:
		return ComicInfoWritten{BookID: bookID}, nil
	case errors.Is(err, parser.ErrArchiveNotWritable), errors.Is(err, parser.ErrComicInfoNotMergeable):
		return ComicInfoWritten{}, err
	default:
		slog.ErrorContext(ctx, "write ComicInfo into archive failed", "book_id", bookID, "path", book.Path, "error", err)
		return ComicInfoWritten{}, fmt.Errorf("%w: %w", errComicInfoWriteFailed, err)
	}
}

type ComicInfoTarget struct {
	ID     int64  `json:"id"`
	Name   string `json:"name"`
	Volume string `json:"volume"`
}

type ComicInfoWriteRequest struct {
	Targets []ComicInfoTarget `json:"targets"`
}

// writeSeriesComicInfo 在后台把整个系列所有可写归档（cbz/zip）的 ComicInfo.xml 写回，答复这次运行。
func (c *diskHTTP) writeSeriesComicInfo(r *http.Request, req ComicInfoWriteRequest) (ComicInfoWriteStart, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return ComicInfoWriteStart{}, err
	}
	targets := make(map[int64]diskjobs.ComicInfoTarget, len(req.Targets))
	for _, target := range req.Targets {
		targets[target.ID] = diskjobs.ComicInfoTarget{Name: target.Name, Volume: target.Volume}
	}
	if len(targets) != len(req.Targets) {
		return ComicInfoWriteStart{}, diskjobs.ErrTargetsChanged
	}
	launch, err := c.diskJobs.WriteSeriesComicInfo(r.Context(), seriesID, targets)
	var launchErr *diskjobs.LaunchError
	var preparationErr *diskjobs.PreparationError
	switch {
	case errors.As(err, &launchErr):
		return ComicInfoWriteStart{}, taskLaunchError(err)
	case errors.As(err, &preparationErr) && preparationErr.Stage == "series":
		_, err = seriesFound(database.Series{}, err)
		return ComicInfoWriteStart{}, err
	case err != nil:
		return ComicInfoWriteStart{}, err
	}
	return ComicInfoWriteStart{RunID: launch.Run.Run.ID, TaskKey: writeComicInfoTaskKey(seriesID), Total: launch.Total}, nil
}

func writeComicInfoTaskKey(seriesID int64) string { return diskjobs.ComicInfoKey(seriesID) }

// buildBookComicInfo 复用导出路径的构造逻辑，从数据库聚合出单本书的 ComicInfo。
func (c *diskHTTP) buildBookComicInfo(r *http.Request, book database.Book) (parser.ComicInfo, error) {
	series, err := c.store.GetSeries(r.Context(), book.SeriesID)
	if err != nil {
		return parser.ComicInfo{}, err
	}
	tags, err := c.store.GetTagsForSeries(r.Context(), book.SeriesID)
	if err != nil {
		return parser.ComicInfo{}, err
	}
	authors, err := c.store.GetAuthorsForSeries(r.Context(), book.SeriesID)
	if err != nil {
		return parser.ComicInfo{}, err
	}
	return buildComicInfoForBook(book, series, tags, authors), nil
}

func buildSeriesComicInfoArchive(series database.Series, books []database.Book, tags []database.Tag, authors []database.Author) ([]byte, error) {
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	seen := make(map[string]int, len(books))

	for _, book := range books {
		info := buildComicInfoForBook(book, series, tags, authors)
		data, err := parser.MarshalComicInfo(info)
		if err != nil {
			_ = writer.Close()
			return nil, err
		}

		base := sanitizeDownloadFilename(strings.TrimSuffix(book.Name, filepath.Ext(book.Name)))
		if base == "" {
			base = fmt.Sprintf("book-%d", book.ID)
		}
		entryName := uniqueComicInfoArchiveEntry(base, seen)
		entry, err := writer.Create(entryName)
		if err != nil {
			_ = writer.Close()
			return nil, err
		}
		if _, err := entry.Write(data); err != nil {
			_ = writer.Close()
			return nil, err
		}
	}

	if err := writer.Close(); err != nil {
		return nil, err
	}
	return buffer.Bytes(), nil
}

func buildComicInfoForBook(book database.Book, series database.Series, tags []database.Tag, authors []database.Author) parser.ComicInfo {
	return seriesmeta.BuildComicInfoForBook(book, series, tags, authors)
}

func nullString(value sql.NullString) string {
	if value.Valid {
		return strings.TrimSpace(value.String)
	}
	return ""
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func uniqueComicInfoArchiveEntry(base string, seen map[string]int) string {
	count := seen[base] + 1
	seen[base] = count
	if count == 1 {
		return base + "/ComicInfo.xml"
	}
	return fmt.Sprintf("%s-%d/ComicInfo.xml", base, count)
}

func sanitizeDownloadFilename(name string) string {
	name = strings.TrimSpace(name)
	return strings.Map(func(r rune) rune {
		switch r {
		case '/', '\\', ':', '*', '?', '"', '<', '>', '|':
			return '-'
		default:
			return r
		}
	}, name)
}
