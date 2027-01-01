import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSessionQueryScope } from '../../../session/ApplicationSessionProvider';
import { getApiErrorMessage, query as queryString, sendJSON, type QueryValue } from '../../../api/http';
import { useLatestRequest } from '../../../hooks/useLatestRequest';
import type { SeriesListItem, SeriesPage } from '../../../api/generated';
import { supportsCursorPagination, type LibraryQuery } from './libraryQuery';

interface UseLibrarySeriesParams {
  libId: string | undefined;
  /** 要发出去的查询：关键词是防抖之后的那一份，识别状态已按权限去掉。 */
  query: LibraryQuery;
  /** 关键词还在防抖时为 false：这时不取数。 */
  enabled: boolean;
}

/** LibrarySeriesResult 是资料库浏览查询的结果。 */
export interface LibrarySeriesResult {
  allSeries: SeriesListItem[];
  totalSeries: number;
  emptyLibrary?: SeriesPage['empty_library'];
  loading: boolean;
  /** 最近一次取列表失败的可读消息，成功后清空；页面据它渲染错误条与重试入口。 */
  error: string | null;
  /** 数据变更后的静默重取，覆盖范围与屏幕上显示的范围一致：无限滚动是已累积的全部页，分页模式是当前页。 */
  refreshLoadedSeries: () => void;
  /** 错误条的重试：非静默重取当前页。 */
  retry: () => void;
  /** 就地修补一条已加载的系列，不重取。 */
  patchSeries: (id: number, partial: Partial<SeriesListItem>) => void;
}

type SearchParams = Readonly<Record<string, QueryValue>>;

// 同一应用会话里相同的搜索在途时只发一次，不存结果：请求一落定就从表里摘掉。在途表存的是解码后的数据，
// 一份在途请求可以有几个等待方，各自带着取数原语给的 signal。
interface InflightSearch {
  readonly promise: Promise<SeriesPage>;
  readonly controller: AbortController;
  waiters: number;
}
const inflightSeriesSearchRequests = new WeakMap<object, Map<string, InflightSearch>>();

const NO_CURSORS: Record<number, string> = {};

