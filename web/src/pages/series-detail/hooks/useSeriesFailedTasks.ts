import { useCallback, useState } from 'react';
import { csrfHeaders, getApiErrorMessage, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import type { SeriesFailedTask } from '../types';

interface UseSeriesFailedTasksParams {
  seriesId: string | undefined;
  setFailedTasks: React.Dispatch<React.SetStateAction<SeriesFailedTask[]>>;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useSeriesFailedTasks({ seriesId, setFailedTasks, showToast, t }: UseSeriesFailedTasksParams) {
  const [retryingTaskId, setRetryingTaskId] = useState<number | null>(null);

  const retry = useCallback(
    async (taskId: number) => {
      setRetryingTaskId(taskId);
      try {
        const retried = await fetch(`/api/system/tasks/${taskId}/retry`, {
          method: 'POST',
          headers: { ...localeHeaders(), ...csrfHeaders() },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(retried);
        showToast(t('series.toast.retryTaskQueued'), 'success');
        if (seriesId) {
          const res = await fetch(`/api/system/tasks${query({ scope: 'series', scope_id: seriesId, status: 'failed', limit: 5 })}`, {
            headers: localeHeaders(),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
          await throwIfNotOk(res);
          const tasks: unknown = await res.json();
          setFailedTasks(Array.isArray(tasks) ? (tasks as SeriesFailedTask[]) : []);
        }
      } catch (err) {
        showToast(getApiErrorMessage(err, t('series.toast.retryTaskFailed')), 'error');
      } finally {
        setRetryingTaskId(null);
      }
    },
    [seriesId, setFailedTasks, showToast, t],
  );

  return { retryingTaskId, retry };
}
