import { useCallback, useState } from 'react';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import { useReadStateMutation } from '../../../reading/useReadStateMutation';

interface UseSeriesProgressParams {
  reload: (requireFresh?: boolean) => Promise<void>;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useSeriesProgress({ reload, showToast, t }: UseSeriesProgressParams) {
  // 标记写完之后，只在页面仍挂着、会话也没换时刷新、提示与收起忙碌态；失效广播照发，那是已经提交的事实。
  const lifetime = useLatestRequest();
  const [busy, setBusy] = useState(false);
  const { markBooks } = useReadStateMutation();

  const update = useCallback(async (isRead: boolean, bookIds: number[], success: string) => {
    if (!bookIds.length) return;
    setBusy(true);
    try {
      let refreshFailed = false;
      const outcome = await markBooks(bookIds, isRead, async () => {
        if (!lifetime.isCurrent()) return;
        try { await reload(true); } catch { refreshFailed = true; }
      });
      if (!lifetime.isCurrent()) return;
      if (outcome.incomplete) showToast(`${t(success)} / ${t('series.toast.actionFailed')}`, 'error');
      else if (refreshFailed || outcome.warnings) showToast(`${t(success)} / ${t('series.content.loadFailed')}`, 'error');
      else showToast(t(success), 'success');
    } catch (err) {
      console.error('Progress update failed', err);
      if (lifetime.isCurrent()) showToast(t('series.toast.actionFailed'), 'error');
    } finally {
      if (lifetime.isCurrent()) setBusy(false);
    }
  }, [markBooks, reload, lifetime, showToast, t]);

  return {
    busy,
    bulkUpdate: useCallback((isRead: boolean, ids: number[]) => update(isRead, ids, 'series.toast.bulkProgressSuccess'), [update]),
    quickToggleBook: useCallback((id: number, isRead: boolean) => update(isRead, [id], 'series.toast.statusUpdated'), [update]),
  };
}
