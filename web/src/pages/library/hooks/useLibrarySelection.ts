import { useCallback, useMemo, useState } from 'react';
import { useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { csrfHeaders, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import type { SeriesListItem } from '../../../api/generated';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import { useReadStateMutation } from '../../../reading/useReadStateMutation';
import { SERIES_LISTING_AREAS } from '../../../session/refreshScopes';

interface UseLibrarySelectionParams {
  allSeries: SeriesListItem[];
  /** 操作完成后请求重取列表：无限滚动下选中项可能在前几屏，刷新范围由 useLibrarySeries 决定。 */
  onChanged: () => void;
  /** 错误时提示 */
  onError: (msg: string) => void;
}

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
  clearSelection: () => void;
  bulkFavorite: (isFav: boolean) => Promise<void>;
  bulkProgress: (isRead: boolean) => Promise<void>;
}

/**
 * useLibrarySelection：批量选择 + 批量动作（收藏 / 已读 / 未读 / 加合集由调用方做）。
 * 加合集由 LibraryHeader 直接打开 modal，不进这里。
 */
export function useLibrarySelection({
  allSeries,
  onChanged,
  onError,
}: UseLibrarySelectionParams): UseLibrarySelectionResult {
  const invalidateLibrary = useLibraryInvalidation();
  // 批量写完之后，只在页面仍挂着、会话也没换时刷新列表、收起选择与提示；失效广播照发，那是已经提交的事实。
  const lifetime = useLatestRequest();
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

  const toggleSelectionMode = useCallback(() => {
    setIsSelectionMode((prev) => {
      if (prev) setSelectedSet(new Set());
      return !prev;
    });
  }, []);

  const toggleSelectSeries = useCallback((id: number) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectCurrentPage = useCallback(() => {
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
  }, [currentPageSeriesIds]);

  const clearSelection = useCallback(() => {
    setSelectedSet(new Set());
    setIsSelectionMode(false);
  }, []);

  const bulkFavorite = useCallback(
    async (isFav: boolean) => {
      if (selectedSeries.length === 0) return;
      try {
        const res = await fetch('/api/series/bulk-update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
          body: JSON.stringify({ series_ids: selectedSeries, is_favorite: isFav }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
        invalidateLibrary({ areas: SERIES_LISTING_AREAS });
        if (!lifetime.isCurrent()) return;
        clearSelection();
        onChanged();
      } catch (err) {
        console.error('Bulk favorite failed', err);
        if (lifetime.isCurrent()) onError('home.bulkFavoriteFailed');
      }
    },
    [selectedSeries, clearSelection, onChanged, onError, lifetime, invalidateLibrary],
  );

  const { markSeries } = useReadStateMutation();
  const bulkProgress = useCallback(
    async (isRead: boolean) => {
      if (selectedSeries.length === 0) return;
      setBulkProgressUpdating(isRead ? 'read' : 'unread');
      try {
        const outcome = await markSeries(selectedSeries, isRead);
        if (!lifetime.isCurrent()) return;
        if (outcome.committed || !outcome.incomplete) onChanged();
        if (outcome.incomplete || outcome.warnings) onError('home.bulkProgressFailed');
        if (!outcome.incomplete) clearSelection();
      } catch (err) {
        console.error('Bulk progress failed', err);
        if (lifetime.isCurrent()) onError('home.bulkProgressFailed');
      } finally {
        if (lifetime.isCurrent()) setBulkProgressUpdating(null);
      }
    },
    [selectedSeries, clearSelection, onChanged, onError, markSeries, lifetime],
  );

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
    bulkFavorite,
    bulkProgress,
  };
}
