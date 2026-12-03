import { useCallback } from 'react';
import { sendJSON } from '../../api/http';
import type { SeriesSelectionEdit } from '../../api/generated';
import type { LatestRequest, LatestRequestHandlers } from '../../hooks/useLatestRequest';
import { CATALOG_CHANGED } from '../../session/refreshHits';

export interface SelectionEdit {
  seriesIds: number[];
  addTags: string[];
  removeTags: string[];
  status?: string;
  publisher?: string;
}

export interface SelectionOutcome {
  committed: boolean;
  updated: number;
  refreshFailed: boolean;
}

/**
 * useBulkSeriesEdit 在调用方的取数原语实例上发批量编辑，handler 与结局照 write。A selection edit commits the
 * whole selection or none of it: a refused edit fails, and only a committed one declares its effects.
 */
export function useBulkSeriesEdit(request: LatestRequest) {
  return useCallback((input: SelectionEdit, handlers: LatestRequestHandlers<SelectionOutcome> = {}) =>
    request.write(async (signal): Promise<SelectionOutcome> => {
      const data = await sendJSON<SeriesSelectionEdit>('POST', '/api/series/bulk-edit', {
        body: {
          series_ids: input.seriesIds,
          add_tags: input.addTags,
          remove_tags: input.removeTags,
          status: input.status,
          publisher: input.publisher,
        },
        signal,
      });
      return { committed: data.committed, updated: data.committed_series_ids.length, refreshFailed: data.refresh_failed_series_ids.length > 0 };
    }, { ...handlers, invalidates: (outcome) => (outcome.committed ? CATALOG_CHANGED : null) }),
  [request]);
}
