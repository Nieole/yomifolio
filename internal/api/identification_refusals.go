package api

import (
	"net/http"

	"yomifolio/internal/application/identification"
)

// identificationRefusals answers each identification use case refusal. A conflict tells the page the
// series changed under it, so it reads the series again.
var identificationRefusals = refusalTable{
	{err: identification.ErrDenied, status: http.StatusForbidden, code: "admin_required", message: "auth.admin_required"},
	{err: identification.ErrSeriesNotFound, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: identification.ErrLibraryNotFound, status: http.StatusNotFound, code: "library_not_found", message: "library.not_found"},
	{err: identification.ErrNoteNotFound, status: http.StatusNotFound, code: "note_not_found", message: "identification.note_not_found"},
	{err: identification.ErrNoConclusion, status: http.StatusNotFound, code: "no_conclusion", message: "identification.no_conclusion"},
	{err: identification.ErrInvalidAwaiting, status: http.StatusBadRequest, code: "invalid_awaiting", message: "identification.invalid_awaiting"},
	{err: identification.ErrInvalidResearch, status: http.StatusBadRequest, code: "invalid_research", message: "identification.invalid_research"},
	{err: identification.ErrNotIdentifiable, status: http.StatusBadRequest, code: "not_identifiable", message: "identification.not_identifiable"},
	{err: identification.ErrNotANote, status: http.StatusConflict, code: "not_a_note", message: "identification.not_a_note"},
	{err: identification.ErrNoLongerAwaiting, status: http.StatusConflict, code: "not_pending", message: "identification.not_pending"},
	{err: identification.ErrCandidateUnavailable, status: http.StatusConflict, code: "candidate_unavailable", message: "identification.candidate_unavailable"},
}

// identificationMessages are the texts of the identification family's refusals.
var identificationMessages = map[string]map[string]string{
	"zh-CN": {
		"identification.note_not_found":        "这条备注不存在。",
		"identification.no_conclusion":         "这个系列没有用这个来源识别。",
		"identification.invalid_awaiting":      "参数无效：一个决定引用 1 到 5 个已知来源的证据候选，每个来源至多一个；列表的 offset 不小于 0，limit 在 0 到 50 之间。",
		"identification.invalid_research":      "重搜参数无效：搜索词要 1 到 100 个字符，含字母或数字，不含控制字符；wait_ms 在 0 到 30000 之间。",
		"identification.not_identifiable":      "这不是能记为识别的来源条目：来源须是目录来源，结果须指明它的条目。",
		"identification.not_a_note":            "这条上报不是备注，要用识别决定来处理。",
		"identification.not_pending":           "这个系列已在别处处理，不再等这个决定。",
		"identification.candidate_unavailable": "这个候选已不在这个系列的证据包里。",
	},
	"en-US": {
		"identification.note_not_found":        "Note not found.",
		"identification.no_conclusion":         "The series is not identified with this source.",
		"identification.invalid_awaiting":      "Invalid request: a decision cites 1-5 evidence candidates of known sources, at most one per source; the list takes offset at least 0 and limit 0-50.",
		"identification.invalid_research":      "Invalid research: the term needs 1-100 characters with a letter or digit and no control characters; wait_ms is 0-30000.",
		"identification.not_identifiable":      "Not an identification source entry: the source must be a catalogue source and the result must name its entry.",
		"identification.not_a_note":            "This escalation is not a note; it ends with an identification decision.",
		"identification.not_pending":           "This series was handled elsewhere and no longer waits for this decision.",
		"identification.candidate_unavailable": "This candidate is no longer in the series' evidence packet.",
	},
}
