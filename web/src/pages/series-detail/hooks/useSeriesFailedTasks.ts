import { useCallback, useState } from 'react';
import { getApiErrorMessage, sendJSON } from '../../../api/http';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';
import type { SeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';
import { useCommandNotice } from './useCommandNotice';

/**
 * useSeriesFailedTasks 重试侧栏里本系列失败的任务。重试是工作区上的命令：它只把任务重新排上，不改藏书，
 * 所以不声明失效；还失败着的任务以重读的上下文为准。
 */
export function useSeriesFailedTasks({ command }: Pick<SeriesWorkspace, 'command'>) {
  const { showToast } = useToast();
  const { t } = useI18n();
  const notice = useCommandNotice();
  const [retryingTaskId, setRetryingTaskId] = useState<number | null>(null);

  const retry = useCallback(
    async (taskId: number) => {
      setRetryingTaskId(taskId);
      const retried = await command((signal) => sendJSON('POST', `/api/system/tasks/${taskId}/retry`, { signal }), {
        onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.retryTaskFailed')), 'error'),
      });
      if (retried.status === 'void') return;
      setRetryingTaskId(null);
      if (retried.status === 'done') notice('series.toast.retryTaskQueued', retried.refresh);
    },
    [command, notice, showToast, t],
  );

  return { retryingTaskId, retry };
}
