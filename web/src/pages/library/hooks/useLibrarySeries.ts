import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSessionQueryScope } from '../../../session/ApplicationSessionProvider';
import { getApiErrorMessage, localeHeaders, query, throwIfNotOk } from '../../../api/http';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import {
  type Series,
  type SeriesSearchResponse,
} from '../types';
import { supportsCursorPagination, type AdvancedFilters } from './useLibraryFilters';

interface UseLibrarySeriesParams {
  libId: string | undefined;
  page: number;
  pageSize: number;
  activeTag: string | null;
  activeAuthor: string | null;
  activeStatus: string | null;
  /** 识别状态；只有管理员能按它筛选，其余账号传 null。 */
  activeIdentification?: string | null;
  activeLetter: string | null;
  advanced: AdvancedFilters;
  sortByField: string;
  sortDir: string;
  enabled: boolean;
  keyword?: string;
  // 无限滚动模式：翻到第 2 页及以后时把新数据追加到已有列表（按 id 去重），
  // 而非整页替换。分页模式（false）保持“每页替换”语义。
  appendMode?: boolean;
}

interface UseLibrarySeriesResult {
  allSeries: Series[];
  totalSeries: number;
  loading: boolean;
  // error 为最近一次取列表失败的可读消息（成功后清空）；供页面渲染错误条 + 重试入口。
  error: string | null;
  // 当前查询作用域下已知的「第 N 页起点游标」；排序或筛选一变即为空——旧作用域的游标对新查询无效。
  pageCursorMap: Record<number, string>;
  resetPagination: () => void;
  // 数据变更后的静默重取，覆盖范围与屏幕上显示的范围一致：无限滚动是已累积的全部页，分页模式是当前页。
  refreshLoadedSeries: () => void;
  retry: () => void;
  patchSeries: (id: number, partial: Partial<Series>) => void;
}

// 同一应用会话里相同的搜索在途时只发一次。在途表存的是解析后的数据：Response 的 body 只能读一次，
// 共享它的话后到的那一方读不出东西。一份在途请求可以有几个等待方，各自带着取数原语给的 signal。
interface InflightSearch {
  readonly promise: Promise<SeriesSearchResponse>;
  readonly controller: AbortController;
  waiters: number;
}
const inflightSeriesSearchRequests = new WeakMap<object, Map<string, InflightSearch>>();

const NO_CURSORS: Record<number, string> = {};

async function fetchSeriesSearch(search: string, signal: AbortSignal): Promise<SeriesSearchResponse> {
  const res = await fetch(`/api/series/search${search}`, { headers: localeHeaders(), signal });
  await throwIfNotOk(res);
  return (await res.json()) as SeriesSearchResponse;
}

// requestSeriesSearch 发起或接上同一搜索的在途请求；fresh 时另发一份新的，取代表里那份。
function requestSeriesSearch(scope: object, search: string, signal: AbortSignal, fresh = false): Promise<SeriesSearchResponse> {
  let requests = inflightSeriesSearchRequests.get(scope);
  if (!requests) {
    requests = new Map();
    inflightSeriesSearchRequests.set(scope, requests);
  }
  const cache = requests;
  let entry = fresh ? undefined : cache.get(search);
  if (!entry) {
    const controller = new AbortController();
    const created: InflightSearch = {
      controller,
      waiters: 0,
      promise: fetchSeriesSearch(search, controller.signal).finally(() => {
        if (cache.get(search) === created) cache.delete(search);
      }),
    };
    cache.set(search, created);
    entry = created;
  }
  return awaitInflight(cache, search, entry, signal);
}

// awaitInflight 让一个等待方跟着在途请求：自己的 signal 中止就带着中止原因退出。最后一个等待方退出时
// 请求从表里摘掉并真正中止，之后的同一搜索另发一份，不会接上一个注定以中止收场的请求。
function awaitInflight(cache: Map<string, InflightSearch>, search: string, entry: InflightSearch, signal: AbortSignal): Promise<SeriesSearchResponse> {
  return new Promise((resolve, reject) => {
    let done = false;
    const leave = () => {
      if (done) return false;
      done = true;
      signal.removeEventListener('abort', onAbort);
      entry.waiters -= 1;
      return true;
    };
    const onAbort = () => {
      if (!leave()) return;
      if (entry.waiters === 0) {
        if (cache.get(search) === entry) cache.delete(search);
        entry.controller.abort(signal.reason);
      }
      reject(signal.reason);
    };
    entry.waiters += 1;
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (value) => { if (leave()) resolve(value); },
      (error: unknown) => { if (leave()) reject(error); },
    );
  });
}

