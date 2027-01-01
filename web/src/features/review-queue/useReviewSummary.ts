import { createContext, useContext } from 'react';
import type { ReviewInboxSummary } from '../../api/generated';
import { useInsightPanel } from '../../pages/insights/useInsightPanel';
import { REVIEW_BANNER_REFRESH } from '../../session/refreshScopes';

export function useReviewSummary(libraryId: string, enabled = true) {
  const scope = libraryId === '0' ? '' : '?library_id=' + encodeURIComponent(libraryId);
  return useInsightPanel<ReviewInboxSummary>('/api/reviews/inbox/summary' + scope, { enabled, refresh: REVIEW_BANNER_REFRESH });
}

export const ReviewSummaryContext = createContext<ReturnType<typeof useReviewSummary> | null>(null);

export function usePageReviewSummary(libraryId: string) {
  const shared = useContext(ReviewSummaryContext);
  const standalone = useReviewSummary(libraryId, !shared);
  return shared ?? standalone;
}
