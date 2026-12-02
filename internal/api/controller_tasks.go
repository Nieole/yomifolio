// HTTP task controls and filtering adapt to the application-owned task engine and restart registry.

package api

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/task"
)

// taskRelauncher 用原运行的作用域与**任务参数**重新发起同一个任务。返回 errTaskAlreadyRunning
// 表示同一任务已在运行（映射为 409），返回其它错误视为内部错误（映射为 500）。
//
// **发起方由调用方给**：用户点重试是手动，重启之后的续跑是**恢复**。它不是这里的默认值——
// 猜错的话，半夜自己接着跑的那条运行会在界面上写着「手动」，而那正是用户要的答案。
type taskRelauncher func(ctx context.Context, run RunSnapshot, trigger task.Trigger) error

// taskDispatch 是一个（类型，**变体**）在「再发起一次」这件事上的全部声明：怎么发起，
// 以及重启之后**没人看着**时可不可以自己发起。
//
// 两条判据分开写而不是合成一个布尔值（规格关键决定 7）：**可重试**只要求「能再发起一次」，
// **可续跑**还要求「在无人看着时再发起一次也不会造成意外」。合成一个的话，
// 断电后开机 ComicInfo 回写就自己动文件去了。
//
// 方向是单向的：可续跑比可重试严格，因此续跑必须有重启函数——一个「白名单里有、却没人发得起」
// 的类型只会在每次重启时静默什么都不做。
type taskDispatch struct {
	// Relaunch 是这个（类型，变体）的**重启函数**，注册了即**可重试**。
	Relaunch taskRelauncher
	// Resumable 是**可续跑**：服务重启后自动重排队，**发起方**记恢复。
	// 判据是「它会不会改磁盘内容、会不会花钱」——两者都不会才进白名单。
	Resumable bool
}

// taskDispatchKey 是**重启函数**注册表的键：身份四要素里决定「怎么跑」的那两项。
//
// 只按类型分发不够：一个类型下的两个**变体**跑法不同（书哈希重建的前台档与低优先级回填、
// 刮削的全库与单库），按类型分发会把回填重启成前台档——大批次、无停顿，正是回填刻意避开的
// 抢盘跑法，而原来那条仍停在终态。作用域与作用域 id 不进这个键：它们是重启函数从任务快照上
// 读回的**入参**（哪个库、哪个系列），不是挑哪一个重启函数的依据。
type taskDispatchKey struct {
	Type    string
	Variant TaskVariant
}

// errTaskAlreadyRunning 是重试时"同类任务已在运行"的哨兵错误。
var errTaskAlreadyRunning = errors.New("task already running")

// errTaskNotRetryable 是这个（类型，变体）没有注册**重启函数**：没人发得起它的第二次。
var errTaskNotRetryable = errors.New("task is not retryable")

func runDomainIdentity(run RunSnapshot) task.Identity {
	id := task.Identity{Type: task.Type(run.Type), Scope: task.Scope(run.Scope), Variant: task.Variant(run.Variant)}
	if run.ScopeID != nil {
		id.ScopeID = *run.ScopeID
	}
	return id
}

// runStatuses and taskScopes are the values the status and scope filters take.
var (
	runStatuses = []string{string(task.StatusQueued), string(task.StatusRunning), string(task.StatusPaused), string(task.StatusCancelling),
		string(task.StatusCompleted), string(task.StatusCancelled), string(task.StatusFailed), string(task.StatusInterrupted)}
	taskScopes = []string{string(task.ScopeSystem), string(task.ScopeLibrary), string(task.ScopeSeries)}
)

// taskFiltersFromQuery parses the shared run/task query filters: status a run status, scope a task
// scope, scope_id and task_id positive IDs, limit 1 to maxListLimit (every match when left out).
func taskFiltersFromQuery(r *http.Request) (taskFilters, error) {
	query := r.URL.Query()
	filters := taskFilters{
		Type:  strings.TrimSpace(query.Get("type")),
		Query: strings.ToLower(strings.TrimSpace(query.Get("q"))),
	}
	var err error
	if filters.Status, err = parseQueryChoice(r, "status", runStatuses...); err != nil {
		return filters, err
	}
	if filters.Scope, err = parseQueryChoice(r, "scope", taskScopes...); err != nil {
		return filters, err
	}
	scopeID, err := parseQueryInt(r, "scope_id", int64(0), 1, math.MaxInt64)
	if err != nil {
		return filters, err
	}
	if scopeID > 0 {
		filters.ScopeID = &scopeID
	}
	if filters.TaskID, err = parseQueryInt(r, "task_id", int64(0), 1, math.MaxInt64); err != nil {
		return filters, err
	}
	filters.Limit, err = parseQueryInt(r, "limit", 0, 1, maxListLimit)
	return filters, err
}

