import { useCallback, useState } from 'react';
import { useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { csrfHeaders, getApiErrorMessage, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';

import type { SeriesListItem } from '../../../api/generated';
import { SERIES_LISTING_AREAS } from '../../../session/refreshScopes';


interface UseLibraryCardActionsParams {
  toggleSelectSeries: (id: number) => void;
  patchSeries: (id: number, patch: Partial<SeriesListItem>) => void;
  showError: (key: string) => void;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useLibraryCardActions({
  toggleSelectSeries,
  patchSeries,
  showError,
  showToast,
  t,
}: UseLibraryCardActionsParams) {
  const invalidateLibrary = useLibraryInvalidation();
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
      try {
        const res = await fetch('/api/series/bulk-update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
          body: JSON.stringify({ series_ids: [series.id], is_favorite: !series.is_favorite }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        invalidateLibrary({ areas: SERIES_LISTING_AREAS });
        patchSeries(series.id, { is_favorite: !series.is_favorite });
      } catch (err) {
        console.error('Toggle favorite failed', err);
        showError('home.bulkFavoriteFailed');
      }
    },
    [patchSeries, showError, invalidateLibrary],
  );

  const handleRescanSeries = useCallback(
    async (event: React.MouseEvent, series: SeriesListItem) => {
      event.preventDefault();
      event.stopPropagation();
      setRescanningId(series.id);
      try {
        const res = await fetch(`/api/series/${series.id}/rescan${query({ force: true })}`, {
          method: 'POST',
          headers: { ...localeHeaders(), ...csrfHeaders() },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        showToast(t('home.seriesRescanQueued'), 'success');
      } catch (err) {
        showToast(`${t('home.seriesRescanFailed')}: ${getApiErrorMessage(err, t('home.seriesRescanFailed'))}`, 'error');
      } finally {
        setRescanningId(null);
      }
    },
    [showToast, t],
  );

  return {
    rescanningId,
    handleCardClick,
    handleToggleFavorite,
    handleRescanSeries,
  };
}
