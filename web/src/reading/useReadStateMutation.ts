import { useCallback, useRef } from 'react';
import { refusalDetail, sendJSON } from '../api/http';
import type { BulkUpdateBookProgressRequest, BulkUpdateSeriesProgressRequest, ReadMarkResult, SelectionResult } from '../api/generated';
import type { LatestRequest, LatestRequestHandlers } from '../hooks/useLatestRequest';
import { CATALOG_CHANGED } from '../session/refreshHits';

/**
 * MarkOutcome 的 committed 表示本次有书写入，warnings 表示有活动记录未写成。
 * 只有 read_marks_incomplete 拒绝列出了已提交的书时，incomplete 才为 true。
 * 已确认范围的系列标记从成功答复的 selection.partial 识别部分完成的系列，它们也列在 failed 或 skipped 中。
 */
export interface MarkOutcome { committed: boolean; incomplete: boolean; warnings: boolean; selection?: SelectionResult }

interface Operation { operation_id: string; occurred_at: string; isRead: boolean }

/**
 * useReadStateMutation 在调用方的取数原语实例上发「标记已读 / 未读」的写，handler 与结局照 write。
 * 有书写入就声明系列列表和阅读清单失效。两种部分提交均交给 onSuccess，调用方按 MarkOutcome 区分。
 * 结局不确定的操作保留身份，重试时重放同一个事实。
 */
export function useReadStateMutation(request: LatestRequest) {
  const pending = useRef(new Map<string, Operation>());
  const mark = useCallback((kind: 'books' | 'series', ids: number[], isRead: boolean, handlers: LatestRequestHandlers<MarkOutcome> = {}, libraryId?: number) => {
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
    const replayed = operation;
    const fact = { is_read: isRead, operation_id: operation.operation_id, occurred_at: operation.occurred_at };
    const body: BulkUpdateBookProgressRequest | BulkUpdateSeriesProgressRequest = kind === 'books'
      ? { book_ids: ids, ...fact } : { series_ids: ids, library_id: libraryId, ...fact };
    return request.write(async (signal): Promise<MarkOutcome> => {
      let committedIds: number[];
      let warnings = 0;
      let incomplete = false;
      let selection: SelectionResult | undefined;
      try {
        const data = await sendJSON<ReadMarkResult>('POST', `/api/${kind}/bulk-progress`, { body, signal });
        committedIds = data.committed_book_ids;
        warnings = data.warnings;
        selection = data.selection;
      } catch (err) {
        // 后面的批次失败时，前面几批已经写进去了：拒绝详情列出那几本书。
        const partial = refusalDetail(err, 'read_marks_incomplete');
        if (!partial?.committed_book_ids.length) throw err;
        committedIds = partial.committed_book_ids;
        incomplete = true;
      }
      // A partial/uncertain request must replay the same fact, including books already committed.
      if (!incomplete && pending.current.get(key) === replayed) pending.current.delete(key);
      if (selection?.failed.length) pending.current.set(JSON.stringify([kind, [...selection.failed].sort((a, b) => a - b)]), replayed);
      return { ...(selection ? { selection } : {}), committed: committedIds.length > 0, incomplete, warnings: warnings > 0 };
    }, { ...handlers, invalidates: (outcome) => (outcome.committed ? CATALOG_CHANGED : null) });
  }, [request]);
  return {
    markBooks: useCallback((ids: number[], isRead: boolean, handlers?: LatestRequestHandlers<MarkOutcome>) => mark('books', ids, isRead, handlers), [mark]),
    markSeries: useCallback((ids: number[], isRead: boolean, handlers?: LatestRequestHandlers<MarkOutcome>, libraryId?: number) => mark('series', ids, isRead, handlers, libraryId), [mark]),
  };
}
