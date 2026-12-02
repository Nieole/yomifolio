export interface AIRecommendation {
  series_id: number;
  reason: string;
  title: string;
  cover_path: string;
}

export interface NamedOption {
  name: string;
}

/**
 * 一条保存下来的智能视图，与后端 smart_filters 表逐列对应（后端 snake_case，此处 camelCase）。
 * readState/minRating/maxRating/minProgress/maxProgress/addedWithinDays 就是 AdvancedFilters 的六个维度，
 * 平铺在这里而非嵌一层，是为了与后端 JSON 形状一一对齐；null 表示该维度不筛选。
 * 视图的成员由这些条件推导而来，少存一维就是换了一个视图，故新增筛选维度时必须同时补进这里。
 */
export interface SavedSmartFilter {
  id: string;
  name: string;
  activeTag: string | null;
  activeAuthor: string | null;
  activeStatus: string | null;
  activeLetter: string | null;
  readState: string | null;
  minRating: number | null;
  maxRating: number | null;
  minProgress: number | null;
  maxProgress: number | null;
  addedWithinDays: number | null;
  sortByField: string;
  sortDir: string;
  pageSize: number;
  createdAt: string;
}

export type { ExternalSession, ExternalSeriesStatus, ExternalSessionCreateResponse } from '../../features/external-library/types';

export const DEFAULT_PAGE_SIZE = 30;
export const PAGINATION_MODE_KEY_PREFIX = 'lib_pagination_mode_';
export type PaginationMode = 'paged' | 'infinite';

// 资料库网格的视图密度：大图（舒适）/ 紧凑（更多列、隐藏简介）/ 列表（横向信息行）。
// 纯前端展示偏好，不影响后端数据契约。
export type ViewMode = 'grid' | 'compact' | 'list';