// mountRuns serves the task center: the run and task listings, controls on a run (by run id) and on
// a task (by task id), and a run's events and samples. Retrying is a launch and answers 202; every
// other control answers what it did with 200.
//
// 重试与禁用作用在**任务**上（前者再发起一次同一件事，后者关掉它的自动发起），一律按**任务 id**
// 寻址（ADR 0007：**任务键**退出寻址）——禁用是身份上的长期属性，而外部库那两类的键带着会话 id，
// 同一身份的两次运行键并不相同。暂停 / 恢复 / 取消作用在**运行**上，按运行 id 寻址——同一个任务
// 此刻可以有两条仍会变化的运行（一条在跑、一条排队），按任务寻址答不出用户按的是哪一条。
// 事件流与**采样**也按**运行**寻址，且**不进推送通道**：详情页打开时才来问这两条。
func (c *runsHTTP) mountRuns(r chi.Router) {
	refusals := runRefusals
	jsonRoute(r, http.MethodGet, "/system/tasks", http.StatusOK, refusals, c.listTasks)
	jsonRoute(r, http.MethodDelete, "/system/tasks", http.StatusOK, refusals, c.clearTasks)
	jsonRoute(r, http.MethodGet, "/system/tasks/live", http.StatusOK, refusals, c.getTaskCenterLive)
	jsonRoute(r, http.MethodGet, "/system/tasks/summary", http.StatusOK, refusals, c.listTaskSummaries)
	jsonRoute(r, http.MethodPost, "/system/tasks/pause-all", http.StatusOK, refusals, c.pauseAllTasks)
	jsonRoute(r, http.MethodPost, "/system/tasks/resume-all", http.StatusOK, refusals, c.resumeAllTasks)
	jsonRoute(r, http.MethodPost, "/system/tasks/{taskID}/retry", http.StatusAccepted, refusals, c.retryTask)
	jsonRoute(r, http.MethodPost, "/system/tasks/{taskID}/disable", http.StatusOK, refusals, c.disableTask)
	jsonRoute(r, http.MethodPost, "/system/tasks/{taskID}/enable", http.StatusOK, refusals, c.enableTask)
	jsonRoute(r, http.MethodPost, "/system/runs/{runID}/pause", http.StatusOK, refusals, c.pauseRun)
	jsonRoute(r, http.MethodPost, "/system/runs/{runID}/resume", http.StatusOK, refusals, c.resumeRun)
	jsonRoute(r, http.MethodPost, "/system/runs/{runID}/cancel", http.StatusOK, refusals, c.cancelRun)
	jsonRoute(r, http.MethodGet, "/system/runs/{runID}/events", http.StatusOK, refusals, c.getRunEvents)
	jsonRoute(r, http.MethodGet, "/system/runs/{runID}/samples", http.StatusOK, refusals, c.getRunSamples)
}

// RunsCleared is how many finished runs a clear removed.
type RunsCleared struct {
	Removed int64 `json:"removed"`
}

// RunsPaused is how many runs pause-all held at their pause gate; runs that cannot pause are skipped.
type RunsPaused struct {
	Paused int `json:"paused"`
}

// RunsResumed is how many runs resume-all let go.
type RunsResumed struct {
	Resumed int `json:"resumed"`
}

// TaskRetry names the task a retry launched again; the run it queued arrives on the push channel.
type TaskRetry struct {
	TaskID int64 `json:"task_id"`
}

// RunControl names the run a pause, resume or cancel acted on; its new state arrives on the push
// channel.
type RunControl struct {
	RunID int64 `json:"run_id"`
}

// listTasks 取一页**运行**。任务中心展开某一行时带上 task_id，取回的就是那个任务的历次运行。
func (c *runsHTTP) listTasks(r *http.Request) ([]RunSnapshot, error) {
	filters, err := taskFiltersFromQuery(r)
	if err != nil {
		return nil, err
	}
	return c.taskEngine.listRunSnapshots(r.Context(), filters)
}

// listTaskSummaries 取**任务清单**：一个任务一行，带它最近一次运行，不带历次运行。
func (c *runsHTTP) listTaskSummaries(r *http.Request) ([]TaskSummary, error) {
	filters, err := taskFiltersFromQuery(r)
	if err != nil {
		return nil, err
	}
	return c.taskEngine.listTaskSummaries(r.Context(), filters)
}

// getTaskCenterLive 取**实况区**那一帧：仍会变化的运行与它们的汇总。它不看筛选参数，理由见 RunLive。
func (c *runsHTTP) getTaskCenterLive(r *http.Request) (RunLive, error) {
	return c.taskEngine.live(r.Context())
}

