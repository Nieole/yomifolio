// 本文件属于后端 HTTP API 层，负责“自定义封面”——把书内某一页设为封面，或上传一张图片作为封面。
// 它复用扫描器的封面缩略图管线（Scanner.SetBookCoverFromPage / SetBookCoverFromImage），写下的封面带封面锁。
// 维护时应关注：上传体积/类型校验（multipart 表单由 handler 自己解析）、内容寻址缓存与派生系列封面的刷新。

package api

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

// maxCoverUploadBytes 限制上传封面体积，防止占用过多内存/磁盘。
const maxCoverUploadBytes = 16 << 20 // 16 MiB

// mountCovers serves setting a book's cover from one of its pages or an uploaded image inside the
// shared /api/books subrouter. The upload reads its own multipart form.
func (c *coverHTTP) mountCovers(r chi.Router) {
	jsonBodyRoute(r, http.MethodPost, "/{bookId}/cover", http.StatusOK, seriesEditRefusals, c.setBookCoverFromPage)
	jsonRoute(r, http.MethodPost, "/{bookId}/cover/upload", http.StatusOK, seriesEditRefusals, c.uploadBookCover)
}

// BookCover is a book's new cover thumbnail, relative to the thumbnail directory (/api/thumbnails/).
type BookCover struct {
	CoverPath string `json:"cover_path"`
}

// CoverPageRequest names the page (1-based) to make the book's cover.
type CoverPageRequest struct {
	Page int `json:"page"`
}

var (
	// errCoverUploadInvalid is an upload request that is not a readable multipart form.
	errCoverUploadInvalid = errors.New("cover upload is not a multipart form")
	// errCoverFileMissing is a cover upload form without its file field.
	errCoverFileMissing = errors.New("cover upload has no file")
	// errCoverTooLarge is an uploaded cover past maxCoverUploadBytes.
	errCoverTooLarge = errors.New("cover upload too large")
	// errCoverNotImage is an uploaded cover whose bytes are not an image.
	errCoverNotImage = errors.New("cover upload is not an image")
)

// setBookCoverFromPage 把书内指定页(1-based)设为该书封面。
func (c *coverHTTP) setBookCoverFromPage(r *http.Request, req CoverPageRequest) (BookCover, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return BookCover{}, err
	}
	if req.Page < 1 {
		return BookCover{}, fmt.Errorf("%w: page %d", errInvalidBody, req.Page)
	}
	book, err := c.bookOf(r, bookID)
	if err != nil {
		return BookCover{}, err
	}
	coverPath, err := c.scanner.SetBookCoverFromPage(r.Context(), book, req.Page)
	if err != nil {
		return BookCover{}, fmt.Errorf("set book %d cover from page %d: %w", bookID, req.Page, err)
	}
	c.invalidateDashboardStatsCache("cover_set")
	return BookCover{CoverPath: coverPath}, nil
}

// uploadBookCover 用上传的图片作为书封面（表单字段 file）。
func (c *coverHTTP) uploadBookCover(r *http.Request) (BookCover, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return BookCover{}, err
	}
	book, err := c.bookOf(r, bookID)
	if err != nil {
		return BookCover{}, err
	}
	// 必须在 ParseMultipartForm 之前套 MaxBytesReader：ParseMultipartForm 的参数只是
	// 「内存里放多少」，超出部分它会写到临时文件，也就是说 16MiB 的上限在此之前形同虚设——
	// 整个请求体会先完整落盘，之后才被 header.Size 检查拒掉。nil 的 ResponseWriter 只让超限的读取
	// 报错，不替 adapter 关连接。
	r.Body = http.MaxBytesReader(nil, r.Body, maxCoverUploadBytes+(1<<20))
	if err := r.ParseMultipartForm(maxCoverUploadBytes); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return BookCover{}, fmt.Errorf("%w: %w", errCoverTooLarge, err)
		}
		return BookCover{}, fmt.Errorf("%w: %w", errCoverUploadInvalid, err)
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		return BookCover{}, fmt.Errorf("%w: %w", errCoverFileMissing, err)
	}
	defer file.Close()
	if header.Size > maxCoverUploadBytes {
		return BookCover{}, fmt.Errorf("%w: %d bytes", errCoverTooLarge, header.Size)
	}
	data, err := io.ReadAll(io.LimitReader(file, maxCoverUploadBytes+1))
	if err != nil {
		return BookCover{}, fmt.Errorf("read cover upload: %w", err)
	}
	if len(data) > maxCoverUploadBytes {
		return BookCover{}, fmt.Errorf("%w: %d bytes", errCoverTooLarge, len(data))
	}
	mediaType := http.DetectContentType(data)
	if !strings.HasPrefix(mediaType, "image/") {
		return BookCover{}, fmt.Errorf("%w: %s", errCoverNotImage, mediaType)
	}
	coverPath, err := c.scanner.SetBookCoverFromImage(r.Context(), book, data, mediaType)
	if err != nil {
		return BookCover{}, fmt.Errorf("set book %d cover from an upload: %w", bookID, err)
	}
	c.invalidateDashboardStatsCache("cover_upload")
	return BookCover{CoverPath: coverPath}, nil
}

// bookOf reads the book bookID; a book that is not there is errBookNotFound.
func (c *coverHTTP) bookOf(r *http.Request, bookID int64) (database.Book, error) {
	book, err := c.store.GetBook(r.Context(), bookID)
	if errors.Is(err, sql.ErrNoRows) {
		return database.Book{}, fmt.Errorf("%w: %w", errBookNotFound, err)
	}
	return book, err
}
