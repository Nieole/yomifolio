/**
 * 刷新命中规则：一次藏书改动命中哪些刷新作用域。规则只编码在两组水位键上——改动宣告哪些键、作用域读哪些键，
 * 有交集就是命中；命中判断、会话水位与订阅的比较键都由它们推出。推送帧也在这里解成改动，与本地失效同一条规则。
 */
import type { Refresh, RefreshArea, ServerEventName } from '../api/generated';

/**
 * LibraryChange 是一次藏书改动宣告的范围：改了哪些区域（缺省 catalog），目录改动还可以带上资料库或系列。
 * 目录改动本就命中所有目录类区域，所以区域只对不涉及目录的改动有意义；reviews 不是目录类区域，要另行宣告。
 */
export interface LibraryChange {
  libraryId?: string;
  seriesId?: string;
  areas?: readonly RefreshArea[];
}

/** CATALOG_CHANGED 是目录改动：书、系列及其元数据、标签或阅读状态变了。它命中所有目录类区域，reviews 除外。 */
export const CATALOG_CHANGED: LibraryChange = { areas: ['catalog'] };

/** COLLECTIONS_CHANGED 是只改了合集的改动：合集的增删、改名与成员。 */
export const COLLECTIONS_CHANGED: LibraryChange = { areas: ['collections'] };

/** REVIEWS_CHANGED 是只改了审核队列的改动：条目入队、被裁决或被拒绝，藏书没变。 */
export const REVIEWS_CHANGED: LibraryChange = { areas: ['reviews'] };

/** LibraryRefreshScope 是一个消费者关心的刷新作用域：区域（缺省 catalog），catalog 区域还可以收窄到资料库或系列。 */
export interface LibraryRefreshScope {
  libraryId?: string;
  seriesId?: string;
  area?: RefreshArea;
}

/** LibraryRefreshScopes 是一个或几个作用域；声明几个时，任一个命中就算命中。 */
export type LibraryRefreshScopes = LibraryRefreshScope | readonly LibraryRefreshScope[];

// 全量失效宣告它；每个作用域都读它。
const EVERYTHING = '*';
// 任何目录改动都宣告它；不收窄的目录作用域和所有目录类区域都读它。
const ANY_CATALOG = 'catalog:any';
// 不带资料库与系列的目录改动宣告它，即整个目录都可能变了；所有目录作用域都读它。
const WHOLE_CATALOG = 'catalog:whole';

/** announcedKeys 是一次改动宣告的水位键；不带改动即全量失效。 */
function announcedKeys(change: LibraryChange | undefined): string[] {
  if (!change) return [EVERYTHING];
  const keys: string[] = [];
  for (const area of change.areas ?? ['catalog']) {
    if (area !== 'catalog') {
      keys.push(`area:${area}`);
      continue;
    }
    keys.push(ANY_CATALOG);
    if (change.libraryId) keys.push(`library:${change.libraryId}`);
    if (change.seriesId) keys.push(`series:${change.seriesId}`);
    if (!change.libraryId && !change.seriesId) keys.push(WHOLE_CATALOG);
  }
  return keys;
}

function scopeList(scopes: LibraryRefreshScopes): readonly LibraryRefreshScope[] {
  return Array.isArray(scopes) ? scopes : [scopes as LibraryRefreshScope];
}

/** watermarkKeys 是这些作用域读的水位键。 */
function watermarkKeys(scopes: LibraryRefreshScopes): Set<string> {
  const keys = new Set([EVERYTHING]);
  for (const scope of scopeList(scopes)) {
    const area = scope.area ?? 'catalog';
    if (area !== 'catalog') {
      keys.add(`area:${area}`);
      // 任何目录改动都命中所有目录类区域，reviews 除外。
      if (area !== 'reviews') keys.add(ANY_CATALOG);
      continue;
    }
    keys.add(WHOLE_CATALOG);
    if (scope.libraryId) keys.add(`library:${scope.libraryId}`);
    if (scope.seriesId) keys.add(`series:${scope.seriesId}`);
    if (!scope.libraryId && !scope.seriesId) keys.add(ANY_CATALOG);
  }
  return keys;
}

/**
 * refreshScopeKey 是这些作用域读的那组水位键。键相同的两次声明读的是同一个水位，前后两个值可以比较；
 * 键不同时水位换成了另一组键上的序号，数字变了也不是刷新。
 */
export function refreshScopeKey(scopes: LibraryRefreshScopes): string {
  return [...watermarkKeys(scopes)].sort().join('\n');
}

/** RefreshWatermarks 是会话的刷新水位：推进了几次，以及每个水位键最近一次被哪次推进宣告。 */
export interface RefreshWatermarks {
  readonly advances: number;
  readonly keys: Readonly<Record<string, number>>;
}

/** NO_REFRESH 是还没推进过的水位，每个作用域读到 0。 */
export const NO_REFRESH: RefreshWatermarks = { advances: 0, keys: {} };

/** advanceRefresh 用一次改动推进水位；不带改动即全量失效。 */
export function advanceRefresh(watermarks: RefreshWatermarks, change: LibraryChange | undefined): RefreshWatermarks {
  const advance = watermarks.advances + 1;
  const keys = { ...watermarks.keys };
  for (const key of announcedKeys(change)) keys[key] = advance;
  return { advances: advance, keys };
}

/**
 * readRefresh 是这些作用域的水位：最近一次命中它们的推进的序号，没被命中过为 0。一次推进无论命中其中几个，
 * 水位都只走到这一次推进；没命中的推进不动它。
 */
export function readRefresh(watermarks: RefreshWatermarks, scopes: LibraryRefreshScopes): number {
  let latest = 0;
  for (const key of watermarkKeys(scopes)) latest = Math.max(latest, watermarks.keys[key] ?? 0);
  return latest;
}

/** refreshHits 回答这次改动是否命中这些作用域，即推进一次后它们的水位会不会动。 */
export function refreshHits(change: LibraryChange | undefined, scopes: LibraryRefreshScopes): boolean {
  return readRefresh(advanceRefresh(NO_REFRESH, change), scopes) > 0;
}

const REFRESH_EVENT: ServerEventName = 'refresh';
const REFRESH_PREFIX = `${REFRESH_EVENT}:`;

/**
 * parseRefresh 把一帧 `refresh:{json}` 解成它宣告的藏书改动。不是刷新帧时为 null；
 * 不带任何作用域时为 undefined，即全量失效。载荷坏掉也按全量失效：多取一次好过漏掉改动。
 */
export function parseRefresh(data: string): LibraryChange | undefined | null {
  if (!data.startsWith(REFRESH_PREFIX)) return null;
  let scope: Refresh;
  try {
    scope = JSON.parse(data.slice(REFRESH_PREFIX.length)) as Refresh;
  } catch (error) {
    console.warn('Failed to parse a refresh frame:', error);
    return undefined;
  }
  const change: LibraryChange = {};
  if (scope?.areas?.length) change.areas = scope.areas;
  if (scope?.library_id) change.libraryId = String(scope.library_id);
  if (scope?.series_id) change.seriesId = String(scope.series_id);
  return Object.keys(change).length > 0 ? change : undefined;
}
