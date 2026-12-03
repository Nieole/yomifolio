import { useCallback, useState } from 'react';
import { getApiErrorMessage, sendJSON } from '../../../api/http';
import { useLatestRequest } from '../../../hooks/useLatestRequest';

import type { BulkUpdateSeriesRequest, SeriesListItem } from '../../../api/generated';
import { CATALOG_CHANGED } from '../../../session/refreshHits';

interface UseLibraryCardActionsParams {
  toggleSelectSeries: (id: number) => void;
  patchSeries: (id: number, patch: Partial<SeriesListItem>) => void;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useLibraryCardActions({
  toggleSelectSeries,
  patchSeries,
  showToast,
  t,
}: UseLibraryCardActionsParams) {
  // 离开资料库页之后才答复的写不改卡片、不提示；已提交的收藏照样失效目录。
  const actions = useLatestRequest();
  const [rescanningId, setRescanningId] = useState<number | null>(null);

  // 只管多选：进详情由卡片自身的 <Link> 导航，这里再 navigate 一次会把历史栈压成两条。
  const handleCardClick = useCallback(
    (series: SeriesListItem) => {
      toggleSelectSeries(series.id);
    },
    [toggleSelectSeries],
  );

  const handleToggleFavorite = useCallback(
    async (event: React.MouseEvent, series: SeriesListItem) => {
      event.preventDefault();
      event.stopPropagation();
      const isFavorite = !series.is_favorite;
      await actions.write(
        (signal) => sendJSON('POST', '/api/series/bulk-update', { body: { series_ids: [series.id], is_favorite: isFavorite } satisfies BulkUpdateSeriesRequest, signal }),
        {
          invalidates: CATALOG_CHANGED,
          onSuccess: () => patchSeries(series.id, { is_favorite: isFavorite }),
          onError: (err) => {
            console.error('Toggle favorite failed', err);
            showToast(getApiErrorMessage(err, t('home.bulkFavoriteFailed')), 'error');
          },
        },
      );
    },
    [actions, patchSeries, showToast, t],
  );

  const handleRescanSeries = useCallback(
    async (event: React.MouseEvent, series: SeriesListItem) => {
      event.preventDefault();
      event.stopPropagation();
      setRescanningId(series.id);
      await actions.write((signal) => sendJSON('POST', `/api/series/${series.id}/rescan`, { query: { force: true }, signal }), {
        onSuccess: () => showToast(t('home.seriesRescanQueued'), 'success'),
        onError: (err) => showToast(getApiErrorMessage(err, t('home.seriesRescanFailed')), 'error'),
        onSettled: () => setRescanningId(null),
      });
    },
    [actions, showToast, t],
  );

  return {
    rescanningId,
    handleCardClick,
    handleToggleFavorite,
    handleRescanSeries,
  };
}
