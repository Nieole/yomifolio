import { useCallback } from 'react';
import { csrfHeaders, getApiErrorMessage, HttpError, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import { useLibraryInvalidation } from '../../session/ApplicationSessionProvider';

export interface SelectionEdit {
  seriesIds: number[];
  addTags: string[];
  removeTags: string[];
  status?: string;
  publisher?: string;
}

interface SelectionResponse {
  updated?: number;
  committed?: boolean;
  committed_series_ids?: number[];
  refresh_failed_series_ids?: number[];
}

export interface SelectionOutcome {
  committed: boolean;
  updated: number;
  refreshFailed: boolean;
  laterError?: string;
}

/** Selection edits declare only effects justified by a committed response. */
export function useBulkSeriesEdit() {
  const invalidateLibrary = useLibraryInvalidation();
  return useCallback(async (input: SelectionEdit): Promise<SelectionOutcome> => {
    let data: SelectionResponse;
    let laterError: string | undefined;
    try {
      const res = await fetch('/api/series/bulk-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify({
          series_ids: input.seriesIds,
          add_tags: input.addTags,
          remove_tags: input.removeTags,
          status: input.status,
          publisher: input.publisher,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      data = (await res.json()) as SelectionResponse;
    } catch (err) {
      // 失败响应体里仍可能报出已提交的那部分：照它刷新，并把后续步骤的报错交给调用方。
      const response = err instanceof HttpError ? (err.body as SelectionResponse | null) : undefined;
      if (!response || (!response.committed && !response.committed_series_ids?.length)) throw err;
      data = response;
      laterError = getApiErrorMessage(err, '');
    }
    const knownIDs = data.committed_series_ids;
    const updated = Array.isArray(knownIDs) ? knownIDs.length : (data.updated ?? 0);
    // Responses without an explicit commit flag retain compatibility with older servers.
    const committed = data.committed === true || !!knownIDs?.length || (data.committed === undefined && updated > 0);
    if (committed) invalidateLibrary({ areas: ['catalog', 'collections', 'organize', 'stats', 'reading-lists'] });
    return { committed, updated, refreshFailed: !!data.refresh_failed_series_ids?.length, laterError };
  }, [invalidateLibrary]);
}
