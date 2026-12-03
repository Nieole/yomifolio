import { useCallback, useRef, useState } from 'react';
import { getApiErrorMessage, sendJSON } from '../../../api/http';
import type { MetadataReviewApplication, MetadataReviewOutcome, MetadataReviewRejection } from '../../../api/generated';
import { useToast } from '../../../components/ToastProvider';
import { useI18n } from '../../../i18n/LocaleProvider';
import type { SeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';
import { REVIEWS_CHANGED, type LibraryChange } from '../../../session/refreshHits';

// 应用提案写进了字段：系列变了，提案也离开了审核队列。
const FIELDS_APPLIED: LibraryChange = { areas: ['catalog', 'reviews'] };

/**
 * useSeriesMetadataReview 在系列页上裁决这个系列的提案。采纳与驳回都是工作区上的命令，写完重读上下文；一个系列
 * 同时只裁决一条，在途的那条没结束之前，别的裁决不发请求。
 */
export function useSeriesMetadataReview({ seriesId, command }: Pick<SeriesWorkspace, 'seriesId' | 'command'>) {
  const { showToast } = useToast();
  const { t } = useI18n();
  const deciding = useRef(false);
  const [busyMetadataReviewId, setBusyMetadataReviewId] = useState<number | null>(null);

  const apply = useCallback(
    async (reviewId: number) => {
      if (!seriesId || deciding.current) return;
      deciding.current = true;
      setBusyMetadataReviewId(reviewId);
      const decided = await command(
        (signal) => sendJSON<MetadataReviewApplication>('POST', `/api/metadata/reviews/${reviewId}/apply`, { signal }),
        {
          invalidates: ({ outcome }) => (wroteFields(outcome) ? FIELDS_APPLIED : null),
          onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.metadataReviewApplyFailed')), 'error'),
        },
      );
      deciding.current = false;
      if (decided.status === 'void') return;
      setBusyMetadataReviewId(null);
      if (decided.status !== 'done') return;
      if (decided.refresh === 'landed') showToast(t('series.toast.metadataReviewApplied'), 'success');
      else showToast(t(wroteFields(decided.value.outcome) ? 'series.toast.savedRefreshFailed' : 'series.content.loadFailed'), 'error');
    },
    [seriesId, command, showToast, t],
  );

  const reject = useCallback(
    async (reviewId: number) => {
      if (!seriesId || deciding.current) return;
      deciding.current = true;
      setBusyMetadataReviewId(reviewId);
      const decided = await command(
        (signal) => sendJSON<MetadataReviewRejection>('POST', `/api/metadata/reviews/${reviewId}/reject`, { signal }),
        {
          invalidates: REVIEWS_CHANGED,
          onError: (err) => showToast(getApiErrorMessage(err, t('series.toast.metadataReviewRejectFailed')), 'error'),
        },
      );
      deciding.current = false;
      if (decided.status === 'void') return;
      setBusyMetadataReviewId(null);
      if (decided.status !== 'done') return;
      if (decided.refresh === 'landed') showToast(t('series.toast.metadataReviewRejected'), 'success');
      else showToast(t('series.toast.metadataReviewRejectedRefreshFailed'), 'error');
    },
    [seriesId, command, showToast, t],
  );

  return { busyMetadataReviewId, apply, reject };
}

// wroteFields：locked_skipped 与 no_changes 一个字段也没写，提案仍待裁决。
function wroteFields(outcome: MetadataReviewOutcome): boolean {
  return outcome === 'applied' || outcome === 'partial';
}
