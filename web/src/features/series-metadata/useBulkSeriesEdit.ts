import { useCallback } from 'react';
import { csrfHeaders, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import type { SeriesSelectionEdit } from '../../api/generated';
import { useLibraryInvalidation } from '../../session/ApplicationSessionProvider';
import { SERIES_AND_READING_LIST_AREAS } from '../../session/refreshScopes';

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
 * A selection edit commits the whole selection or none of it: a refused edit throws, and only a
 * committed one declares its effects.
 */
export function useBulkSeriesEdit() {
  const invalidateLibrary = useLibraryInvalidation();
  return useCallback(async (input: SelectionEdit): Promise<SelectionOutcome> => {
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
    const data = (await res.json()) as SeriesSelectionEdit;
    if (data.committed) invalidateLibrary({ areas: SERIES_AND_READING_LIST_AREAS });
    return { committed: data.committed, updated: data.committed_series_ids.length, refreshFailed: data.refresh_failed_series_ids.length > 0 };
  }, [invalidateLibrary]);
}
