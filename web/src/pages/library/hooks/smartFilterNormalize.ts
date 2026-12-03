/**
 * 智能视图记录的形状转换：归一化后端与本地缓存读来的行、拼写回后端的请求体、与资料库的视图条件（LibraryView）互转。
 * 每处都要覆盖记录的全部维度——漏掉一维就等于视图被静默改成了另一个视图，所以它们收在同一个文件里。
 */

import type { SmartFilter } from '../../../api/generated';
import { DEFAULT_PAGE_SIZE, type SavedSmartFilter } from '../types';
import type { AdvancedFilters, LibraryView } from './libraryQuery';

/** normalizeRemoteSmartFilter 把服务端存下的视图转成本页的记录：id 记成字符串，与本地旧视图同形。 */
export function normalizeRemoteSmartFilter(item: SmartFilter): SavedSmartFilter {
  return {
    id: String(item.id),
    name: item.name,
    activeTag: item.activeTag ?? null,
    activeAuthor: item.activeAuthor ?? null,
    activeStatus: item.activeStatus ?? null,
    activeLetter: item.activeLetter ?? null,
    readState: item.readState ?? null,
    minRating: item.minRating ?? null,
    maxRating: item.maxRating ?? null,
    minProgress: item.minProgress ?? null,
    maxProgress: item.maxProgress ?? null,
    addedWithinDays: item.addedWithinDays ?? null,
    sortByField: item.sortByField || 'name',
    sortDir: item.sortDir || 'asc',
    pageSize: item.pageSize || DEFAULT_PAGE_SIZE,
    createdAt: item.createdAt || new Date().toISOString(),
  };
}

/** 写回后端 UpsertSmartFilterRequest 的请求体：除 id 与 createdAt 外的全部维度。 */
export function smartFilterRequestBody(filter: SavedSmartFilter) {
  return { name: filter.name, ...smartFilterConditions(smartFilterView(filter)) };
}

/** 把视图平铺的六个高级筛选维度收回 AdvancedFilters 形状；缺省一律当作「该维度不筛选」。 */
export function advancedFromSmartFilter(filter: Pick<SavedSmartFilter, keyof AdvancedFilters>): AdvancedFilters {
  return {
    readState: filter.readState ?? null,
    minRating: filter.minRating ?? null,
    maxRating: filter.maxRating ?? null,
    minProgress: filter.minProgress ?? null,
    maxProgress: filter.maxProgress ?? null,
    addedWithinDays: filter.addedWithinDays ?? null,
  };
}

/** SmartFilterRow 是一条视图记录里的条件列：服务端的行（SmartFilter）与本页的记录（SavedSmartFilter）都是这个形状。 */
export type SmartFilterRow = Pick<
  SavedSmartFilter,
  'activeTag' | 'activeAuthor' | 'activeStatus' | 'activeLetter' | keyof AdvancedFilters | 'sortByField' | 'sortDir' | 'pageSize'
>;

/**
 * smartFilterView 把一条视图记录的条件收成资料库的视图条件：缺的维度一律当作「不筛选」，排序与每页数缺省回默认。
 * 套用视图换上的就是它。
 */
export function smartFilterView(filter: SmartFilterRow): LibraryView {
  return {
    activeTag: filter.activeTag ?? null,
    activeAuthor: filter.activeAuthor ?? null,
    activeStatus: filter.activeStatus ?? null,
    activeLetter: filter.activeLetter ?? null,
    advanced: advancedFromSmartFilter(filter),
    sortByField: filter.sortByField || 'name',
    sortDir: filter.sortDir || 'asc',
    pageSize: filter.pageSize || DEFAULT_PAGE_SIZE,
  };
}

/** smartFilterConditions 把视图条件平铺回记录的条件列，未设的维度发成 null；新建或改写视图的请求体由它加上 name。 */
export function smartFilterConditions(view: LibraryView): SmartFilterRow {
  return {
    activeTag: view.activeTag,
    activeAuthor: view.activeAuthor,
    activeStatus: view.activeStatus,
    activeLetter: view.activeLetter,
    ...view.advanced,
    sortByField: view.sortByField,
    sortDir: view.sortDir,
    pageSize: view.pageSize,
  };
}
