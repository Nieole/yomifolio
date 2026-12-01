import type { RefreshArea } from '../api/generated';
import type { LibraryRefreshScope } from './ApplicationSessionProvider';

/** 列出系列的各处：目录、合集、编排与统计。改了系列的展示数据，本地写入让这几处重取。 */
export const SERIES_LISTING_AREAS: readonly RefreshArea[] = ['catalog', 'collections', 'organize', 'stats'];

/** 列出系列的各处再加阅读清单：系列元数据与阅读进度也显示在阅读清单里。 */
export const SERIES_AND_READING_LIST_AREAS: readonly RefreshArea[] = [...SERIES_LISTING_AREAS, 'reading-lists'];

/** 统计面板订阅的刷新作用域。 */
export const STATS_REFRESH: LibraryRefreshScope = { area: 'stats' };

/** 待审队列（元数据审核与 AI 分组）的读者订阅的刷新作用域。 */
export const REVIEWS_REFRESH: LibraryRefreshScope = { area: 'reviews' };

/** 仪表盘的待审核横幅：待审数既随统计刷新，也随待审队列的变动刷新。 */
export const REVIEW_BANNER_REFRESH: readonly LibraryRefreshScope[] = [STATS_REFRESH, REVIEWS_REFRESH];
