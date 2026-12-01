import type { RefreshArea } from '../api/generated';
import type { LibraryRefreshScope } from './ApplicationSessionProvider';

/** 列出系列的各处：目录、合集、编排与统计。改了系列的展示数据，本地写入让这几处重取。 */
export const SERIES_LISTING_AREAS: readonly RefreshArea[] = ['catalog', 'collections', 'organize', 'stats'];

/** 列出系列的各处再加阅读清单：系列元数据与阅读进度也显示在阅读清单里。 */
export const SERIES_AND_READING_LIST_AREAS: readonly RefreshArea[] = [...SERIES_LISTING_AREAS, 'reading-lists'];

/** 统计面板订阅的刷新作用域。 */
export const STATS_REFRESH: LibraryRefreshScope = { area: 'stats' };
