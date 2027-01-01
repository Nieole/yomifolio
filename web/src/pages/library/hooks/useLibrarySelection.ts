import { useCallback, useMemo, useState } from 'react';
import { getApiErrorMessage, HttpError, sendJSON } from '../../../api/http';
import type { BulkUpdateSeriesRequest, SeriesFavoriteUpdate, SelectionResult, SeriesListItem } from '../../../api/generated';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import { useReadStateMutation } from '../../../reading/useReadStateMutation';
import type { searchConditions } from './useLibrarySeries';
import { CATALOG_CHANGED } from '../../../session/refreshHits';

interface UseLibrarySelectionParams {
  allSeries: SeriesListItem[];
  libraryId?: number;
  /** 操作完成后请求重取列表：无限滚动下选中项可能在前几屏，刷新范围由 useLibrarySeries 决定。 */
  onChanged: () => void;
  /** onError 提示一次失败：拿到的是文案键，或服务端已按界面语言给出的原因。 */
  onError: (msg: string) => void;
}

type SelectionReport = (SelectionResult & { rejection?: string }) | 'unknown' | null;

interface UseLibrarySelectionResult {
  isSelectionMode: boolean;
  /** 有序数组，供批量 API 请求体与计数展示。 */
  selectedSeries: number[];
  /** O(1) 成员判定，供 LibraryGrid 逐卡判断是否选中（取代 number[].includes 的 O(n²) 渲染）。 */
  selectedSet: Set<number>;
  bulkProgressUpdating: 'read' | 'unread' | null;
  currentPageSelectedCount: number;
  allCurrentPageSelected: boolean;
  toggleSelectionMode: () => void;
  toggleSelectSeries: (id: number) => void;
  toggleSelectCurrentPage: () => void;
  selectMatching: (query: ReturnType<typeof searchConditions>) => void;
  selecting: boolean;
  clearSelection: () => void;
  keepFailed: (ids: number[]) => void;
  report: SelectionReport;
  dismissReport: () => void;
  bulkFavorite: (isFav: boolean, ids?: number[]) => Promise<void>;
  bulkProgress: (isRead: boolean, ids?: number[]) => Promise<void>;
}

