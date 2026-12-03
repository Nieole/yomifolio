import { useCallback, useEffect, useRef, useState } from 'react';
import { REQUEST_TIMEOUT_MS, csrfHeaders, localeHeaders, query, throwIfNotOk } from '../../api/http';
import type { RunEventsResponse, RunSamplesResponse, RunLive, RunSnapshot, TaskSummary } from '../../api/generated';
import type { TaskAction, TaskCenterFilters, TaskRunHistory, RunDetailView } from './types';
import { useI18n } from '../../i18n/LocaleProvider';
import { useToast } from '../../components/ToastProvider';
import { applyLiveSummary, applyRunToLive } from '../../utils/runLive';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useSessionRecovery, useSessionRunPush } from '../../session/ApplicationSessionProvider';

const EMPTY_LIVE: RunLive = { active: 0, queued: 0, slots: 0, paused: false, paused_all: false, runs: [] };

/** 每个任务中心的查询与运行投影；筛选草稿由页面持有，恢复信号由会话提供。 */
export function useTaskObservation(filters: TaskCenterFilters, taskReloadToken: number) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const { status: runStatusFilter, scope: taskScopeFilter, type: taskTypeFilter, scopeId: appliedTaskScopeId, query: appliedTaskQuery } = filters;
  const [live, setLive] = useState<RunLive>(EMPTY_LIVE);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [taskActionKey, setTaskActionKey] = useState<string | null>(null);
  const [history, setHistory] = useState<TaskRunHistory | undefined>(undefined);
  const [detail, setDetail] = useState<RunDetailView | undefined>(undefined);
  const [bulkPauseBusy, setBulkPauseBusy] = useState(false);
  // 四份投影各自最新者胜；控制动作只 follow，彼此不取代，卸载或会话结束后迟到的结果不再提示、也不再重取。
  const liveRequest = useLatestRequest();
  const tasksRequest = useLatestRequest();
  const historyRequest = useLatestRequest();
  const detailRequest = useLatestRequest();
  const actionRequest = useLatestRequest();

  const buildTaskQuery = useCallback(() => query({
    limit: 50,
    status: runStatusFilter !== 'ALL' ? runStatusFilter : undefined,
    scope: taskScopeFilter !== 'ALL' ? taskScopeFilter : undefined,
    type: taskTypeFilter !== 'ALL' ? taskTypeFilter : undefined,
    scope_id: appliedTaskScopeId.trim() || undefined,
    q: appliedTaskQuery.trim() || undefined,
  }), [appliedTaskQuery, appliedTaskScopeId, taskScopeFilter, runStatusFilter, taskTypeFilter]);

  const fetchLive = useCallback(() => liveRequest.run(async (signal) => {
    const res = await fetch('/api/system/tasks/live', { headers: localeHeaders(), signal });
    await throwIfNotOk(res);
    return (await res.json()) as RunLive | null;
  }, {
    // 认不出形状就当作没有实况可显示：画一片空区，而不是让一份残缺的载荷把整页拖倒。
    onSuccess: (data) => setLive(data && Array.isArray(data.runs) ? data : EMPTY_LIVE),
    onError: (error) => console.error(error),
  }), [liveRequest]);

  // 慢网下先发的响应后到，不能盖掉按新条件取回的那一份。
  const fetchTasks = useCallback(() => {
    setLoadingTasks(true);
    return tasksRequest.run(async (signal) => {
      const res = await fetch(`/api/system/tasks/summary${buildTaskQuery()}`, { headers: localeHeaders(), signal });
      await throwIfNotOk(res);
      return (await res.json()) as TaskSummary[] | null;
    }, {
      onSuccess: (data) => setTasks(Array.isArray(data) ? data : []),
      onError: (error) => {
        console.error(error);
        showToast(t('settings.maintenance.taskCenterLoadFailed'), 'error');
      },
      onSettled: () => setLoadingTasks(false),
    });
  }, [tasksRequest, buildTaskQuery, showToast, t]);

  // 历次运行按需取：清单接口一条运行都不带回来，展开哪一行才去问哪一个任务。
  // 慢网下「展开 A、收起、展开 B」时 A 的响应后到，不能把 A 的历次运行画在 B 底下。
  const fetchTaskRuns = useCallback((taskId: number) => {
    setHistory({ taskId, loading: true });
    return historyRequest.run(async (signal) => {
      const res = await fetch(`/api/system/tasks${query({ task_id: taskId, limit: 20 })}`, { headers: localeHeaders(), signal });
      await throwIfNotOk(res);
      return (await res.json()) as RunSnapshot[] | null;
    }, {
      onSuccess: (data) => setHistory({ taskId, runs: Array.isArray(data) ? data : [] }),
      onError: (error) => {
        console.error(error);
        setHistory({ taskId, runs: [] });
        showToast(t('settings.maintenance.taskCenterLoadFailed'), 'error');
      },
    });
  }, [historyRequest, showToast, t]);

  // 详情面板的两份都按需取：一条运行的事件可能上千条、采样点可能上千个，列表接口一份都不带
  // 回来，点开哪一条才去问哪一条。
  //
  // 两条请求**并发发出、各自成败**：其中一条 500 不该把另一条已经拿到的东西一起抹掉——
  // 用户点开的那一刻，曲线与事件流各自答着一个问题，能答一个总好过一个都不答。
  // 慢网下「点开 A、关掉、点开 B」时 A 的响应后到，同样整份丢弃。
  const fetchRunDetail = useCallback((runID: number, cardId: string) => {
    setDetail({ cardId, loading: true });
    return detailRequest.run((signal) => Promise.allSettled([
      fetch(`/api/system/runs/${runID}/events`, { headers: localeHeaders(), signal })
        .then(async (res) => { await throwIfNotOk(res); return (await res.json()) as RunEventsResponse; }),
      fetch(`/api/system/runs/${runID}/samples`, { headers: localeHeaders(), signal })
        .then(async (res) => { await throwIfNotOk(res); return (await res.json()) as RunSamplesResponse; }),
    ]), {
      onSuccess: ([eventsResult, samplesResult]) => {
        const settled = <T,>(result: PromiseSettledResult<T>) => {
          if (result.status === 'fulfilled') return result.value;
          console.error(result.reason);
          return undefined;
        };
        const events = settled(eventsResult);
        const samples = settled(samplesResult);
        if (!events && !samples) {
          setDetail(undefined);
          showToast(t('settings.maintenance.taskCenterLoadFailed'), 'error');
          return;
        }
        setDetail({ cardId, events, samples });
      },
    });
  }, [detailRequest, showToast, t]);

  // 再点一次同一张卡片就是关掉它，并让在途的响应作废。认卡片而不是认运行：同一条运行会同时
  // 出现在实况区与展开着的历次运行里，认运行的话两张卡片下面各画一份。
  const toggleRunDetail = useCallback((run: RunSnapshot, cardId: string) => {
    if (detail?.cardId === cardId) {
      detailRequest.invalidate();
      setDetail(undefined);
      return;
    }
    void fetchRunDetail(run.run_id, cardId);
  }, [detail, detailRequest, fetchRunDetail]);

  // 收起就是把那一份丢掉，并让在途的响应作废——它回来时那一行已经不展开了。
  const toggleTask = useCallback((taskId: number) => {
    if (history?.taskId === taskId) {
      historyRequest.invalidate();
      setHistory(undefined);
      return;
    }
    void fetchTaskRuns(taskId);
  }, [fetchTaskRuns, history, historyRequest]);

  useEffect(() => {
    void fetchTasks();
    void fetchLive();
  }, [fetchLive, fetchTasks, taskReloadToken]);

  useSessionRunPush(frame => {
    const { live: summary, run } = frame;
    // 那几个汇总数由后端数好了发过来，不从运行列表里现算：这份列表本身可能正缺着一条。
    if (summary) setLive((prev) => applyLiveSummary(prev, summary));
    if (run) {
      // 谁还留在实况区，判据只有 applyRunToLive 一处——它的定序与后端同形。
      setLive((prev) => applyRunToLive(prev, run));
      // 清单那一行的「上次结果」跟着走：推出来的帧只属于仍会变化的运行，而那正是它所属任务
      // 最近的那一次。不跟的话，用户要等下一轮轮询才看得到刚发起的那条落在哪个任务下面。
      setTasks((prev) => prev.map((item) => (item.task_id === run.task_id ? { ...item, last_run: run } : item)));
      // 展开着的那一行同理：已在里面的按运行标识替换，新起的那一条补到最前。
      setHistory((prev) => {
        if (!prev?.runs || prev.taskId !== run.task_id) return prev;
        const runs = prev.runs.some((item) => item.run_id === run.run_id)
          ? prev.runs.map((item) => (item.run_id === run.run_id ? run : item))
          : [run, ...prev.runs];
        return { ...prev, runs };
      });
    }
  });

  const expandedTaskId = useRef<number | undefined>(undefined);
  expandedTaskId.current = history?.taskId;
  const recover = useCallback(() => {
    void fetchTasks();
    void fetchLive();
    if (expandedTaskId.current !== undefined) void fetchTaskRuns(expandedTaskId.current);
  }, [fetchTasks, fetchLive, fetchTaskRuns]);
  useSessionRecovery(recover);

  // 会话恢复立即补拉；每分钟轮询继续兜住没有后续推送的遗漏。
  useEffect(() => {
    const poll = window.setInterval(() => {
      void fetchTasks();
      void fetchLive();
    }, 60000);
    return () => window.clearInterval(poll);
  }, [fetchLive, fetchTasks]);

  // control 发一次控制写请求并提示结果，成功时返回 true，调用方据此重取。写请求不接 follow 的 signal：
  // 已经发出的控制不因离开页面半路断开；离开之后迟到的结果既不提示，也不再重取。
  const control = (url: string, method: 'POST' | 'DELETE', successKey: string | undefined, failureKey: string) =>
    actionRequest.follow(async () => {
      const res = await fetch(url, {
        method,
        headers: { ...localeHeaders(), ...csrfHeaders() },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      return true;
    }, {
      onSuccess: () => { if (successKey) showToast(t(successKey)); },
      onError: (error) => {
        console.error(error);
        showToast(t(failureKey), 'error');
      },
    }).then((outcome) => outcome.status === 'landed');

  // 三个控制动作作用在**运行**上，按运行 id 寻址；重试作用在**任务**上，按**任务 id** 寻址。
  // 同一个任务此刻可以有两条仍会变化的运行（一条在跑、一条排队），按任务发控制请求就答不出
  // 用户按的是哪一张卡片上的按钮。忙碌标记同理按运行分，否则一条排队会把在跑那条的按钮一起灰掉。
  const runTaskAction = async (run: RunSnapshot, action: TaskAction) => {
    const onTask = action === 'retry';
    setTaskActionKey(onTask ? `${run.task_id}:${action}` : `${run.run_id}:${action}`);
    const done = await control(onTask
      ? `/api/system/tasks/${run.task_id}/${action}`
      : `/api/system/runs/${run.run_id}/${action}`, 'POST',
    `settings.maintenance.taskAction.${action}Success`, `settings.maintenance.taskAction.${action}Failed`);
    if (done) {
      await Promise.all([fetchTasks(), fetchLive()]);
      if (history) await fetchTaskRuns(history.taskId);
    }
    setTaskActionKey(null);
  };

  // 人工禁用作用在**任务**上，因此按 task_id 寻址，而不是像三个控制动作那样按运行 id。
  // 它只关掉自动发起：手动发起（重试）在禁用期间照旧可用，那条出口是刻意留着的。
  const toggleTaskAuto = async (task: TaskSummary) => {
    const action = task.disabled ? 'enable' : 'disable';
    setTaskActionKey(`${task.task_id}:auto`);
    const done = await control(`/api/system/tasks/${task.task_id}/${action}`, 'POST',
      `settings.maintenance.taskAction.${action}Success`, `settings.maintenance.taskAction.${action}Failed`);
    if (done) await fetchTasks();
    setTaskActionKey(null);
  };

  // 全部暂停 / 全部恢复：后端把每条运行逐个按下或放行，这里只负责发一次请求再重取。
  const runBulkPause = async (action: 'pause-all' | 'resume-all') => {
    setBulkPauseBusy(true);
    const pause = action === 'pause-all';
    const done = await control(`/api/system/tasks/${action}`, 'POST',
      pause ? 'settings.maintenance.pauseAllSuccess' : 'settings.maintenance.resumeAllSuccess',
      pause ? 'settings.maintenance.pauseAllFailed' : 'settings.maintenance.resumeAllFailed');
    if (done) await Promise.all([fetchTasks(), fetchLive()]);
    setBulkPauseBusy(false);
  };

  const clearTasks = async (status?: 'completed' | 'failed', useCurrentFilters = false) => {
    // 只有按当前筛选清理时才带上筛选；「全部」不算筛选。
    const current = (value: string) => (useCurrentFilters && value !== 'ALL' ? value : undefined);
    const done = await control(`/api/system/tasks${query({
      status: status ?? current(runStatusFilter),
      type: current(taskTypeFilter),
      scope: current(taskScopeFilter),
      scope_id: (useCurrentFilters && appliedTaskScopeId.trim()) || undefined,
    })}`, 'DELETE', undefined, 'organize.toast.actionFailed');
    if (done) await Promise.all([fetchTasks(), fetchLive()]);
  };

  return { live, tasks, loadingTasks, taskActionKey, history, detail, bulkPauseBusy,
    toggleRunDetail, toggleTask, runTaskAction, toggleTaskAuto, runBulkPause, clearTasks };
}
