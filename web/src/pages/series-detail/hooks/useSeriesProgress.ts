import { useCallback, useState } from 'react';
import { getApiErrorMessage } from '../../../api/http';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import { useReadStateMutation } from '../../../reading/useReadStateMutation';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';
import type { SeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';

/**
 * useSeriesProgress 在系列页上把书标记为已读或未读，写完重读工作区。标记声明的失效照发，那是已经提交的事实；
 * 重读、提示与收起忙碌态只在页面仍有效时发生。
 */
export function useSeriesProgress({ reload }: Pick<SeriesWorkspace, 'reload'>) {
  const { showToast } = useToast();
  const { t } = useI18n();
  const request = useLatestRequest();
  const [busy, setBusy] = useState(false);
  const { markBooks } = useReadStateMutation(request);

  const update = useCallback(async (isRead: boolean, bookIds: number[], success: string) => {
    if (!bookIds.length) return;
    setBusy(true);
    const marked = await markBooks(bookIds, isRead, {
      onError: (err) => {
        console.error('Progress update failed', err);
        showToast(getApiErrorMessage(err, t('series.toast.actionFailed')), 'error');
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
    if (request.isCurrent()) setBusy(false);
  }, [markBooks, reload, request, showToast, t]);

  return {
    busy,
    bulkUpdate: useCallback((isRead: boolean, ids: number[]) => update(isRead, ids, 'series.toast.bulkProgressSuccess'), [update]),
    quickToggleBook: useCallback((id: number, isRead: boolean) => update(isRead, [id], 'series.toast.statusUpdated'), [update]),
  };
}
