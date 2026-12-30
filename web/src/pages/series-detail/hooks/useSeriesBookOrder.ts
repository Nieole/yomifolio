import { useCallback, useState } from 'react';
import { getApiErrorMessage, sendJSON } from '../../../api/http';
import type {
  SeriesBookOrderState,
  SeriesBookSortMode,
  SeriesBookSortModeRequest,
} from '../../../api/generated';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';
import type { SeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';
import { useCommandNotice } from './useCommandNotice';

/**
 * useSeriesBookOrder 封装管理员对「系列书序」的写命令：提交后自动重读系列上下文并声明系列失效，
 * 使书序、分卷、继续阅读与默认封面即时同步。
 */
export function useSeriesBookOrder({
  seriesId,
  command,
}: Pick<SeriesWorkspace, 'seriesId' | 'command'>) {
  const { showToast } = useToast();
  const { t } = useI18n();
  const notice = useCommandNotice();
  const [isUpdating, setIsUpdating] = useState(false);

  const setMode = useCallback(
    async (mode: SeriesBookSortMode): Promise<boolean> => {
      if (!seriesId) return false;
      setIsUpdating(true);
      const body: SeriesBookSortModeRequest = { mode };
      const outcome = await command(
        (signal) =>
          sendJSON<SeriesBookOrderState>('PUT', `/api/series/${seriesId}/book-order/mode`, {
            body,
            signal,
          }),
        {
          invalidates: { seriesId },
          onError: (err) => showToast(getApiErrorMessage(err, t('series.bookOrder.updateFailed')), 'error'),
        },
      );
      if (outcome.status === 'void') return false;
      setIsUpdating(false);
      if (outcome.status === 'done') {
        notice('series.bookOrder.modeUpdated', outcome.refresh);
        return true;
      }
      return false;
    },
    [seriesId, command, notice, showToast, t],
  );

  return {
    isUpdating,
    setMode,
  };
}
