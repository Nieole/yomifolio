// 拒绝目录：领域错误到 HTTP 拒绝（状态码、code、文案键、可选 Retry-After 与有类型的详情）的翻译表。
// 每个家庭或用例一张表，sharedRefusals 兜底，没有命名的错误一律是 internal。

package api

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"reflect"
	"strconv"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application/configuration"
	"yomifolio/internal/config"
	"yomifolio/internal/database"
	"yomifolio/internal/task"
)

// refusal is one row of a refusal table: the domain error it answers and the answer.
type refusal struct {
	// err is matched with errors.Is. A row without one matches the errors its detail reads.
	err    error
	status int
	// code is the stable code a client branches on; across the package one code has one status,
	// one message and one detail type.
	code string
	// message is the key of the user-facing text in the message tables (apiText); only internal
	// has none.
	message string
	// retryAfter, in seconds, is sent as Retry-After when positive.
	retryAfter int
	detail     *refusalDetail
}

// refusalTable is a family's or use case's refusals, tried in order.
type refusalTable []refusal

// refusalDetail is the typed detail a refusal carries beside its code, its fields merged into the
// answer's JSON object.
type refusalDetail struct {
	view reflect.Type
	// of reads the detail off the refused error, with its texts in the interface language locale; ok
	// is false when the error does not carry it.
	of func(err error, locale string) (detail any, ok bool)
}

// detailOf declares a refusal's detail as a D read with view off the E in the refused error's chain
// (errors.As). A refused error without an E answers the zero D. D must be a struct whose fields do
// not use the names code and error.
func detailOf[E error, D any](view func(E) D) *refusalDetail {
	return localizedDetailOf(func(carried E, _ string) D { return view(carried) })
}

// localizedDetailOf is detailOf for a detail that carries texts: view also gets the request's
// interface language.
func localizedDetailOf[E error, D any](view func(E, string) D) *refusalDetail {
	return &refusalDetail{view: reflect.TypeFor[D](), of: func(err error, locale string) (any, bool) {
		var carried E
		if errors.As(err, &carried) {
			return view(carried, locale), true
		}
		var zero D
		return zero, false
	}}
}

// matches reports whether the row answers err.
func (row refusal) matches(err error) bool {
	if row.err != nil {
		return errors.Is(err, row.err)
	}
	if row.detail != nil {
		_, ok := row.detail.of(err, "")
		return ok
	}
	return false
}

var (
	// errInvalidID is what the path parameter helpers return for an ID that is not a positive integer.
	errInvalidID = errors.New("invalid id")
	// errInvalidBody is what a typed route answers for a request body that does not decode.
	errInvalidBody = errors.New("invalid request body")
	// errInvalidQuery is what the query parameter helpers return for a value they cannot read.
	errInvalidQuery = errors.New("invalid query parameter")
)