/**
 * useLibrarySeries：负责 /api/series/search 的 paged + cursor 调用、
 * 加载/总数状态、分页缓存。供 LibraryGrid / LibraryPagination 共用。
 */
export function useLibrarySeries({
  libId,
  page,
  pageSize,
  activeTag,
  activeAuthor,
  activeStatus,
  activeIdentification = null,
  activeLetter,
  advanced,
  sortByField,
  sortDir,
  enabled,
  keyword = '',
  appendMode = false,
}: UseLibrarySeriesParams): UseLibrarySeriesResult {
  const queryScope = useSessionQueryScope();
  const [allSeries, setAllSeries] = useState<Series[]>([]);
  const [totalSeries, setTotalSeries] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cursorCache, setCursorCache] = useState<{ scope: string; cursors: Record<number, string> }>({
    scope: '',
    cursors: NO_CURSORS,
  });
  const lastLoadedPageRef = useRef(1);
  // 翻页、换筛选与刷新共用这一条最新者胜。本库的目录刷新静默重取屏幕上已有的范围，不动筛选与选择。
  const request = useLatestRequest({ refresh: { libraryId: libId }, onRefresh: () => { if (enabled) refreshLoadedSeries(); } });

  // buildSearchQuery 是 /api/series/search 查询串的唯一拼装口：翻页与刷新必须带同一套筛选条件，
  // 各拼各的就会出现「刷新回来的那一页不属于当前筛选」。cursor 为空即走 offset 分页。
  const buildSearchQuery = useCallback(
    (pageNumber: number, cursor: string) =>
      query({
        libraryId: libId ?? '',
        limit: pageSize,
        page: pageNumber,
        cursor: cursor || undefined,
        tags: activeTag || undefined,
        authors: activeAuthor || undefined,
        status: activeStatus || undefined,
        identification: activeIdentification || undefined,
        letter: activeLetter || undefined,
        readState: advanced.readState || undefined,
        minRating: advanced.minRating,
        maxRating: advanced.maxRating,
        minProgress: advanced.minProgress,
        maxProgress: advanced.maxProgress,
        addedWithinDays: advanced.addedWithinDays,
        sortBy: sortByField && sortDir ? `${sortByField}_${sortDir}` : undefined,
        q: keyword || undefined,
      }),
    [
      libId,
      pageSize,
      activeTag,
      activeAuthor,
      activeStatus,
      activeIdentification,
      activeLetter,
      advanced,
      sortByField,
      sortDir,
      keyword,
    ],
  );

  // 游标的作用域是「除页码外的整套查询条件」：换排序、换筛选、换每页数量都会让缓存里的游标失效。
  // 缓存连同作用域一起存，作用域一变就自然读不到旧游标——不依赖任何 effect 谁先谁后。
  const cursorScope = useMemo(() => buildSearchQuery(0, ''), [buildSearchQuery]);
  const pageCursorMap = cursorCache.scope === cursorScope ? cursorCache.cursors : NO_CURSORS;
  const targetKey = JSON.stringify([cursorScope, page, enabled]);
  const active = useRef({ key: targetKey });
  if (active.current.key !== targetKey) active.current = { key: targetKey };
  const scope = active.current;
  useEffect(() => {
    active.current = scope;
    return () => { if (active.current === scope) active.current = { key: '' }; };
  }, [scope]);

  const fetchPage = useCallback(
    (pageNumber: number, silent = false) => {
      if (!libId || active.current !== scope) return;
      if (!silent) setLoading(true);
      setError(null);
      const cursor = supportsCursorPagination(sortByField) && pageNumber > 1 ? pageCursorMap[pageNumber] : '';

      void request.run((signal) => requestSeriesSearch(queryScope, buildSearchQuery(pageNumber, cursor || ''), signal, silent), {
        onSuccess: (data) => {
          if (active.current !== scope) return;
          const items = data.items || [];
          const total = data.total || 0;
          // 无限滚动往前滚（page>1）时按 id 合并：更新已存在项的最新数据、追加新增项，
          // 顺序保持不变，于是滚动加载会累积而不是整屏替换。
          // 筛选/排序变化会把 page 重置为 1，届时走替换分支，自然清空累积列表。
          if (appendMode && pageNumber > 1) {
            setAllSeries((prev) => {
              if (prev.length === 0) return items;
              const incoming = new Map(items.map((item) => [item.id, item]));
              const merged = prev.map((s) => incoming.get(s.id) ?? s);
              const seen = new Set(prev.map((s) => s.id));
              for (const item of items) {
                if (!seen.has(item.id)) merged.push(item);
              }
              return merged;
            });
          } else {
            setAllSeries(items);
          }
          // 游标分页（cursor 翻页）的后端响应不做 COUNT，total 恒为 0；此时不能用它覆盖
          // 第 1 页已取得的真实总数，否则 totalSeries 归零会让分页控件（totalSeries > 0）消失。
          // 仅在非游标请求（带真实 total）时才更新总数。
          if (cursor) {
            if (total > 0) setTotalSeries(total);
          } else {
            setTotalSeries(total);
          }
          if (data.next_cursor && supportsCursorPagination(sortByField)) {
            const nextCursor = data.next_cursor;
            // 闭包里的 cursorScope 是发这次请求时的作用域：与缓存里的对不上就另起一张表，
            // 免得把这条游标混进别的作用域。
            setCursorCache((prev) => ({
              scope: cursorScope,
              cursors:
                prev.scope === cursorScope
                  ? { ...prev.cursors, [pageNumber + 1]: nextCursor }
                  : { [pageNumber + 1]: nextCursor },
            }));
          }
          lastLoadedPageRef.current = pageNumber;
        },
        onError: (err) => {
          if (active.current !== scope) return;
          console.error('Failed to fetch series page', err);
          setError(getApiErrorMessage(err, ''));
        },
        onSettled: () => {
          if (active.current === scope) setLoading(false);
        },
      });
    },
    [libId, sortByField, pageCursorMap, cursorScope, appendMode, buildSearchQuery, queryScope, scope, request],
  );

  /**
   * refreshLoadedPages 重取第 1..lastPage 页并按 id 就地更新已累积的列表：不追加、不删除，
   * 条数与顺序不变。走 offset 分页（不带 cursor），因而既不依赖也不改写 pageCursorMap，
   * 向前滚动的游标链保持原样。整批是一次请求，翻页/换筛选发起的新请求会整批取代它。
   */
  const refreshLoadedPages = useCallback(
    (lastPage: number) => {
      if (!libId || active.current !== scope) return;
      setError(null);
      const pages = Array.from({ length: lastPage }, (_, index) => index + 1);
      void request.run(
        (signal) => Promise.all(pages.map((pageNumber) => requestSeriesSearch(queryScope, buildSearchQuery(pageNumber, ''), signal, true))),
        {
          onSuccess: (responses) => {
            if (active.current !== scope) return;
            const incoming = new Map<number, Series>();
            for (const data of responses) {
              for (const item of data.items || []) incoming.set(item.id, item);
            }
            setAllSeries((prev) => prev.map((s) => incoming.get(s.id) ?? s));
            // 第 1 页是 offset 请求，带真实 total。
            setTotalSeries(responses[0]?.total || 0);
          },
          onError: (err) => {
            if (active.current !== scope) return;
            console.error('Failed to refresh loaded series pages', err);
            setError(getApiErrorMessage(err, ''));
          },
        },
      );
    },
    [libId, buildSearchQuery, queryScope, scope, request],
  );

  // 查询条件、页码或启用状态变了才取当前页。fetchPage 还随游标缓存变化，经 ref 调最新的那一个，
  // 免得每收到一条游标就重取一遍。
  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;
  useEffect(() => {
    if (!enabled || !libId) return;
    fetchPageRef.current(page);
  }, [enabled, libId, page, cursorScope]);

  const resetPagination = useCallback(() => {
    setCursorCache({ scope: '', cursors: NO_CURSORS });
    lastLoadedPageRef.current = 1;
  }, []);

  // 无限滚动下屏幕上是第 1..page 页的累积结果，只重取当前页会让前几屏停在旧数据上；
  // 分页模式下屏幕上就只有当前页，重取当前页即可（且必须整页替换，才能反映新增与删除）。
  const refreshLoadedSeries = useCallback(() => {
    if (!libId || active.current !== scope) return;
    if (appendMode && page > 1) refreshLoadedPages(page);
    else fetchPage(page, true);
  }, [libId, appendMode, page, refreshLoadedPages, fetchPage, scope]);

  // retry：错误条的重试入口，非静默重取当前页（显示 loading 并清除错误）。
  const retry = useCallback(() => {
    if (libId) fetchPage(page);
  }, [libId, page, fetchPage]);

  const patchSeries = useCallback((id: number, partial: Partial<Series>) => {
    if (active.current !== scope) return;
    setAllSeries((prev) => prev.map((s) => (s.id === id ? { ...s, ...partial } : s)));
  }, [scope]);

  return {
    allSeries,
    totalSeries,
    loading,
    error,
    pageCursorMap,
    resetPagination,
    refreshLoadedSeries,
    retry,
    patchSeries,
  };
}
