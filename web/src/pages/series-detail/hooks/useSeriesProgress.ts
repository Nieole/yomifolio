import { useCallback, useState } from 'react';
import type { SeriesContextResponse } from '../../../api/generated';
import { useLatestRequest, type LatestRequest, type ReadOutcome } from '../../../hooks/useLatestRequest';
import { useReadStateMutation } from '../../../reading/useReadStateMutation';

interface UseSeriesProgressParams {
  seriesId: string | undefined;
  reload: () => Promise<ReadOutcome<SeriesContextResponse>>;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useSeriesProgress({ seriesId, reload, showToast, t }: UseSeriesProgressParams) {
  // 标记写完之后，只在仍是这个系列的页面上重读与提示；忙碌标记跟着作用域走，换了系列就不算忙。
  const request = useLatestRequest({ scope: seriesId });
  const [busyOwner, setBusyOwner] = useState<LatestRequest | null>(null);
  const { markBooks } = useReadStateMutation(request);

  const update = useCallback(async (isRead: boolean, bookIds: number[], success: string) => {
    if (!bookIds.length) return;
    setBusyOwner(request);
    const marked = await markBooks(bookIds, isRead, {
      onError: (err) => {
        console.error('Progress update failed', err);
        showToast(t('series.toast.actionFailed'), 'error');
      },
    });
    if (marked.status === 'done') {
      const { committed, incomplete, warnings } = marked.value;
      // 写声明的失效已经让本页上下文重取；这次重读与它合并，看的是最后那次的结局。
      const refreshed = committed || !incomplete ? await reload() : null;
      // 重读作废说明页面已经失效，不提示。
      if (refreshed?.status !== 'void') {
        if (incomplete) showToast(`${t(success)} / ${t('series.toast.actionFailed')}`, 'error');
        else if (refreshed?.status === 'failed' || warnings) showToast(`${t(success)} / ${t('series.content.loadFailed')}`, 'error');
        else showToast(t(success), 'success');
      }
    }
    setBusyOwner((owner) => (owner === request ? null : owner));
  }, [markBooks, reload, request, showToast, t]);

  return {
    busy: busyOwner === request,
    bulkUpdate: useCallback((isRead: boolean, ids: number[]) => update(isRead, ids, 'series.toast.bulkProgressSuccess'), [update]),
    quickToggleBook: useCallback((id: number, isRead: boolean) => update(isRead, [id], 'series.toast.statusUpdated'), [update]),
  };
}
