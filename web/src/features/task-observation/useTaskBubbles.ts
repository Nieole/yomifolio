import { useState, useRef, useEffect, useCallback } from 'react';
import type { TaskBubbleEntry } from './types';
import { useSessionRecovery, useSessionRunPush } from '../../session/ApplicationSessionProvider';
import { errorCode, sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import type { RunSnapshot } from '../../api/generated';
import { isTerminalRunStatus } from '../../utils/runStatus';

export function useTaskBubbles() {
  const [entries, setEntries] = useState<Record<number, TaskBubbleEntry>>({});
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const revisions = useRef(new Map<number, symbol>());
  const recovery = useLatestRequest();
  const cleanupTimers = useRef<Map<number, number>>(new Map());

  // 新增或更新任务气泡，为终态安排延时移除
  //（完成 8s、其余终态 20s）；再次收到同一次运行会先取消旧的延时定时器。
  // 推送帧与恢复时取回的运行都按可能缺字段来读：缺了运行 id 的帧认不出是哪个气泡，直接丢掉。
  const ingestRunSnapshot = useCallback((progress: Partial<RunSnapshot>) => {
    if (!progress.run_id || !Number.isSafeInteger(progress.run_id) || progress.run_id < 1) return;
    const key = progress.run_id;
    revisions.current.set(key, Symbol());
    const entry: TaskBubbleEntry = {
      run_id: key,
      metrics: progress.metrics,
      params: progress.params,
      type: progress.type || '',
      status: progress.status || 'running',
      message: progress.message || '',
      message_code: progress.message_code,
      message_params: progress.message_params,
      error: progress.error,
      current: progress.current ?? 0,
      total: progress.total ?? 0,
      scope_name: progress.scope_name,
      updatedAt: Date.now(),
    };
    setEntries((prev) => ({ ...prev, [key]: entry }));
    const existingTimer = cleanupTimers.current.get(key);
    if (existingTimer) {
      clearTimeout(existingTimer);
      cleanupTimers.current.delete(key);
    }
    if (isTerminalRunStatus(entry.status)) {
      const timer = window.setTimeout(() => {
        setEntries((prev) => {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
        cleanupTimers.current.delete(key);
        revisions.current.delete(key);
      }, entry.status === 'completed' ? 8000 : 20000);
      cleanupTimers.current.set(key, timer);
    }
  }, []);

  const dismiss = useCallback((key: number) => {
    revisions.current.delete(key);
    setEntries((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    const timer = cleanupTimers.current.get(key);
    if (timer) {
      clearTimeout(timer);
      cleanupTimers.current.delete(key);
    }
  }, []);

  const clearFinished = useCallback(() => {
    setEntries((prev) => {
      const next: Record<number, TaskBubbleEntry> = {};
      for (const [id, entry] of Object.entries(prev)) {
        const key = Number(id);
        if (!isTerminalRunStatus(entry.status)) {
          next[key] = entry;
        } else {
          revisions.current.delete(key);
          const timer = cleanupTimers.current.get(key);
          if (timer) {
            clearTimeout(timer);
            cleanupTimers.current.delete(key);
          }
        }
      }
      return next;
    });
  }, []);

  useSessionRunPush(frame => {
    if (frame.run) ingestRunSnapshot(frame.run);
  });

  useSessionRecovery(() => {
    // 新一次恢复取代上一次；同一次里各个气泡各自成败。期间推送已改过的气泡以推送为准。
    recovery.invalidate();
    for (const runId of Object.keys(entriesRef.current).map(Number)) {
      const revision = revisions.current.get(runId);
      void recovery.follow((signal) => sendJSON<RunSnapshot>('GET', `/api/system/runs/${runId}`, { signal }), {
        onSuccess: (data) => {
          if (revision !== revisions.current.get(runId) || !entriesRef.current[runId]) return;
          if (data.run_id === runId) ingestRunSnapshot(data);
        },
        onError: (error) => {
          if (revision !== revisions.current.get(runId)) return;
          if (errorCode(error) === 'run_not_found') dismiss(runId);
          else console.warn('Failed to recover task bubble', error);
        },
      });
    }
  });

  useEffect(() => {
    const timers = cleanupTimers.current;
    return () => {
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return { entries, dismiss, clearFinished };
}
