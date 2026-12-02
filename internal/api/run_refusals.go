package api

import (
	"net/http"

	"yomifolio/internal/task"
)

// runRefusals answers the task center's refusals: a task or run that is not there, a retry with
// nothing to run again, and a control the run's state does not take. A refused control tells the
// page the run moved on, so it reads the live frame again.
var runRefusals = refusalTable{
	{err: errTaskNotFound, status: http.StatusNotFound, code: "task_not_found", message: "task.not_found"},
	{err: task.ErrRunNotFound, status: http.StatusNotFound, code: "run_not_found", message: "task.run_not_found"},
	{err: errNoRetryableRun, status: http.StatusNotFound, code: "no_retryable_run", message: "task.no_retryable_run"},
	{err: errTaskNotRetryable, status: http.StatusConflict, code: "task_not_retryable", message: "task.not_retryable"},
	{err: errTaskNotRunning, status: http.StatusConflict, code: "run_not_running", message: "task.run_not_running"},
	{err: errTaskNotPaused, status: http.StatusConflict, code: "run_not_paused", message: "task.run_not_paused"},
	{err: errTaskNotPausable, status: http.StatusConflict, code: "run_not_pausable", message: "task.run_not_pausable"},
	{err: errTaskNotCancelable, status: http.StatusConflict, code: "run_not_cancelable", message: "task.run_not_cancelable"},
	{err: errTaskGateUnavailable, status: http.StatusConflict, code: "run_not_controllable", message: "task.run_not_controllable"},
}

// runMessages are the texts of the task center's refusals.
var runMessages = map[string]map[string]string{
	"zh-CN": {
		"task.not_found":            "任务不存在。",
		"task.run_not_found":        "这次运行不存在。",
		"task.no_retryable_run":     "这个任务还没有跑完过的运行，没有可以重试的。",
		"task.not_retryable":        "这类任务不能重试。",
		"task.run_not_running":      "这次运行不在进行中。",
		"task.run_not_paused":       "这次运行没有暂停。",
		"task.run_not_pausable":     "这次运行不能暂停。",
		"task.run_not_cancelable":   "这次运行不能取消。",
		"task.run_not_controllable": "这次运行此刻接不了这个操作，它可能已经收尾。",
	},
	"en-US": {
		"task.not_found":            "Task not found.",
		"task.run_not_found":        "Run not found.",
		"task.no_retryable_run":     "This task has no finished run to retry.",
		"task.not_retryable":        "This task cannot be retried.",
		"task.run_not_running":      "The run is not running.",
		"task.run_not_paused":       "The run is not paused.",
		"task.run_not_pausable":     "This run cannot be paused.",
		"task.run_not_cancelable":   "This run cannot be cancelled.",
		"task.run_not_controllable": "This run cannot take this action right now; it may have finished.",
	},
}
