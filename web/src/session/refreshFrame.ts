import type { Refresh, ServerEventName } from '../api/generated';
import type { LibraryChange } from './ApplicationSessionProvider';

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
