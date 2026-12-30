import { useCallback, useState } from 'react';
import { getApiErrorMessage, sendJSON } from '../../../api/http';
import type {
  SeriesBookOrderResetRequest,
  SeriesBookOrderState,
  SeriesBookSortMode,
  SeriesBookSortModeRequest,
  SeriesManualBookOrderRequest,
} from '../../../api/generated';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';
import type { SeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';
import { useCommandNotice } from './useCommandNotice';

/**
 * useSeriesBookOrder 封装管理员对「系列书序」的写命令（切换策略、保存自定义顺序、按自动规则重置）：
 * 提交后自动重读系列上下文并声明系列失效，使书序、分卷、继续阅读与默认封面即时同步。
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

  const saveManualOrder = useCallback(
    async (volume: string, bookIds: number[]): Promise<boolean> => {
      if (!seriesId) return false;
      setIsUpdating(true);
      const body: SeriesManualBookOrderRequest = { volume, book_ids: bookIds };
      const outcome = await command(
        (signal) =>
          sendJSON<SeriesBookOrderState>('PUT', `/api/series/${seriesId}/book-order/manual`, {
            body,
            signal,
          }),
        {
          invalidates: { seriesId },
          onError: (err) => showToast(getApiErrorMessage(err, t('series.bookOrder.saveFailed')), 'error'),
        },
      );
      if (outcome.status === 'void') return false;
      setIsUpdating(false);
      if (outcome.status === 'done') {
        notice('series.bookOrder.manualSaved', outcome.refresh);
        return true;
      }
      return false;
    },
    [seriesId, command, notice, showToast, t],
  );

  const resetManualOrder = useCallback(
    async (volume?: string | null): Promise<boolean> => {
      if (!seriesId) return false;
      setIsUpdating(true);
      const body: SeriesBookOrderResetRequest = volume != null ? { volume } : {};
      const outcome = await command(
        (signal) =>
          sendJSON<SeriesBookOrderState>('POST', `/api/series/${seriesId}/book-order/reset`, {
            body,
            signal,
          }),
        {
          invalidates: { seriesId },
          onError: (err) => showToast(getApiErrorMessage(err, t('series.bookOrder.resetFailed')), 'error'),
        },
      );
      if (outcome.status === 'void') return false;
      setIsUpdating(false);
      if (outcome.status === 'done') {
        notice('series.bookOrder.resetDone', outcome.refresh);
        return true;
      }
      return false;
    },
    [seriesId, command, notice, showToast, t],
  );

  return {
    isUpdating,
    setMode,
    saveManualOrder,
    resetManualOrder,
  };
}
