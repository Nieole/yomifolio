package api

import (
	"database/sql"
	"errors"
	"net/http"

	"yomifolio/internal/application/relocating"
	"yomifolio/internal/relocation"
)

// errRelocationTargetRequired is a relocation check asked for without a target root.
var errRelocationTargetRequired = errors.New("relocation target root required")

// relocationRefusals answers what relocation and restoration can be refused for beyond the shared
// refusals. A library held by reads or runs answers the shared library_unavailable, and a protected
// one the shared relocation_protected.
var relocationRefusals = refusalTable{
	{err: sql.ErrNoRows, status: http.StatusNotFound, code: "relocation_not_found", message: "relocation.not_found"},
	{err: relocating.ErrRestorationCheckNotFound, status: http.StatusNotFound, code: "restoration_check_not_found", message: "restoration.check_not_found"},
	{err: errRelocationTargetRequired, status: http.StatusBadRequest, code: "relocation_target_required", message: "relocation.target_required"},
	{err: relocating.ErrCheckQueued, status: http.StatusConflict, code: "relocation_check_queued", message: "relocation.check_queued"},
	{err: relocating.ErrConflict, status: http.StatusConflict, code: "relocation_conflict", message: "relocation.conflict"},
	{err: relocation.ErrStalePlan, status: http.StatusConflict, code: "relocation_stale_plan", message: "relocation.stale_plan"},
	{err: relocation.ErrAnomaliesRequireConfirmation, status: http.StatusConflict, code: "relocation_anomalies_require_confirmation", message: "relocation.anomalies_require_confirmation"},
	{err: relocation.ErrPlanNotReady, status: http.StatusConflict, code: "relocation_plan_not_ready", message: "relocation.plan_not_ready"},
}

// relocationMessages are the texts of the relocation family's refusals.
var relocationMessages = map[string]map[string]string{
	"zh-CN": {
		"relocation.not_found":                      "找不到这个资料库、迁移检查或迁移操作。",
		"restoration.check_not_found":               "这次检查不属于这个资料库，请重新检查。",
		"relocation.target_required":                "请先选择目标根目录。",
		"relocation.check_queued":                   "这个资料库已经排着一次检查，请等它结束后查看结果。",
		"relocation.conflict":                       "相关读取或工作尚未退出，无法独占资料库。请等它们结束后重新检查。",
		"relocation.stale_plan":                     "检查之后文件、记录、设置或迁移保护已经变化，请重新检查后再确认。",
		"relocation.anomalies_require_confirmation": "请明确接受当前计划的文件异常后再确认。",
		"relocation.plan_not_ready":                 "现在还不能进行：检查尚未完成或仍有阻断项、缺少必需的确认与设置，或资料库不在迁移保护中。请处理后重新检查。",
	},
	"en-US": {
		"relocation.not_found":                      "The library, relocation check or relocation operation was not found.",
		"restoration.check_not_found":               "This check does not belong to this library. Check again.",
		"relocation.target_required":                "Choose a target root first.",
		"relocation.check_queued":                   "A check of this library is already queued. Review its result once it finishes.",
		"relocation.conflict":                       "Related reads or work prevent exclusive access to the library. Wait for them to exit and check again.",
		"relocation.stale_plan":                     "Files, records, settings or relocation protection changed after the check. Check again before confirming.",
		"relocation.anomalies_require_confirmation": "Explicitly accept the current plan's file anomalies before confirming.",
		"relocation.plan_not_ready":                 "This cannot proceed yet: the check has not finished or still has blockers, a required confirmation or setting is missing, or the library is not under relocation protection. Resolve that and check again.",
	},
}