/** 批量选择与精选、读态写入。加入合集由选择栏打开对话框。 */
export function useLibrarySelection({
  allSeries,
  libraryId,
  onChanged,
  onError,
}: UseLibrarySelectionParams): UseLibrarySelectionResult {
  // 批量写完之后，只在页面仍挂着、会话也没换时刷新列表、收起选择与提示；声明的失效照发，那是已经提交的事实。
  const writes = useLatestRequest();
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  // 内部以 Set 承载选择态：成员判定 O(1)，大选择集下逐卡判断不再是 O(n²)。selectedSeries 数组按需派生。
  const [selectedSet, setSelectedSet] = useState<Set<number>>(() => new Set());
  const [bulkProgressUpdating, setBulkProgressUpdating] = useState<'read' | 'unread' | null>(null);

  const selectedSeries = useMemo(() => Array.from(selectedSet), [selectedSet]);
  const currentPageSeriesIds = useMemo(() => allSeries.map((s) => s.id), [allSeries]);
  const currentPageSelectedCount = useMemo(
    () => currentPageSeriesIds.reduce((n, id) => (selectedSet.has(id) ? n + 1 : n), 0),
    [currentPageSeriesIds, selectedSet],
  );
  const allCurrentPageSelected =
    currentPageSeriesIds.length > 0 && currentPageSelectedCount === currentPageSeriesIds.length;

  const matches = useLatestRequest();
  const [selecting, setSelecting] = useState(false);
  const stopMatching = useCallback(() => {
    matches.invalidate();
    setSelecting(false);
  }, [matches]);
  const selectMatching: UseLibrarySelectionResult['selectMatching'] = (query) => {
    setSelecting(true);
    void matches.run(signal => sendJSON<number[]>('GET', '/api/series/matching-ids', { query, signal }), {
      onSuccess: ids => setSelectedSet(new Set(ids)),
      onError: err => onError(getApiErrorMessage(err, 'home.selection.matchFailed')),
      onSettled: () => setSelecting(false),
    });
  };

  const toggleSelectionMode = useCallback(() => {
    stopMatching();
    setIsSelectionMode((prev) => {
      if (prev) setSelectedSet(new Set());
      return !prev;
    });
  }, [stopMatching]);

  const toggleSelectSeries = useCallback((id: number) => {
    stopMatching();
    setIsSelectionMode(true);
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, [stopMatching]);

  const toggleSelectCurrentPage = useCallback(() => {
    stopMatching();
    setSelectedSet((prev) => {
      const allSelected =
        currentPageSeriesIds.length > 0 && currentPageSeriesIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allSelected) {
        currentPageSeriesIds.forEach((id) => next.delete(id));
      } else {
        currentPageSeriesIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }, [currentPageSeriesIds, stopMatching]);

  const clearSelection = useCallback(() => {
    stopMatching();
    setSelectedSet(new Set());
    setIsSelectionMode(false);
  }, [stopMatching]);

  const [report, setReport] = useState<SelectionReport>(null);
  function finish(selection?: SelectionResult) {
    if (selection) {
      setReport(selection);
      setSelectedSet(new Set(selection.failed));
      setIsSelectionMode(selection.failed.length > 0);
    } else if (libraryId === undefined) clearSelection();
    else setReport('unknown');
    onChanged();
  }

  function fail(err: unknown, fallback: string, ids: number[]) {
    if (libraryId !== undefined && err instanceof HttpError && [400, 401, 403, 413, 422].includes(err.status)) {
      setReport({ succeeded: [], failed: [], skipped: ids, rejection: getApiErrorMessage(err, '') });
      return;
    }
    if (libraryId !== undefined) setReport('unknown');
    onError(getApiErrorMessage(err, fallback));
  }

  async function bulkFavorite(isFav: boolean, ids = selectedSeries) {
    if (!ids.length) return;
    await writes.write(
      signal => sendJSON<SeriesFavoriteUpdate>('POST', '/api/series/bulk-update', {
        body: { series_ids: ids, library_id: libraryId, is_favorite: isFav } satisfies BulkUpdateSeriesRequest, signal,
      }),
      {
        invalidates: CATALOG_CHANGED,
        onSuccess: result => finish(result.selection),
        onError: err => fail(err, 'home.bulkFavoriteFailed', ids),
      },
    );
  }

  const { markSeries } = useReadStateMutation(writes);
  async function bulkProgress(isRead: boolean, ids = selectedSeries) {
    if (!ids.length) return;
    setBulkProgressUpdating(isRead ? 'read' : 'unread');
    await markSeries(ids, isRead, {
      onSuccess: outcome => {
        if (!outcome.incomplete) finish(outcome.selection);
        else {
          if (libraryId !== undefined) setReport('unknown');
          if (outcome.committed) onChanged();
        }
        if (outcome.incomplete || outcome.warnings) onError('home.bulkProgressFailed');
      },
      onError: err => fail(err, 'home.bulkProgressFailed', ids),
      onSettled: () => setBulkProgressUpdating(null),
    }, libraryId);
  }

  return {
    isSelectionMode,
    selectedSeries,
    selectedSet,
    bulkProgressUpdating,
    currentPageSelectedCount,
    allCurrentPageSelected,
    toggleSelectionMode,
    toggleSelectSeries,
    toggleSelectCurrentPage,
    clearSelection,
    keepFailed: ids => {
      stopMatching();
      setSelectedSet(new Set(ids));
      setIsSelectionMode(ids.length > 0);
    },
    selecting,
    selectMatching,
    report,
    dismissReport: () => setReport(null),
    bulkFavorite,
    bulkProgress,
  };
}