// requestSeriesSearch 发起或接上同一搜索的在途请求；fresh 时另发一份新的，取代表里那份。
function requestSeriesSearch(scope: object, params: SearchParams, signal: AbortSignal, fresh = false): Promise<SeriesPage> {
  let requests = inflightSeriesSearchRequests.get(scope);
  if (!requests) {
    requests = new Map();
    inflightSeriesSearchRequests.set(scope, requests);
  }
  const cache = requests;
  const search = queryString(params);
  let entry = fresh ? undefined : cache.get(search);
  if (!entry) {
    const controller = new AbortController();
    const created: InflightSearch = {
      controller,
      waiters: 0,
      promise: sendJSON<SeriesPage>('GET', '/api/series/search', { query: params, signal: controller.signal }).finally(() => {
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
function awaitInflight(cache: Map<string, InflightSearch>, search: string, entry: InflightSearch, signal: AbortSignal): Promise<SeriesPage> {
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

// searchConditions 是 /api/series/search 除页码与游标外的整套条件：翻页与刷新必须带同一套，
// 各拼各的就会出现「刷新回来的那一页不属于当前筛选」。
export function searchConditions(libId: string, query: LibraryQuery): SearchParams {
  const { advanced } = query;
  return {
    libraryId: libId,
    recent: query.recent,
    limit: query.pageSize,
    tag: query.activeTag || undefined,
    author: query.activeAuthor || undefined,
    status: query.activeStatus || undefined,
    identification: query.activeIdentification || undefined,
    letter: query.activeLetter || undefined,
    readState: advanced.readState || undefined,
    minRating: advanced.minRating,
    maxRating: advanced.maxRating,
    minProgress: advanced.minProgress,
    maxProgress: advanced.maxProgress,
    addedWithinDays: advanced.addedWithinDays,
    sortBy: query.sortByField && query.sortDir ? `${query.sortByField}_${query.sortDir}` : undefined,
    q: query.keyword || undefined,
  };
}

/**
 * useLibrarySeries 是资料库浏览查询取数的一半：按查询取 /api/series/search 的一屏（offset 或游标），
 * 持有列表、总数、加载与错误状态和游标缓存。只由 useLibraryBrowseQuery 调用。
 */
export function useLibrarySeries({ libId, query, enabled }: UseLibrarySeriesParams): LibrarySeriesResult {
  const queryScope = useSessionQueryScope();
  const [allSeries, setAllSeries] = useState<SeriesListItem[]>([]);
  const [emptyLibrary, setEmptyLibrary] = useState<SeriesPage['empty_library']>();
  const [totalSeries, setTotalSeries] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState<{ scope: string; page: number }>();
  const [error, setError] = useState<string | null>(null);
  const [cursorCache, setCursorCache] = useState<{ scope: string; cursors: Record<number, string> }>({
    scope: '',
    cursors: NO_CURSORS,
  });
  const { page, sortByField } = query;
  const appendMode = query.paginationMode === 'infinite';

  const conditions = useMemo(() => searchConditions(libId ?? '', query), [libId, query]);
  // 游标的作用域是「除页码外的整套查询条件」加上分页模式：换排序、换筛选、换每页数量或换分页模式，缓存里的游标
  // 都对新查询无效。缓存连同作用域一起存，作用域一变就自然读不到旧游标，不依赖任何 effect 谁先谁后。
  const cursorScope = useMemo(() => JSON.stringify([conditions, appendMode]), [conditions, appendMode]);
  const pageCursorMap = cursorCache.scope === cursorScope ? cursorCache.cursors : NO_CURSORS;
  // 翻页、换查询与刷新共用这一条最新者胜。请求按屏幕要显示的那一屏分作用域：查询条件、页码或启用状态一换，
  // 换下来的那一屏迟到的结果、错误与就地修补都不落地，它的闭包里留下的重取也不发起。本库的目录刷新静默重取
  // 屏幕上已有的范围，不动查询与选择。
  const request = useLatestRequest({
    scope: [cursorScope, page, enabled],
    refresh: { libraryId: libId === '0' ? undefined : libId },
    onRefresh: () => { if (enabled) refreshLoadedSeries(); },
  });

  const fetchPage = useCallback(
    (pageNumber: number, silent = false) => {
      if (!libId || !request.isCurrent()) return;
      if (!silent) setLoading(true);
      setError(null);
      const cursor = supportsCursorPagination(sortByField) && pageNumber > 1 ? pageCursorMap[pageNumber] : undefined;

      // 返回累积列表时从第一页重新取，受实际命中数约束，避免按地址里的任意页码并发发请求。
      const restore = appendMode && pageNumber > 1 && !allSeries.length;
      void request.run(async (signal) => {
        if (!restore) return requestSeriesSearch(queryScope, { ...conditions, page: pageNumber, cursor }, signal, silent);
        let data = await requestSeriesSearch(queryScope, { ...conditions, page: 1 }, signal);
        const total = data.total;
        const items = new Map(data.items.map(item => [item.id, item]));
        for (let n = 2; n <= pageNumber && data.items.length && items.size < total; n++) {
          signal.throwIfAborted();
          data = await requestSeriesSearch(queryScope, { ...conditions, page: n }, signal);
          const before = items.size;
          for (const item of data.items) items.set(item.id, item);
          if (items.size === before) break;
        }
        return { ...data, total, items: [...items.values()] };
      }, {
        onSuccess: (data) => {
          setEmptyLibrary(data.empty_library);
          const items = data.items;
          setLoaded({ scope: cursorScope, page: pageNumber });
          const total = data.total;
          // 无限滚动往后翻（page>1）时按 id 合并：更新已存在项的最新数据、追加新增项，顺序保持不变，
          // 于是滚动加载会累积而不是整屏替换。改了查询就回到第 1 页，走替换分支，累积列表自然清空。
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
          // 游标请求的答复不做 COUNT，total 恒为 0；不能用它覆盖第 1 页取得的真实总数，否则分页控件
          // （totalSeries > 0）会消失。只有不带游标的请求才更新总数。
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
        },
        onError: (err) => {
          console.error('Failed to fetch series page', err);
          setError(getApiErrorMessage(err, ''));
        },
        onSettled: () => setLoading(false),
      });
    },
    [libId, allSeries.length, sortByField, pageCursorMap, cursorScope, appendMode, conditions, queryScope, request],
  );

  /**
   * refreshLoadedPages 重取第 1..lastPage 页并按 id 就地更新已累积的列表：不追加、不删除，
   * 条数与顺序不变。走 offset 分页（不带 cursor），因而既不依赖也不改写游标缓存，
   * 向后翻的游标链保持原样。整批是一次请求，翻页或换查询发起的新请求会整批取代它。
   */
  const refreshLoadedPages = useCallback(
    (lastPage: number) => {
      if (!libId || !request.isCurrent()) return;
      setError(null);
      const pages = Array.from({ length: lastPage }, (_, index) => index + 1);
      void request.run(
        (signal) => Promise.all(pages.map((pageNumber) => requestSeriesSearch(queryScope, { ...conditions, page: pageNumber }, signal, true))),
        {
          onSuccess: (responses) => {
            const incoming = new Map<number, SeriesListItem>();
            for (const data of responses) {
              for (const item of data.items) incoming.set(item.id, item);
            }
            setAllSeries((prev) => prev.map((s) => incoming.get(s.id) ?? s));
            // 第 1 页是 offset 请求，带真实 total。
            setTotalSeries(responses[0]?.total || 0);
          },
          onError: (err) => {
            console.error('Failed to refresh loaded series pages', err);
            setError(getApiErrorMessage(err, ''));
          },
        },
      );
    },
    [libId, conditions, queryScope, request],
  );

  // 查询条件、页码或启用状态变了才取当前页。fetchPage 还随游标缓存变化，经 ref 调最新的那一个，
  // 免得每收到一条游标就重取一遍。
  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;
  useEffect(() => {
    if (!enabled || !libId) return;
    fetchPageRef.current(page);
  }, [enabled, libId, page, cursorScope]);

  // 无限滚动下屏幕上是第 1..page 页的累积结果，只重取当前页会让前几屏停在旧数据上；
  // 分页模式下屏幕上就只有当前页，重取当前页即可（且必须整页替换，才能反映新增与删除）。
  const refreshLoadedSeries = useCallback(() => {
    if (!libId || !request.isCurrent()) return;
    if (appendMode && page > 1 && allSeries.length) refreshLoadedPages(Math.min(page, allSeries.length));
    else fetchPage(page, true);
  }, [libId, allSeries.length, appendMode, page, refreshLoadedPages, fetchPage, request]);

  const retry = useCallback(() => {
    if (libId) fetchPage(page);
  }, [libId, page, fetchPage]);

  const patchSeries = useCallback((id: number, partial: Partial<SeriesListItem>) => {
    if (!request.isCurrent()) return;
    setAllSeries((prev) => prev.map((s) => (s.id === id ? { ...s, ...partial } : s)));
  }, [request]);

  // 换页提交后，到取数 effect 启动前，旧的列表尾部仍可能可见。此时不能跳过新页继续翻。
  const pending = appendMode && enabled && error === null && (loaded?.scope !== cursorScope || loaded.page !== page);
  return { allSeries, emptyLibrary, totalSeries, loading: loading || pending, error, refreshLoadedSeries, retry, patchSeries };
}
