package api

import (
	"context"
	"net/http"

	"yomifolio/internal/database"

	"yomifolio/internal/application/libraries"
	"yomifolio/internal/task"
)

// libraryRefusals answers what a library list, save, scan or cleanup can be refused for beyond the
// shared refusals. A busy library answers the shared library_unavailable, so a save names the work
// holding it and the page asks to retry.
var libraryRefusals = refusalTable{
	{err: database.ErrLibraryNotFound, status: http.StatusNotFound, code: "library_not_found", message: "library.not_found"},
	{status: http.StatusUnprocessableEntity, code: "library_invalid", message: "library.invalid", detail: localizedDetailOf(libraryIssues)},
	{err: libraries.ErrRelocationRequired, status: http.StatusConflict, code: "relocation_required", message: "library.relocation_required"},
	{err: libraries.ErrRelocationProtected, status: http.StatusConflict, code: "relocation_protected", message: "relocation.protected"},
}

var libraryPreviewRefusals = append(refusalTable{
	{err: context.Canceled, status: http.StatusRequestTimeout, code: "library_preview_cancelled", message: "library.preview_cancelled"},
	{err: context.DeadlineExceeded, status: http.StatusRequestTimeout, code: "library_preview_cancelled", message: "library.preview_cancelled"},
}, libraryRefusals...)

// libraryDeleteRefusals answers a library deletion that did not delete. Each refusal after admission
// carries the deletion's facts (mm-adr-0013): what was cancelled, what exited, and what still holds the
// library. A deletion fails as library_delete_failed rather than internal so those facts reach the page.
var libraryDeleteRefusals = refusalTable{
	{err: libraries.ErrRelocationProtected, status: http.StatusConflict, code: "relocation_protected", message: "relocation.protected"},
	{err: task.ErrLibraryUnavailable, status: http.StatusConflict, code: "library_busy", message: "library.busy", detail: detailOf(deletionFacts)},
	{err: context.Canceled, status: http.StatusRequestTimeout, code: "library_delete_cancelled", message: "library.delete_cancelled", detail: detailOf(deletionFacts)},
	{err: context.DeadlineExceeded, status: http.StatusRequestTimeout, code: "library_delete_cancelled", message: "library.delete_cancelled", detail: detailOf(deletionFacts)},
	{err: database.ErrLibraryNotFound, status: http.StatusNotFound, code: "library_not_found", message: "library.not_found"},
	{status: http.StatusInternalServerError, code: "library_delete_failed", message: "library.delete_failed", detail: detailOf(deletionFacts)},
}

// libraryNotDeleted is a deletion that kept the library, with the facts of what it did meanwhile.
type libraryNotDeleted struct {
	result LibraryDeletion
	err    error
}

func (e *libraryNotDeleted) Error() string { return e.err.Error() }
func (e *libraryNotDeleted) Unwrap() error { return e.err }

func deletionFacts(e *libraryNotDeleted) LibraryDeletion { return e.result }

// LibraryIssues are the settings a library save was refused for.
type LibraryIssues struct {
	Issues []LibraryIssue `json:"issues"`
}

// LibraryIssue is one refused setting: the field, and what is wrong with it in the interface language.
type LibraryIssue struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

func libraryIssues(validation *libraries.ValidationError, locale string) LibraryIssues {
	issues := make([]LibraryIssue, 0, len(validation.Issues))
	for _, issue := range validation.Issues {
		issues = append(issues, LibraryIssue{Field: issue.Field, Message: apiText(locale, issue.Code)})
	}
	return LibraryIssues{Issues: issues}
}

// libraryMessages are the texts of the library family's refusals.
var libraryMessages = map[string]map[string]string{
	"zh-CN": {
		"library.invalid":             "资料库设置有误，请按提示修改。",
		"library.busy":                "资料库正在使用，未删除。请结束列出的工作后重试。",
		"library.delete_cancelled":    "删除请求已取消，资料库未删除。",
		"library.preview_cancelled":   "预览请求已取消。",
		"library.delete_failed":       "删除资料库失败，资料库未删除。",
		"library.relocation_required": "这个资料库已有记录，改根路径要走迁移，才能保留现有记录。",
	},
	"en-US": {
		"library.invalid":             "The library settings are invalid. Fix the fields noted.",
		"library.busy":                "The library is in use and was not deleted. Finish the listed work and retry.",
		"library.delete_cancelled":    "The deletion request was cancelled. The library was not deleted.",
		"library.preview_cancelled":   "The preview request was cancelled.",
		"library.delete_failed":       "The library could not be deleted and was kept.",
		"library.relocation_required": "This library has records. Change its root through relocation to keep them.",
	},
}