// sharedRefusals answers what every typed route can be refused for, after the route's own table:
// what authGate refuses before any route runs, malformed requests, a save of a versioned view without
// the current version, the library states any use case that touches a library can run into, a run
// that cannot start because the same work is already running, and a book whose bytes cannot be read
// (contentHTTP.storageFailureOf), which the binary routes answer the same way.
var sharedRefusals = refusalTable{
	{err: errLoginRequired, status: http.StatusUnauthorized, code: "login_required", message: "auth.login_required"},
	{err: errCSRFInvalid, status: http.StatusForbidden, code: "csrf_invalid", message: "auth.csrf_invalid"},
	{err: errAdminRequired, status: http.StatusForbidden, code: "admin_required", message: "auth.admin_required"},
	{err: errPasswordChangeRequired, status: http.StatusForbidden, code: "password_change_required", message: "auth.password_change_required"},
	{err: errInvalidID, status: http.StatusBadRequest, code: "invalid_id", message: "request.invalid_id"},
	{err: errInvalidBody, status: http.StatusBadRequest, code: "invalid_body", message: "request.invalid_body"},
	{err: errInvalidQuery, status: http.StatusBadRequest, code: "invalid_query", message: "request.invalid_query"},
	{err: configuration.ErrVersionRequired, status: http.StatusPreconditionRequired, code: "version_required", message: "request.version_required"},
	{err: config.ErrConflict, status: http.StatusConflict, code: "version_changed", message: "request.version_changed"},
	{err: database.ErrLibraryProtected, status: http.StatusConflict, code: "relocation_protected", message: "relocation.protected"},
	{err: errLibraryUnavailable, status: http.StatusServiceUnavailable, code: "library_unavailable", message: "library.unavailable", retryAfter: 1, detail: detailOf(libraryOccupancy)},
	{err: errTaskAlreadyRunning, status: http.StatusConflict, code: "task_already_running", message: "task.already_running"},
	{err: errStorageOffline, status: http.StatusServiceUnavailable, code: "storage_offline", message: "storage.offline", retryAfter: storageOfflineRetryAfter, detail: storageFailureDetail},
	{err: errBookFileMissing, status: http.StatusNotFound, code: "file_missing", message: "storage.file_missing", detail: storageFailureDetail},
	{err: errArchiveUnreadable, status: http.StatusUnprocessableEntity, code: "archive_unreadable", message: "storage.archive_unreadable", detail: storageFailureDetail},
	{err: errBookPathUnreadable, status: http.StatusInternalServerError, code: "path_unreadable", message: "storage.path_unreadable", detail: storageFailureDetail},
}

// LibraryOccupancy is what holds a temporarily unavailable library: the reads and runs that must end
// first. It is empty when the library is closed for another reason, such as a deletion or relocation
// in progress.
type LibraryOccupancy struct {
	Conflicts []task.LibraryConflict `json:"conflicts"`
}

func libraryOccupancy(busy *task.LibraryBusyError) LibraryOccupancy {
	return LibraryOccupancy{Conflicts: busy.Conflicts}
}

// internalRefusal answers an error no table names. It carries no message: what failed stays in the
// server log, and the page says what it was doing in its own words.
var internalRefusal = refusal{status: http.StatusInternalServerError, code: "internal"}

// refusalFor returns the row that answers err: the route's own table first, then the shared one.
func refusalFor(own refusalTable, err error) (refusal, bool) {
	for _, table := range []refusalTable{own, sharedRefusals} {
		for _, row := range table {
			if row.matches(err) {
				return row, true
			}
		}
	}
	return refusal{}, false
}

// refuse answers err with the refusal it maps to through the route's own table.
func (t *typedRoute) refuse(w http.ResponseWriter, r *http.Request, err error) {
	writeRefusal(w, r, t.refusals, err)
}

// writeRefusal answers err with the refusal it maps to (own, then the shared refusals), in the
// request's interface language. An error no table names is logged and answered as internal. A
// route outside the adapter that answers a shared refusal writes it here.
func writeRefusal(w http.ResponseWriter, r *http.Request, own refusalTable, err error) {
	row, named := refusalFor(own, err)
	if !named {
		slog.ErrorContext(r.Context(), "json route failed", "method", r.Method, "route", routePattern(r), "err", err)
		row = internalRefusal
	}
	locale := requestLocale(r)
	body := refusalBody{Code: row.code}
	if row.message != "" {
		body.Error = apiText(locale, row.message)
	}
	if row.detail != nil {
		body.Detail, _ = row.detail.of(err, locale)
	}
	if row.retryAfter > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(row.retryAfter))
	}
	var headers headerSetter
	if errors.As(err, &headers) {
		headers.setHeaders(w.Header())
	}
	jsonResponse(w, row.status, body)
}

// routePattern is the chi pattern that matched r, or its path when no router matched it.
func routePattern(r *http.Request) string {
	if rctx := chi.RouteContext(r.Context()); rctx != nil {
		return rctx.RoutePattern()
	}
	return r.URL.Path
}

