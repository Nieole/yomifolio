/**
 * 本文件是合集页右栏成员的取数逻辑：智能书架按 offset 逐页追加，手工合集一次取完。
 * 只有最新一次请求的响应能落到界面上。
 * 维护时应保证 total 始终是命中总数而非当前已加载条数，右栏计数才能与左栏对上。
 */

import { useCallback, useRef, useState } from 'react';
import type { CollectionSeriesItem, CollectionView, SeriesListItem, SmartCollectionSeriesResponse, SmartFilter } from '../../api/generated';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';

// 智能书架没回显每页条数时的兜底，与后端 defaultSmartCollectionPageLimit 一致。
const FALLBACK_PAGE_SIZE = 30;
// 服务端一页最多给的成员数（organize.MaxSmartCollectionPageLimit），多要会被拒绝。
const MAX_SMART_PAGE = 100;

/** CollectionMember 是右栏的一张成员卡：手工合集的成员与智能书架的书架项都收成这个形状。 */
export type CollectionMember = Pick<CollectionSeriesItem, 'series_id' | 'series_name' | 'cover_path' | 'book_count'>;

function memberOf(item: SeriesListItem): CollectionMember {
  return { series_id: item.id, series_name: item.title || item.name, cover_path: item.cover_path, book_count: item.book_count };
}

// 追加页按 series_id 合并：翻页期间成员集合可能已变，重复项只保留一份。
function mergeByID(prev: CollectionMember[], page: CollectionMember[]): CollectionMember[] {
  if (prev.length === 0) return page;
  const seen = new Set(prev.map((item) => item.series_id));
  return prev.concat(page.filter((item) => !seen.has(item.series_id)));
}

export interface UseCollectionSeriesResult {
  items: CollectionMember[];
  // 命中总数：智能书架取响应里的 total，手工合集就是取回的条数。
  total: number;
  hasMore: boolean;
  loading: boolean;
  error: { message: string; append: boolean } | null;
  open: (c: CollectionView) => void;
  loadMore: () => void;
  refresh: (c: CollectionView) => void;
  clear: () => void;
  removeSeries: (seriesID: number) => void;
}

/**
 * useCollectionSeries 供合集页右栏使用。
 * onSmartFilterLoaded 把响应里的筛选定义回灌给选中项，让右栏读到的定义与左栏列表保持一致。
 */
export function useCollectionSeries(
  onSmartFilterLoaded: (viewID: string, filter: SmartFilter) => void,
): UseCollectionSeriesResult {
  const [error, setError] = useState<UseCollectionSeriesResult['error']>(null);
  const [items, setItems] = useState<CollectionMember[]>([]);
  const [total, setTotal] = useState(0);
  const [paged, setPaged] = useState(false);
  const [loading, setLoading] = useState(false);
  const itemsRef = useRef<CollectionMember[]>([]);
  // 慢网下先发的响应后到，不能盖掉用户已经切过去的合集：成员、翻页与清空共用这一条最新者胜。
  const request = useLatestRequest();
  // 下一页的起点跟着响应走，而不是跟着渲染闭包，连点两次也不会重取同一页。
  const cursorRef = useRef<{ collection: CollectionView; nextOffset: number; pageSize: number } | null>(null);

  const applyItems = useCallback((next: CollectionMember[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const requestSmartPage = useCallback((c: CollectionView, offset: number, pageSize: number, refreshLoaded = false) => {
    const continuationSize = cursorRef.current?.pageSize ?? FALLBACK_PAGE_SIZE;
    setError(null);
    setLoading(true);
    // 第一页不指定 limit，交给后端用这个书架配置的每页大小；往后翻沿用它回显的值。
    const paging = offset > 0 || refreshLoaded ? { limit: pageSize, offset } : {};
    void request.run(
      (signal) => sendJSON<SmartCollectionSeriesResponse>('GET', `/api/collection-views/smart/${c.numeric_id}/series`, { query: paging, signal }),
      {
        onSuccess: (payload) => {
          const page = payload.items.map(memberOf);
          const merged = offset > 0 ? mergeByID(itemsRef.current, page) : page;
          applyItems(merged);
          // 追加请求一条新成员都没带回来时，把总数收敛到实际条数，免得「加载更多」永远消不掉。
          setTotal(offset > 0 && page.length === 0 ? merged.length : payload.total);
          const effectivePageSize = refreshLoaded ? continuationSize : payload.limit > 0 ? payload.limit : pageSize;
          cursorRef.current = { collection: c, nextOffset: offset + page.length, pageSize: effectivePageSize };
          onSmartFilterLoaded(c.view_id, payload.filter);
        },
        onError: err => {
          setError({ message: getApiErrorMessage(err, ''), append: offset > 0 });
        },
        onSettled: () => setLoading(false),
      },
    );
  }, [applyItems, onSmartFilterLoaded, request]);

  const requestManualSeries = useCallback((c: CollectionView) => {
    setError(null);
    setLoading(true);
    void request.run(
      (signal) => sendJSON<CollectionSeriesItem[]>('GET', `/api/collections/${c.numeric_id}/series`, { signal }),
      {
        onSuccess: (rows) => {
          applyItems(rows);
          setTotal(rows.length);
        },
        onError: err => setError({ message: getApiErrorMessage(err, ''), append: false }),
        onSettled: () => setLoading(false),
      },
    );
  }, [applyItems, request]);

  const open = useCallback((c: CollectionView) => {
    const smart = c.kind === 'smart';
    applyItems([]);
    // 先用左栏那个准确的计数占位，第一页回来前右栏也不会报错数。
    setTotal(c.series_count);
    setPaged(smart);
    cursorRef.current = null;
    if (smart) requestSmartPage(c, 0, FALLBACK_PAGE_SIZE);
    else requestManualSeries(c);
  }, [applyItems, requestSmartPage, requestManualSeries]);

  const refresh = useCallback((c: CollectionView) => {
    if (c.kind !== 'smart') requestManualSeries(c);
    // 第一页还没落地就没有已载入的范围（比如刚改完筛选重开）：照打开时那样取第一页。
    else if (!cursorRef.current) requestSmartPage(c, 0, FALLBACK_PAGE_SIZE);
    // 重取已经载入的这些，但一页不超过服务端的上限；超出的部分之后再「加载更多」。
    else requestSmartPage(c, 0, Math.min(MAX_SMART_PAGE, Math.max(itemsRef.current.length, cursorRef.current.pageSize)), true);
  }, [requestSmartPage, requestManualSeries]);

  const loadMore = useCallback(() => {
    const cursor = cursorRef.current;
    if (!cursor || cursor.nextOffset <= 0) return;
    requestSmartPage(cursor.collection, cursor.nextOffset, cursor.pageSize);
  }, [requestSmartPage]);

  const clear = useCallback(() => {
    request.invalidate();
    cursorRef.current = null;
    applyItems([]);
    setTotal(0);
    setPaged(false);
    setError(null);
    setLoading(false);
  }, [applyItems, request]);

  const removeSeries = useCallback((seriesID: number) => {
    const next = itemsRef.current.filter((item) => item.series_id !== seriesID);
    if (next.length === itemsRef.current.length) return;
    applyItems(next);
    setTotal((prev) => Math.max(0, prev - 1));
  }, [applyItems]);

  return {
    items,
    total,
    // 取数期间不给「加载更多」，既避免与首页请求打架，也免得重复取同一页。
    hasMore: paged && !error && !loading && items.length < total,
    loading,
    error,
    open,
    loadMore,
    refresh,
    clear,
    removeSeries,
  };
}
