package api

import (
	"errors"
	"fmt"
	"io/fs"
	"net/http"

	"yomifolio/internal/database"

	"yomifolio/internal/external"
)

var (
	errExternalPathRequired   = errors.New("external path required")
	errExternalSeriesRequired = errors.New("external transfer series required")
	errExternalTooManySeries  = errors.New("too many series in one external transfer")
)

// externalRefusals answers what an external library session or transfer can be refused for beyond the
// shared refusals. A directory overlapping a library, or whose boundary cannot be resolved, conflicts
// with the libraries as they are, whether a session starts or a transfer does.
var externalRefusals = refusalTable{
	{err: external.ErrExternalPathInsideLibrary, status: http.StatusConflict, code: "external_root_overlap", message: "external.root_overlap"},
	{err: external.ErrPathUnresolvable, status: http.StatusConflict, code: "external_root_unresolvable", message: "external.root_unresolvable"},
	{err: external.ErrSessionNotFound, status: http.StatusNotFound, code: "external_session_not_found", message: "external.session_not_found"},
	{err: external.ErrSessionNotReady, status: http.StatusConflict, code: "external_session_not_ready", message: "external.session_not_ready"},
	{err: errExternalPathRequired, status: http.StatusBadRequest, code: "external_path_required", message: "external.path_required"},
	{err: external.ErrExternalPathInvalid, status: http.StatusBadRequest, code: "external_path_invalid", message: "external.path_invalid"},
	{err: fs.ErrNotExist, status: http.StatusBadRequest, code: "external_path_missing", message: "external.path_missing"},
	{err: fs.ErrPermission, status: http.StatusBadRequest, code: "external_path_unreadable", message: "external.path_unreadable"},
	{err: errExternalSeriesRequired, status: http.StatusBadRequest, code: "external_series_required", message: "external.series_required"},
	{err: errExternalTooManySeries, status: http.StatusBadRequest, code: "external_too_many_series", message: "external.too_many_series"},
	{err: database.ErrLibraryNotFound, status: http.StatusNotFound, code: "library_not_found", message: "library.not_found"},
}

// externalMessages are the texts of the external library family's refusals.
var externalMessages = map[string]map[string]string{
	"zh-CN": {
		"external.root_overlap":      "请选择与所有已登记资料库均不重叠的目录，也不能包含资料库。",
		"external.root_unresolvable": "无法安全确认目录边界，请检查路径和访问权限。",
		"external.session_not_found": "外部库会话已失效，请重新扫描外部库。",
		"external.session_not_ready": "外部库仍在扫描中，请等扫描完成后再传输。",
		"external.path_required":     "请先选择外部库目录。",
		"external.path_invalid":      "外部库必须是服务端的绝对路径目录，且不能是文件系统根目录。",
		"external.path_missing":      "外部库目录不存在。",
		"external.path_unreadable":   "服务进程无权读取这个外部库目录。",
		"external.series_required":   "请至少选择一个系列。",
		"external.too_many_series":   fmt.Sprintf("一次最多传输 %d 个系列。", maxExternalTransferSeries),
	},
	"en-US": {
		"external.root_overlap":      "Choose a directory that overlaps no registered library and contains none.",
		"external.root_unresolvable": "The directory boundary cannot be confirmed safely. Check the path and its permissions.",
		"external.session_not_found": "The external library session has expired. Scan the external library again.",
		"external.session_not_ready": "The external library is still being scanned. Transfer once the scan finishes.",
		"external.path_required":     "Choose an external library directory first.",
		"external.path_invalid":      "The external library must be an absolute directory path on the server, other than the file system root.",
		"external.path_missing":      "The external library directory does not exist.",
		"external.path_unreadable":   "The server process may not read this external library directory.",
		"external.series_required":   "Select at least one series.",
		"external.too_many_series":   fmt.Sprintf("Transfer at most %d series at a time.", maxExternalTransferSeries),
	},
}