// clearTasks 按筛选删掉已收尾的运行。关键词与条数由引擎自己丢掉（它们只用于列表展示，用来做删除
// 条件会让「删了什么」不可预期）：判据只留一处，别的调用方绕不过去。
func (c *runsHTTP) clearTasks(r *http.Request) (RunsCleared, error) {
	filters, err := taskFiltersFromQuery(r)
	if err != nil {
		return RunsCleared{}, err
	}
	removed, err := c.taskEngine.clear(r.Context(), filters)
	return RunsCleared{Removed: removed}, err
}

// retryTask 用这个任务最近一次跑完的运行的作用域与入参，再发起一次同一件事。
//
// 这里**不判一次「是不是已经在跑」**：准入只剩一处，而那一处如今的答案不是拒绝而是排队——
// 重启函数回到同一个**身份**上，撞上活动运行就进**排队中**，撞上排队的就被**合并**进去。
// 在这里补一道 409 等于让「什么叫已经在跑」重新有两个答案，而其中一个还会把这次重试丢掉。
func (c *runsHTTP) retryTask(r *http.Request) (TaskRetry, error) {
	taskID, err := parseID(r, "taskID")
	if err != nil {
		return TaskRetry{}, err
	}
	// 「任务不存在」与「它一条跑完的运行都没有」是两条拒绝：后者此刻正跑着第一次，就明明白白列在
	// 任务中心里，答「任务不存在」会把用户支去查一个并不存在的数据丢失。
	run, err := c.taskEngine.snapshotForRetry(r.Context(), taskID)
	if err != nil {
		return TaskRetry{}, err
	}
	relaunch, ok := c.taskEngine.relauncherFor(run.Type, run.Variant)
	if !run.Retryable || !ok {
		return TaskRetry{}, errTaskNotRetryable
	}
	// 用本次重试请求自身的 Accept-Language 构造 ctx，供 relauncher（如 AI 分组）在无持久化
	// locale 时恢复语言。**发起方是手动**：重试是用户按下的那一下，重启之后的续跑另有一条路。
	if err := relaunch(requestContextWithLocale(r), run, task.TriggerManual); err != nil {
		return TaskRetry{}, fmt.Errorf("retry task %d from run %d (%s): %w", taskID, run.RunID, run.Type, err)
	}
	return TaskRetry{TaskID: taskID}, nil
}

// runControl 是暂停 / 恢复 / 取消三条共用的形状：它们只在「调哪个引擎方法」上不同。
//
// 寻址用**运行 id** 而不是**任务键**：队列出现之后，同一个键此刻可以有两条仍会变化的运行
// （一条在跑、一条排队），按键寻址就答不出用户按的是哪一张卡片上的按钮（见 taskEngine.pauseRun）。
// 「这次运行还能不能接受这个动作」一律由领域裁决，拒绝的翻译在 runRefusals。
func (c *runsHTTP) runControl(r *http.Request, control func(int64) error) (RunControl, error) {
	runID, err := parseID(r, "runID")
	if err != nil {
		return RunControl{}, err
	}
	if err := control(runID); err != nil {
		return RunControl{}, err
	}
	return RunControl{RunID: runID}, nil
}

func (c *runsHTTP) pauseRun(r *http.Request) (RunControl, error) {
	return c.runControl(r, c.taskEngine.pauseRun)
}

func (c *runsHTTP) resumeRun(r *http.Request) (RunControl, error) {
	return c.runControl(r, c.taskEngine.resumeRun)
}

func (c *runsHTTP) cancelRun(r *http.Request) (RunControl, error) {
	return c.runControl(r, c.taskEngine.cancelRun)
}

// pauseAllTasks 与 resumeAllTasks 是任务中心顶部那对按钮：**全部暂停就是逐个按下暂停闸门**，
// 不是第二套机制。它们按对象作用在**运行**上，因此不按**任务键**寻址，也没有 404 这条分支。
//
// 答复里是真正动到的条数：不可暂停的运行被跳过（界面上另有说明），
// 而「一条都没动到」与「按下了三条」对用户不是同一件事。
func (c *runsHTTP) pauseAllTasks(r *http.Request) (RunsPaused, error) {
	paused, err := c.taskEngine.pauseAll(r.Context())
	return RunsPaused{Paused: paused}, err
}

func (c *runsHTTP) resumeAllTasks(r *http.Request) (RunsResumed, error) {
	resumed, err := c.taskEngine.resumeAll(r.Context())
	return RunsResumed{Resumed: resumed}, err
}
