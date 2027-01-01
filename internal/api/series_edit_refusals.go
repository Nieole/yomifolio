package api

import (
	"errors"
	"net/http"

	"yomifolio/internal/application/diskjobs"
	"yomifolio/internal/application/seriesediting"
	"yomifolio/internal/database"
	"yomifolio/internal/parser"
)

var (
	// The ways a metadata source fails a lookup, a search or a scrape, one per metadata.SourceFailure
	// (metadataSourceFailures); the source's own error stays in the server log.
	errMetadataSourceAuthFailed    = errors.New("metadata source refused the credentials")
	errMetadataSourceModelNotFound = errors.New("metadata source has no such model")
	errMetadataSourceUnreachable   = errors.New("metadata source unreachable")
	errMetadataSourceRateLimited   = errors.New("metadata source rate limited")
	errMetadataSourceUpstreamError = errors.New("metadata source answered an error")
	errMetadataSourceFailed        = errors.New("metadata source failed")
	// errSeriesDirectoryMissing is a series without a folder on the server to open.
	errSeriesDirectoryMissing = errors.New("series directory missing")
	// errSeriesDirectoryOpenFailed is a server that could not open a series folder in a file manager,
	// typically one running without a desktop session.
	errSeriesDirectoryOpenFailed = errors.New("series directory could not be opened")
)

// seriesEditRefusals answers the refusals of editing a series and its books: scraping and its
// sources, the metadata editor, tags, ComicInfo write-back, covers and duplicate removal.
var seriesEditRefusals = refusalTable{
	{err: diskjobs.ErrTargetsChanged, status: http.StatusConflict, code: "comicinfo_targets_changed", message: "comicinfo.targets_changed"},
	{err: errSeriesNotFound, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: errMetadataSourceAuthFailed, status: http.StatusInternalServerError, code: "metadata_source_auth_failed", message: "scrape.source_auth_failed"},
	{err: errMetadataSourceModelNotFound, status: http.StatusInternalServerError, code: "metadata_source_model_not_found", message: "scrape.source_model_not_found"},
	{err: errMetadataSourceUnreachable, status: http.StatusInternalServerError, code: "metadata_source_unreachable", message: "scrape.source_unreachable"},
	{err: errMetadataSourceRateLimited, status: http.StatusInternalServerError, code: "metadata_source_rate_limited", message: "scrape.source_rate_limited"},
	{err: errMetadataSourceUpstreamError, status: http.StatusInternalServerError, code: "metadata_source_upstream_error", message: "scrape.source_upstream_error"},
	{err: errMetadataSourceFailed, status: http.StatusInternalServerError, code: "metadata_source_failed", message: "scrape.source_failed"},
	{err: seriesediting.ErrInvalidVersion, status: http.StatusBadRequest, code: "invalid_body", message: "request.invalid_body"},
	{status: http.StatusConflict, code: "series_metadata_changed", message: "series.metadata_changed", detail: detailOf(func(e *seriesMetadataChanged) SeriesMetadataConflict {
		return SeriesMetadataConflict{CurrentVersion: e.current}
	})},
	{err: errSeriesDirectoryMissing, status: http.StatusBadRequest, code: "series_directory_missing", message: "series.directory_missing"},
	{err: errSeriesDirectoryOpenFailed, status: http.StatusInternalServerError, code: "series_directory_open_failed", message: "series.directory_open_failed"},
	{err: database.ErrInvalidBookSortMode, status: http.StatusBadRequest, code: "invalid_book_sort_mode", message: "series.book_order.invalid_mode"},
	{err: database.ErrManualOrderBooksRequired, status: http.StatusBadRequest, code: "manual_order_books_required", message: "series.book_order.books_required"},
	{err: database.ErrManualOrderDuplicateBook, status: http.StatusBadRequest, code: "manual_order_duplicate_book", message: "series.book_order.duplicate_book"},
	{err: database.ErrManualOrderBookForeign, status: http.StatusBadRequest, code: "manual_order_book_foreign", message: "series.book_order.book_foreign"},
	{err: database.ErrManualOrderVolumeMismatch, status: http.StatusBadRequest, code: "manual_order_volume_mismatch", message: "series.book_order.volume_mismatch"},
	{err: errTagNameRequired, status: http.StatusBadRequest, code: "tag_name_required", message: "tag.name_required"},
	{err: database.ErrTagNameTaken, status: http.StatusConflict, code: "tag_name_taken", message: "tag.rename.conflict"},
	{err: errBookNotFound, status: http.StatusNotFound, code: "book_not_found", message: "book.not_found"},
	{err: parser.ErrArchiveNotWritable, status: http.StatusUnsupportedMediaType, code: "comicinfo_unsupported", message: "comicinfo.write.unsupported"},
	{err: parser.ErrComicInfoNotMergeable, status: http.StatusUnsupportedMediaType, code: "comicinfo_not_mergeable", message: "comicinfo.write.not_mergeable"},
	{err: errComicInfoWriteFailed, status: http.StatusInternalServerError, code: "comicinfo_write_failed", message: "comicinfo.write.failed"},
	{err: errCoverUploadInvalid, status: http.StatusBadRequest, code: "cover_upload_invalid", message: "cover.upload.invalid"},
	{err: errCoverFileMissing, status: http.StatusBadRequest, code: "cover_file_missing", message: "cover.upload.file_missing"},
	{err: errCoverTooLarge, status: http.StatusRequestEntityTooLarge, code: "cover_too_large", message: "cover.upload.too_large"},
	{err: errCoverNotImage, status: http.StatusUnsupportedMediaType, code: "cover_not_image", message: "cover.upload.not_image"},
}

