import type { LibraryRefreshScope } from './refreshHits';

/** 统计面板订阅的刷新作用域。 */
export const STATS_REFRESH: LibraryRefreshScope = { area: 'stats' };

/** 待审队列（元数据审核与 AI 分组）的读者订阅的刷新作用域。 */
export const REVIEWS_REFRESH: LibraryRefreshScope = { area: 'reviews' };

/** 仪表盘的待审核横幅：待审数既随统计刷新，也随待审队列的变动刷新。 */
export const REVIEW_BANNER_REFRESH: readonly LibraryRefreshScope[] = [STATS_REFRESH, REVIEWS_REFRESH];
