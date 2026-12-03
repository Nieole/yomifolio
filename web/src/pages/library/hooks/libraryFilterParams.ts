/**
 * 资料库筛选的 URL 编码：parseFiltersFromSearch 与 writeFiltersToSearch 成对，键名与「等于默认值不写」
 * 的规则只在这一处，两边须同改，否则分享出去的链接读不回原样。资料库与智能书架共用的高级筛选模型也在这里。
 */

import { DEFAULT_PAGE_SIZE } from '../types';

// AdvancedFilters 对齐智能书架的筛选维度：阅读状态 / 评分区间 / 进度区间 / 加入天数。
// null 表示该维度不筛选。收成单一对象以减少 hook 的 state 数量与穿透面。
export interface AdvancedFilters {
  readState: string | null; // 'unread' | 'reading' | 'completed' | null
  minRating: number | null; // 0–10
  maxRating: number | null;
  minProgress: number | null; // 0–100
  maxProgress: number | null;
  addedWithinDays: number | null;
}

export const EMPTY_ADVANCED_FILTERS: AdvancedFilters = {
  readState: null,
  minRating: null,
  maxRating: null,
  minProgress: null,
  maxProgress: null,
  addedWithinDays: null,
};

export function hasAdvancedFilters(a: AdvancedFilters): boolean {
  return (
    a.readState !== null ||
    a.minRating !== null ||
    a.maxRating !== null ||
    a.minProgress !== null ||
    a.maxProgress !== null ||
    a.addedWithinDays !== null
  );
}

// 资料库可以按识别状态筛选（只对管理员开放），取值与服务端的识别状态一一对应。
export const IDENTIFICATION_STATUSES = ['unprocessed', 'identified', 'awaiting_owner', 'needs_recheck', 'not_found', 'owner_reviewed'] as const;

export function parseIdentificationParam(v: string | null): string | null {
  return v && (IDENTIFICATION_STATUSES as readonly string[]).includes(v) ? v : null;
}

const VALID_SORT_DIRS = new Set(['asc', 'desc']);
// 需与后端 seriesSearchSort.supportsCursor() 保持一致。books/volumes/pages 为 NOT NULL 整数列，
// 方向匹配的 *_desc 索引 + (name,id) tie-break 使 keyset 前滚稳定；rating 可空、read 为每用户派生值，故不纳入。
const SUPPORTS_CURSOR_FIELDS = new Set(['name', 'updated', 'created', 'favorite', 'books', 'volumes', 'pages']);

export function supportsCursorPagination(field: string) {
  return SUPPORTS_CURSOR_FIELDS.has(field);
}

function setOrDelete(params: URLSearchParams, key: string, value: string | null) {
  if (value && value !== '') {
    params.set(key, value);
  } else {
    params.delete(key);
  }
}

/** 资料库筛选在 URL 上的那份值：parseFiltersFromSearch 读出、writeFiltersToSearch 写回。 */
export interface LibraryUrlFilters {
  activeTag: string | null;
  activeAuthor: string | null;
  activeStatus: string | null;
  activeIdentification: string | null;
  activeLetter: string | null;
  sortByField: string;
  sortDir: string;
  keyword: string;
  advanced: AdvancedFilters;
  page: number;
  pageSize: number;
}

export function parseFiltersFromSearch(params: URLSearchParams): LibraryUrlFilters | null {
  // 出现任意一个筛选键，URL 就是完整意图；一个都没有时返回 null，由调用方改读本地存档
  const hasAny = ['tag', 'author', 'status', 'ident', 'letter', 'q', 'sort', 'dir', 'size', 'page', 'read', 'rmin', 'rmax', 'pmin', 'pmax', 'days'].some((k) =>
    params.has(k),
  );
  if (!hasAny) return null;
  const sizeRaw = parseInt(params.get('size') || '', 10);
  const pageRaw = parseInt(params.get('page') || '', 10);
  return {
    activeTag: params.get('tag') || null,
    activeAuthor: params.get('author') || null,
    activeStatus: params.get('status') || null,
    activeIdentification: parseIdentificationParam(params.get('ident')),
    activeLetter: params.get('letter') || null,
    keyword: params.get('q') || '',
    advanced: {
      readState: parseReadStateParam(params.get('read')),
      minRating: parseNumberParam(params.get('rmin')),
      maxRating: parseNumberParam(params.get('rmax')),
      minProgress: parseNumberParam(params.get('pmin')),
      maxProgress: parseNumberParam(params.get('pmax')),
      addedWithinDays: parseNumberParam(params.get('days')),
    },
    sortByField: params.get('sort') || 'name',
    sortDir: VALID_SORT_DIRS.has(params.get('dir') || '') ? (params.get('dir') as string) : 'asc',
    pageSize: Number.isFinite(sizeRaw) && sizeRaw > 0 ? sizeRaw : DEFAULT_PAGE_SIZE,
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1,
  };
}

/** 把筛选写进 base 的一份副本并返回它，base 里与筛选无关的键原样保留。 */
export function writeFiltersToSearch(base: URLSearchParams, filters: LibraryUrlFilters): URLSearchParams {
  const { advanced } = filters;
  const next = new URLSearchParams(base);
  setOrDelete(next, 'tag', filters.activeTag);
  setOrDelete(next, 'author', filters.activeAuthor);
  setOrDelete(next, 'status', filters.activeStatus);
  setOrDelete(next, 'ident', filters.activeIdentification);
  setOrDelete(next, 'letter', filters.activeLetter);
  setOrDelete(next, 'q', filters.keyword.trim());
  setOrDelete(next, 'sort', filters.sortByField === 'name' ? null : filters.sortByField);
  setOrDelete(next, 'dir', VALID_SORT_DIRS.has(filters.sortDir) && filters.sortDir !== 'asc' ? filters.sortDir : null);
  setOrDelete(next, 'size', filters.pageSize === DEFAULT_PAGE_SIZE ? null : String(filters.pageSize));
  setOrDelete(next, 'page', filters.page === 1 ? null : String(filters.page));
  setOrDelete(next, 'read', advanced.readState);
  setOrDelete(next, 'rmin', advanced.minRating !== null ? String(advanced.minRating) : null);
  setOrDelete(next, 'rmax', advanced.maxRating !== null ? String(advanced.maxRating) : null);
  setOrDelete(next, 'pmin', advanced.minProgress !== null ? String(advanced.minProgress) : null);
  setOrDelete(next, 'pmax', advanced.maxProgress !== null ? String(advanced.maxProgress) : null);
  setOrDelete(next, 'days', advanced.addedWithinDays !== null ? String(advanced.addedWithinDays) : null);
  return next;
}

export function parseReadStateParam(v: string | null): string | null {
  return v === 'unread' || v === 'reading' || v === 'completed' ? v : null;
}

export function parseNumberParam(v: string | null): number | null {
  if (v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
