import { useCallback, useRef, useState } from 'react';
import { useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { csrfHeaders, getApiErrorMessage, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import type { MetadataReviewApplication, SeriesContextResponse } from '../../../api/generated';
import { useLatestRequest, type LatestRequest, type ReadOutcome } from '../../../hooks/useLatestRequest';

interface UseSeriesMetadataReviewParams {
  seriesId: string | undefined;
  reload: () => Promise<ReadOutcome<SeriesContextResponse>>;
  showToast: (message: string, level: 'success' | 'error') => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function useSeriesMetadataReview({ seriesId, reload, showToast, t }: UseSeriesMetadataReviewParams) {
  const invalidateLibrary = useLibraryInvalidation();
  // 裁决写完之后，只在仍是这个系列的页面上刷新与提示；一个系列同时只裁决一条，换了系列另算。
  const lifetime = useLatestRequest({ scope: seriesId });
  const deciding = useRef<LatestRequest | null>(null);
  const [busy, setBusy] = useState<{ owner: LatestRequest; reviewId: number } | null>(null);
  const busyMetadataReviewId = busy?.owner === lifetime ? busy.reviewId : null;

  const apply = useCallback(
    async (reviewId: number) => {
      if (!seriesId || !lifetime.isCurrent() || deciding.current === lifetime) return;
      deciding.current = lifetime;
      setBusy({ owner: lifetime, reviewId });
      try {
        const res = await fetch(`/api/metadata/reviews/${reviewId}/apply`, {
          method: 'POST',
          headers: { ...localeHeaders(), ...csrfHeaders() },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        const { outcome } = (await res.json()) as MetadataReviewApplication;
        // locked_skipped 与 no_changes 一个字段也没写，提案仍待裁决。
        const applied = outcome === 'applied' || outcome === 'partial';
        try {
          if (!lifetime.isCurrent()) return;
          const refreshed = await reload();
          // 重读交接的是取代链最终的命运，可能属于换过来的系列；作用域换了就不提示。
          if (!lifetime.isCurrent()) return;
          if (refreshed.status === 'failed') showToast(t(applied ? 'series.toast.savedRefreshFailed' : 'series.content.loadFailed'), 'error');
          else if (refreshed.status === 'landed') showToast(t('series.toast.metadataReviewApplied'), 'success');
        } finally {
          // A known commit outlives this view: publish even after a failed refresh or a target switch.
          if (applied) invalidateLibrary({ areas: ['catalog', 'reviews'] });
        }
      } catch (err) {
        if (!lifetime.isCurrent()) return;
        showToast(`${t('series.toast.metadataReviewApplyFailed')}: ${getApiErrorMessage(err, t('series.toast.metadataReviewApplyFailed'))}`, 'error');
      } finally {
        if (deciding.current === lifetime) deciding.current = null;
        if (lifetime.isCurrent()) setBusy(null);
      }
    },
    [seriesId, lifetime, reload, showToast, t, invalidateLibrary],
  );

  const reject = useCallback(
    async (reviewId: number) => {
      if (!seriesId || !lifetime.isCurrent() || deciding.current === lifetime) return;
      deciding.current = lifetime;
      setBusy({ owner: lifetime, reviewId });
      try {
        const res = await fetch(`/api/metadata/reviews/${reviewId}/reject`, {
          method: 'POST',
          headers: { ...localeHeaders(), ...csrfHeaders() },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        try {
          if (!lifetime.isCurrent()) return;
          const refreshed = await reload();
          if (!lifetime.isCurrent()) return;
          if (refreshed.status === 'failed') showToast(t('series.toast.metadataReviewRejectedRefreshFailed'), 'error');
          else if (refreshed.status === 'landed') showToast(t('series.toast.metadataReviewRejected'), 'success');
        } finally {
          invalidateLibrary({ areas: ['reviews'] });
        }
      } catch (err) {
        if (!lifetime.isCurrent()) return;
        showToast(`${t('series.toast.metadataReviewRejectFailed')}: ${getApiErrorMessage(err, t('series.toast.metadataReviewRejectFailed'))}`, 'error');
      } finally {
        if (deciding.current === lifetime) deciding.current = null;
        if (lifetime.isCurrent()) setBusy(null);
      }
    },
    [seriesId, lifetime, reload, showToast, t, invalidateLibrary],
  );

  return { busyMetadataReviewId, apply, reject };
}
