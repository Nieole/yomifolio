import { useCallback, useRef } from 'react';
import { useLibraryInvalidation } from '../session/ApplicationSessionProvider';
import { csrfHeaders, localeHeaders, refusalDetail, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../api/http';
import type { BulkUpdateBookProgressRequest, BulkUpdateSeriesProgressRequest, ReadMarkResult } from '../api/generated';
import { SERIES_AND_READING_LIST_AREAS } from '../session/refreshScopes';

export interface MarkOutcome { committed: boolean; incomplete: boolean; warnings: boolean }

interface Operation { operation_id: string; occurred_at: string; isRead: boolean }

/** Retain an uncertain operation until its request succeeds, so a retry preserves the original fact. */
export function useReadStateMutation() {
  const invalidateLibrary = useLibraryInvalidation();
  const pending = useRef(new Map<string, Operation>());
  const mark = useCallback(async (kind: 'books' | 'series', ids: number[], isRead: boolean, refreshLocal?: () => Promise<void>) => {
    const key = JSON.stringify([kind, [...ids].sort((a, b) => a - b)]);
    let operation = pending.current.get(key);
    if (!operation || operation.isRead !== isRead) {
      operation = {
        isRead,
        operation_id: Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
        occurred_at: new Date().toISOString(),
      };
      pending.current.set(key, operation);
    }
    const fact = { is_read: isRead, operation_id: operation.operation_id, occurred_at: operation.occurred_at };
    const body: BulkUpdateBookProgressRequest | BulkUpdateSeriesProgressRequest = kind === 'books'
      ? { book_ids: ids, ...fact } : { series_ids: ids, ...fact };
    let committedIds: number[];
    let warnings = 0;
    let incomplete = false;
    try {
      const res = await fetch(`/api/${kind}/bulk-progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      const data = (await res.json()) as ReadMarkResult;
      committedIds = data.committed_book_ids;
      warnings = data.warnings;
    } catch (err) {
      // 后面的批次失败时，前面几批已经写进去了：拒绝详情列出那几本书。
      const partial = refusalDetail(err, 'read_marks_incomplete');
      if (!partial?.committed_book_ids.length) throw err;
      committedIds = partial.committed_book_ids;
      incomplete = true;
    }
    const committed = committedIds.length > 0;
    // A partial/uncertain request must replay the same fact, including books already committed.
    if (!incomplete && pending.current.get(key) === operation) pending.current.delete(key);
    try {
      // The action's authoritative refresh must settle before its own shared invalidation.
      if (committed || !incomplete) await refreshLocal?.();
    } finally {
      if (committed) invalidateLibrary({ areas: SERIES_AND_READING_LIST_AREAS });
    }
    return { committed, incomplete, warnings: warnings > 0 };
  }, [invalidateLibrary]);
  return {
    markBooks: useCallback((ids: number[], isRead: boolean, refreshLocal?: () => Promise<void>) => mark('books', ids, isRead, refreshLocal), [mark]),
    markSeries: useCallback((ids: number[], isRead: boolean, refreshLocal?: () => Promise<void>) => mark('series', ids, isRead, refreshLocal), [mark]),
  };
}
