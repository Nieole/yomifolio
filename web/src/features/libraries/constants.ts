import type { LibraryChange } from '../../session/refreshHits';

export const DEFAULT_SCAN_INTERVAL = 60;
export const DEFAULT_SCAN_FORMATS = 'zip,cbz,rar,cbr';

/**
 * LIBRARIES_CHANGED 是资料库增删改宣告的改动：资料库的集合、名字与设置变了，目录类作用域都要重取；审核条目
 * 带着资料库名，删掉资料库也带走它的审核，所以一并宣告 reviews。按刷新命中规则，它命中每一个刷新作用域。
 */
export const LIBRARIES_CHANGED: LibraryChange = { areas: ['catalog', 'reviews'] };