// refusalBody is a refusal's JSON object: code, error when the refusal has a message, and the
// detail's fields beside them. It goes out through jsonResponse like any view, so the detail is
// redacted for non-administrators before it is merged.
type refusalBody struct {
	Code   string
	Error  string
	Detail any
}

func (b refusalBody) MarshalJSON() ([]byte, error) {
	fields := map[string]json.RawMessage{}
	if b.Detail != nil {
		raw, err := json.Marshal(emptySlices(b.Detail))
		if err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &fields); err != nil {
			return nil, err
		}
	}
	fields["code"], _ = json.Marshal(b.Code)
	delete(fields, "error")
	if b.Error != "" {
		fields["error"], _ = json.Marshal(b.Error)
	}
	return json.Marshal(fields)
}

// sharedRefusalMessages are the texts of the shared refusals and of refusals many families answer
// with the same words.
var sharedRefusalMessages = map[string]map[string]string{
	"zh-CN": {
		"request.invalid_id":       "参数无效：ID 不是有效的编号。",
		"request.invalid_body":     "参数无效：请求内容的格式不对。",
		"request.invalid_query":    "参数无效：查询参数的取值不对。",
		"request.version_required": "保存前要先读取设置，并在 If-Match 里带上读到的版本。",
		"request.version_changed":  "设置已在别处保存过（比如另一个标签页），请重新载入后再改。",
		"relocation.protected":     "这个资料库处于迁移保护中，保留着缺失的记录；要恢复自动处理，请先显式恢复。",
		"library.unavailable":      "资料库暂时不可用，请稍后重试。",
		"library.not_found":        "资料库不存在。",
		"series.not_found":         "系列不存在。",
		"folder.not_found":         "文件夹已不存在，请返回根目录。",
		"book.not_found":           "书不存在。",
		"collection.name_taken":    "已有同名的合集，请换一个名字。",
		"task.already_running":     "同样的任务已在运行，等它结束后再试。",

		"storage.offline":            "这本书所在的存储现在读不到。它可能已被拔出、盘符变了或网络路径断开，把它接回来再重试。",
		"storage.file_missing":       "这本书的文件已经不在磁盘上了。它可能被移动、改名或删除，重新扫描资料库即可让记录跟上。",
		"storage.archive_unreadable": "这本书的归档打不开，可能已损坏、被加密或里面没有页。",
		"storage.path_unreadable":    "这本书的文件读不出来（权限或磁盘错误）。请检查服务进程对该路径的访问权限。",
	},
	"en-US": {
		"request.invalid_id":       "Invalid parameter: the ID is not a valid number.",
		"request.invalid_body":     "Invalid parameter: the request body is malformed.",
		"request.invalid_query":    "Invalid parameter: a query parameter has an invalid value.",
		"request.version_required": "Read the settings and send the version you read in If-Match before saving.",
		"request.version_changed":  "The settings were saved elsewhere (another tab, perhaps). Reload them before changing them again.",
		"relocation.protected":     "Relocation protection preserves this library's missing records. Restore it explicitly to enable automatic processing.",
		"library.unavailable":      "The library is temporarily unavailable. Try again shortly.",
		"library.not_found":        "Library not found.",
		"series.not_found":         "Series not found.",
		"folder.not_found":         "Folder not found. Return to the library root.",
		"book.not_found":           "Book not found.",
		"collection.name_taken":    "A collection with this name already exists; choose another name.",
		"task.already_running":     "The same task is already running. Try again after it finishes.",

		"storage.offline":            "The storage holding this book cannot be reached right now. It may be unplugged, remounted under another drive letter or disconnected from the network; reconnect it and try again.",
		"storage.file_missing":       "This book is no longer on disk. It may have been moved, renamed or deleted; rescan the library to bring the records up to date.",
		"storage.archive_unreadable": "This archive cannot be opened; it may be corrupted, encrypted or contain no pages.",
		"storage.path_unreadable":    "This book cannot be read (permission or disk error). Check that the server process may access that path.",
	},
}
