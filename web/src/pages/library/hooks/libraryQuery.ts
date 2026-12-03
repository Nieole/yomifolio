/**
 * 资料库浏览查询的值与规则，React 一侧是 useLibraryBrowseQuery：查询值的形状与默认值，「改了查询就回第 1 页」
 * 与「视图条件不含识别状态和关键词」两条规则，以及查询在 URL 与本地存档里的读写。URL 的解析与写回成对，
 * 键名与「等于默认值不写」的规则两边须同改，否则分享出去的链接读不回原样。智能视图与智能书架复用这里的视图条件。
 */

import { DEFAULT_PAGE_SIZE, type PaginationMode } from '../types';

// AdvancedFilters 对齐智能书架的筛选维度：阅读状态 / 评分区间 / 进度区间 / 加入天数。
// null 表示该维度不筛选。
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

/**
 * LibraryView 是一个视图的条件：保存视图存的、套用视图换上的就是这几项，智能书架的条件也是这个形状。
 * 识别状态、关键词、页码与分页模式不是视图条件。
 */
export interface LibraryView {
  activeTag: string | null;
  activeAuthor: string | null;
  activeStatus: string | null;
  activeLetter: string | null;
  advanced: AdvancedFilters;
  sortByField: string;
  sortDir: string;
  pageSize: number;
}

/** LibraryQuery 是资料库页的整个查询：视图条件，加上识别状态、关键词、页码与分页模式。 */
export interface LibraryQuery extends LibraryView {
  /** 识别状态；只有管理员按它筛选，别的账号即便 URL 里带着也不发给服务端。 */
  activeIdentification: string | null;
  /** 输入框里的原文；请求带的是防抖之后去掉首尾空白的那一份。 */
  keyword: string;
  page: number;
  /** infinite 时翻页把下一页接在已有列表后面，paged 时整页替换。 */
  paginationMode: PaginationMode;
}

/** PersistedQuery 是按资料库落地的那部分查询：URL 与本地存档存的都是它。分页模式是设备偏好，另存一处。 */
export type PersistedQuery = Omit<LibraryQuery, 'paginationMode'>;

export const DEFAULT_VIEW: LibraryView = {
  activeTag: null,
  activeAuthor: null,
  activeStatus: null,
  activeLetter: null,
  advanced: EMPTY_ADVANCED_FILTERS,
  sortByField: 'name',
  sortDir: 'asc',
  pageSize: DEFAULT_PAGE_SIZE,
};

export const DEFAULT_PERSISTED_QUERY: PersistedQuery = { ...DEFAULT_VIEW, activeIdentification: null, keyword: '', page: 1 };

/** QueryPatch 是对查询的一次修改。页码不在其中，翻页另有入口；advanced 按维度合并。 */
export type QueryPatch = Partial<Omit<LibraryQuery, 'page' | 'advanced'>> & { advanced?: Partial<AdvancedFilters> };

/** patchQuery 落实「改了查询就回第 1 页」：任何修改都把页码放回 1，切换分页模式也是修改。 */
export function patchQuery(query: LibraryQuery, patch: QueryPatch): LibraryQuery {
  const { advanced, ...rest } = patch;
  return { ...query, ...rest, advanced: advanced ? { ...query.advanced, ...advanced } : query.advanced, page: 1 };
}

/** viewOf 取出查询里的视图条件，保存视图存的就是它；识别状态与关键词不在其中。 */
export function viewOf(query: LibraryQuery): LibraryView {
  const { activeTag, activeAuthor, activeStatus, activeLetter, advanced, sortByField, sortDir, pageSize } = query;
  return { activeTag, activeAuthor, activeStatus, activeLetter, advanced, sortByField, sortDir, pageSize };
}

/**
 * withView 套用视图：视图条件整体换上，识别状态与关键词清空，回到第 1 页，分页模式不动。
 * 不清的话「视图条件 + 临时搜索词」叠在一起，用户会以为视图失效了。
 */
export function withView(query: LibraryQuery, view: LibraryView): LibraryQuery {
  return { ...query, ...view, activeIdentification: null, keyword: '', page: 1 };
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

export function parseFiltersFromSearch(params: URLSearchParams): PersistedQuery | null {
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

/** 把查询写进 base 的一份副本并返回它，base 里与查询无关的键原样保留。 */
export function writeFiltersToSearch(base: URLSearchParams, filters: PersistedQuery): URLSearchParams {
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

// 本地存档的形状。键名是已经落在用户浏览器里的数据，改名就读不回旧存档。
interface StoredLibrarySettings {
  activeTag?: string | null;
  activeAuthor?: string | null;
  activeStatus?: string | null;
  activeIdentification?: string | null;
  activeLetter?: string | null;
  sortByField?: string;
  sortDir?: string;
  keyword?: string;
  pageSize?: number;
  page?: number;
  advanced?: Partial<AdvancedFilters>;
}

const settingsStorageKey = (libId: string) => `library:${libId}:settings`;

/** readStoredQuery 读出这个资料库的本地存档，缺的项按默认补齐；没有存档或读不出来时为 null。 */
export function readStoredQuery(libId: string): PersistedQuery | null {
  let stored: StoredLibrarySettings;
  try {
    const raw = window.localStorage.getItem(settingsStorageKey(libId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    stored = parsed as StoredLibrarySettings;
  } catch {
    return null;
  }
  return {
    activeTag: stored.activeTag ?? null,
    activeAuthor: stored.activeAuthor ?? null,
    activeStatus: stored.activeStatus ?? null,
    activeIdentification: parseIdentificationParam(stored.activeIdentification ?? null),
    activeLetter: stored.activeLetter ?? null,
    sortByField: stored.sortByField || 'name',
    sortDir: stored.sortDir || 'asc',
    keyword: stored.keyword || '',
    advanced: { ...EMPTY_ADVANCED_FILTERS, ...(stored.advanced ?? {}) },
    page: stored.page || 1,
    pageSize: stored.pageSize || DEFAULT_PAGE_SIZE,
  };
}

/** writeStoredQuery 把查询存进这个资料库的本地存档，关键词去掉首尾空白；存不进去（配额、隐私模式）时什么都不做。 */
export function writeStoredQuery(libId: string, query: PersistedQuery): void {
  const stored: StoredLibrarySettings = {
    activeTag: query.activeTag,
    activeAuthor: query.activeAuthor,
    activeStatus: query.activeStatus,
    activeIdentification: query.activeIdentification,
    activeLetter: query.activeLetter,
    sortByField: query.sortByField,
    sortDir: query.sortDir,
    keyword: query.keyword.trim(),
    pageSize: query.pageSize,
    page: query.page,
    advanced: query.advanced,
  };
  try {
    window.localStorage.setItem(settingsStorageKey(libId), JSON.stringify(stored));
  } catch {
    // 存不进去不影响浏览
  }
}