// seriesEditMessages are the texts of the series editing refusals.
var seriesEditMessages = map[string]map[string]string{
	"zh-CN": {
		"comicinfo.targets_changed":         "书目已变化，未开始写入。请刷新后重新确认。",
		"scrape.source_auth_failed":         "元数据来源拒绝了凭据，或这个来源需要的凭据还没配置：请检查设置里这个来源的密钥。",
		"scrape.source_model_not_found":     "LLM 服务上找不到设置的模型：请检查设置里的模型名；用 Ollama 时要先拉取模型。",
		"scrape.source_unreachable":         "连不上元数据来源，或等它答复超时：请检查服务器的网络，稍后重试。",
		"scrape.source_rate_limited":        "元数据来源限制了请求频率：请过一会再试。",
		"scrape.source_upstream_error":      "元数据来源答复了错误或读不懂的内容：请稍后重试，或换一个来源，详情记在服务端日志里。",
		"scrape.source_failed":              "元数据来源没有正常应答，请稍后重试或换一个来源，原因记在服务端日志里。",
		"series.metadata_changed":           "编辑期间这个系列的元数据已在别处改过。你的输入还在；再保存一次会以你的为准。",
		"series.directory_missing":          "这个系列在服务器上没有可打开的文件夹。",
		"series.directory_open_failed":      "服务器打不开文件管理器（它可能没有桌面环境）。",
		"series.book_order.invalid_mode":    "不支持的系列书序模式，可选：智能书序、文件名自然序、文件修改时间、自定义书序。",
		"series.book_order.books_required":  "请至少包含一本书后再保存自定义书序。",
		"series.book_order.duplicate_book":  "提交的书序包含重复的书籍。",
		"series.book_order.book_foreign":    "提交的书序包含不属于当前系列的书籍。",
		"series.book_order.volume_mismatch": "提交的书序包含不属于当前分卷的书籍。",
		"tag.name_required":                 "标签名不能为空。",
		"tag.rename.conflict":               "已存在同名标签，请改用「合并」。",

		"comicinfo.write.unsupported":   "该格式不支持写入元数据（仅 cbz/zip 可写，rar/cbr 会跳过）。",
		"comicinfo.write.failed":        "写入 ComicInfo 到归档失败。",
		"comicinfo.write.not_mergeable": "归档里已有的 ComicInfo.xml 不是 UTF-8 或语法有误，无法在不损坏原有字段的前提下合并，已跳过。",

		"cover.upload.invalid":      "上传的内容不是有效的表单。",
		"cover.upload.file_missing": "没有收到要上传的图片。",
		"cover.upload.not_image":    "上传的文件不是图片。",
		"cover.upload.too_large":    "封面图片过大（上限 16 MiB）。",
	},
	"en-US": {
		"comicinfo.targets_changed":         "The book list changed. No write started. Refresh and confirm again.",
		"scrape.source_auth_failed":         "The metadata source rejected the credentials, or the credentials it needs are not configured: check this source's key in the settings.",
		"scrape.source_model_not_found":     "The LLM service has no such model: check the model name in the settings; with Ollama, pull the model first.",
		"scrape.source_unreachable":         "Could not reach the metadata source, or it did not answer in time: check the server's network and try again later.",
		"scrape.source_rate_limited":        "The metadata source is limiting how often it may be asked: try again in a while.",
		"scrape.source_upstream_error":      "The metadata source answered with an error or something unreadable: try again later or pick another source. The server log has the details.",
		"scrape.source_failed":              "The metadata source did not answer properly. Try again later or pick another source; the server log has the reason.",
		"series.metadata_changed":           "This series' metadata was changed elsewhere while you were editing. Your input is kept; saving again makes yours win.",
		"series.directory_missing":          "This series has no folder on the server to open.",
		"series.directory_open_failed":      "The server could not open a file manager (it may have no desktop session).",
		"series.book_order.invalid_mode":    "Unsupported series book ordering mode. Choose smart order, filename natural order, file modified time, or custom order.",
		"series.book_order.books_required":  "Provide at least one book before saving a custom book order.",
		"series.book_order.duplicate_book":  "The submitted book order contains duplicate books.",
		"series.book_order.book_foreign":    "The submitted book order contains a book that does not belong to this series.",
		"series.book_order.volume_mismatch": "The submitted book order contains a book that does not belong to the selected volume.",
		"tag.name_required":                 "The tag name cannot be empty.",
		"tag.rename.conflict":               "A tag with that name already exists — use Merge instead.",

		"comicinfo.write.unsupported":   "This format cannot embed metadata (only cbz/zip are writable; rar/cbr are skipped).",
		"comicinfo.write.failed":        "Failed to write ComicInfo into the archive.",
		"comicinfo.write.not_mergeable": "The archive's existing ComicInfo.xml is not UTF-8 or is malformed, so it cannot be merged without losing its fields; skipped.",

		"cover.upload.invalid":      "The upload is not a valid form.",
		"cover.upload.file_missing": "No image was received to upload.",
		"cover.upload.not_image":    "The uploaded file is not an image.",
		"cover.upload.too_large":    "Cover image is too large (16 MiB max).",
	},
}
