/**
 * 资料库浏览查询：资料库页的查询值连同它的恢复、写回、规则与结果，值与规则本身见 libraryQuery。
 * 一个页面实例只对应一个资料库（mm-adr-0021），所以查询在挂载时一次恢复好，不随 libId 重来。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { PREFERENCE_KEYS, readPreference, writePreference } from '../../../utils/browserPreferences';
import type { PaginationMode } from '../types';
import {
  DEFAULT_PERSISTED_QUERY,
  parseFiltersFromSearch,
  patchQuery,
  readStoredQuery,
  withView,
  writeFiltersToSearch,
  writeStoredQuery,
  type LibraryQuery,
  type LibraryView,
  type QueryPatch,
} from './libraryQuery';
import { useLibrarySeries, type LibrarySeriesResult } from './useLibrarySeries';

const KEYWORD_DEBOUNCE_MS = 300;
// 本地存档在查询停下来这么久之后才落盘，连续输入不逐字写。
const STORE_DELAY_MS = 400;

export interface LibraryBrowseQuery {
  /** 当前查询；keyword 是输入框里的原文。 */
  query: LibraryQuery;
  /** update 按补丁改查询并回到第 1 页；切换分页模式也走它，于是从头开始。 */
  update: (patch: QueryPatch) => void;
  /** reset 把筛选、排序、每页数与关键词还原成默认并回到第 1 页，分页模式不动。 */
  reset: () => void;
  /** applyView 套用一个保存的视图：视图条件整体换上，识别状态与关键词清空，回到第 1 页。 */
  applyView: (view: LibraryView) => void;
  /** goToPage 翻到第 page 页，查询条件不变。 */
  goToPage: (page: number) => void;
  result: LibrarySeriesResult;
}

interface UseLibraryBrowseQueryParams {
  libId: string | undefined;
  /** 能否按识别状态筛选（管理员）。不能时 URL 与存档里的识别状态照旧保留，只是不发给服务端。 */
  canFilterIdentification: boolean;
}

function readPaginationMode(): PaginationMode {
  return readPreference(PREFERENCE_KEYS.paginationMode) === 'infinite' ? 'infinite' : 'paged';
}

/**
 * useLibraryBrowseQuery 持有资料库页的浏览查询。挂载时恢复：URL 里只要出现一个筛选键就整体以 URL 为准，否则读
 * 这个资料库的本地存档，都没有就是默认值；分页模式读设备偏好。之后查询每变一次，URL 只写非默认值，本地存档在停手后
 * 落盘，关键词防抖之后才发请求。
 */
export function useLibraryBrowseQuery({ libId, canFilterIdentification }: UseLibraryBrowseQueryParams): LibraryBrowseQuery {
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState<LibraryQuery>(() => ({
    ...(parseFiltersFromSearch(searchParams) ?? (libId ? readStoredQuery(libId) : null) ?? DEFAULT_PERSISTED_QUERY),
    paginationMode: readPaginationMode(),
  }));

  // URL 跟着查询走：只写非默认值，别的键不动。别处改了地址（比如带上弹窗参数），筛选键也随即补回。
  useEffect(() => {
    if (!libId) return;
    const next = writeFiltersToSearch(searchParams, query);
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [libId, query, searchParams, setSearchParams]);

  useEffect(() => {
    if (!libId) return;
    const timer = window.setTimeout(() => writeStoredQuery(libId, query), STORE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [libId, query]);

  // 分页模式是设备偏好，所有资料库共用一份。
  useEffect(() => {
    writePreference(PREFERENCE_KEYS.paginationMode, query.paginationMode);
  }, [query.paginationMode]);

  const [searchedKeyword, setSearchedKeyword] = useState(() => query.keyword.trim());
  useEffect(() => {
    const keyword = query.keyword.trim();
    const timer = window.setTimeout(() => setSearchedKeyword(keyword), KEYWORD_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query.keyword]);

  const searched = useMemo(
    () => ({ ...query, keyword: searchedKeyword, activeIdentification: canFilterIdentification ? query.activeIdentification : null }),
    [query, searchedKeyword, canFilterIdentification],
  );
  const result = useLibrarySeries({ libId, query: searched, enabled: searchedKeyword === query.keyword.trim() });

  const update = useCallback((patch: QueryPatch) => setQuery((current) => patchQuery(current, patch)), []);
  const reset = useCallback(() => setQuery((current) => ({ ...DEFAULT_PERSISTED_QUERY, paginationMode: current.paginationMode })), []);
  const applyView = useCallback((view: LibraryView) => setQuery((current) => withView(current, view)), []);
  const goToPage = useCallback((page: number) => setQuery((current) => (current.page === page ? current : { ...current, page })), []);

  return { query, update, reset, applyView, goToPage, result };
}
