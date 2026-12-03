/**
 * 守刷新命中规则：一次改动命中哪些消费者。命中多了是白取一次，命中少了就是别处的写永远不刷新这里。
 */
import { describe, expect, it, vi } from 'vitest';
import type { LibraryChange, LibraryRefreshScope } from './refreshHits';
import { advanceRefresh, NO_REFRESH, parseRefresh, readRefresh, refreshHits, refreshScopeKey } from './refreshHits';

const SCOPES = {
  catalog: {},
  library1: { libraryId: '1' },
  library2: { libraryId: '2' },
  series5: { seriesId: '5' },
  series6: { seriesId: '6' },
  collections: { area: 'collections' },
  organize: { area: 'organize' },
  stats: { area: 'stats' },
  readingLists: { area: 'reading-lists' },
  reviews: { area: 'reviews' },
} satisfies Record<string, LibraryRefreshScope>;
type ScopeName = keyof typeof SCOPES;
const SCOPE_NAMES = Object.keys(SCOPES) as ScopeName[];

/** 目录类区域：目录之外、reviews 之外的区域，任何目录改动都命中它们。 */
const CATALOG_AREAS: ScopeName[] = ['collections', 'organize', 'stats', 'readingLists'];

const hitScopes = (change: LibraryChange | undefined) => SCOPE_NAMES.filter(name => refreshHits(change, SCOPES[name]));

describe('refreshHits', () => {
  it.each<[string, LibraryChange | undefined, ScopeName[]]>([
    ['a full invalidation', undefined, SCOPE_NAMES],
    ['a catalog change naming no library or series', { areas: ['catalog'] }, ['catalog', 'library1', 'library2', 'series5', 'series6', ...CATALOG_AREAS]],
    ['a change to library 1 (catalog by default)', { libraryId: '1' }, ['catalog', 'library1', ...CATALOG_AREAS]],
    ['a change to series 5', { seriesId: '5', areas: ['catalog'] }, ['catalog', 'series5', ...CATALOG_AREAS]],
    ['a change to series 5 in library 1', { libraryId: '1', seriesId: '5' }, ['catalog', 'library1', 'series5', ...CATALOG_AREAS]],
    ['a catalog change that also moved the reviews', { libraryId: '1', areas: ['catalog', 'reviews'] }, ['catalog', 'library1', ...CATALOG_AREAS, 'reviews']],
    ['a change to collections alone', { areas: ['collections'] }, ['collections']],
    ['a change to stats alone', { areas: ['stats'] }, ['stats']],
    ['a change to the reviews alone', { areas: ['reviews'] }, ['reviews']],
    ['a change to collections and the reviews', { areas: ['collections', 'reviews'] }, ['collections', 'reviews']],
  ])('%s hits exactly the listed scopes', (_change, change, expected) => {
    expect(hitScopes(change)).toEqual(expected);
  });

  it.each<[string, LibraryChange]>([
    ['naming no library or series', {}],
    ['naming a library', { libraryId: '1' }],
    ['naming a series', { seriesId: '5' }],
  ])('a catalog change %s hits the same scopes whether or not it also names the catalog-like areas', (_naming, change) => {
    expect(hitScopes({ ...change, areas: ['catalog', 'collections', 'organize', 'stats', 'reading-lists'] })).toEqual(hitScopes({ ...change, areas: ['catalog'] }));
  });
});

describe('a subscription to several scopes', () => {
  const banner = [SCOPES.stats, SCOPES.reviews];

  it('is hit when any one of its scopes is hit', () => {
    expect(refreshHits({ areas: ['collections'] }, banner)).toBe(false);
    expect(refreshHits({ areas: ['reviews'] }, banner)).toBe(true);
    expect(refreshHits({ libraryId: '1' }, banner)).toBe(true);
  });

  it('moves its watermark once per advance, however many of its scopes the advance hits', () => {
    const changes: LibraryChange[] = [{ areas: ['stats', 'reviews'] }, { areas: ['collections'] }, { libraryId: '1', areas: ['catalog', 'reviews'] }];
    const readings: number[] = [];
    let watermarks = NO_REFRESH;
    for (const change of changes) {
      watermarks = advanceRefresh(watermarks, change);
      readings.push(readRefresh(watermarks, banner));
    }
    // 水位是最近一次命中它的推进的序号：第一次推进命中两个作用域也只走到 1，没命中的第二次不动它。
    expect(readings).toEqual([1, 1, 3]);
  });
});

describe('refreshScopeKey', () => {
  it('keys a subscription by the watermarks it reads, so only scopes reading the same ones compare', () => {
    expect(refreshScopeKey({ seriesId: '5' })).toBe(refreshScopeKey({ seriesId: '5', area: 'catalog' }));
    expect(refreshScopeKey([{ area: 'stats' }, { area: 'reviews' }])).toBe(refreshScopeKey([{ area: 'reviews' }, { area: 'stats' }]));
    expect(refreshScopeKey({ seriesId: '5' })).not.toBe(refreshScopeKey({ seriesId: '6' }));
    expect(refreshScopeKey({ libraryId: '1' })).not.toBe(refreshScopeKey({ libraryId: '1', area: 'stats' }));
  });
});

describe('parseRefresh', () => {
  it.each<[string, string, LibraryChange | undefined | null]>([
    ['a frame of another event is no refresh', 'run_live:{"sequence":1,"prev":0}', null],
    ['a frame naming no scope invalidates everything', 'refresh:{}', undefined],
    ['a frame with a broken payload invalidates everything', 'refresh:{"areas":', undefined],
    ['a frame names its areas, library and series', 'refresh:{"areas":["catalog","reviews"],"library_id":1,"series_id":5}', { areas: ['catalog', 'reviews'], libraryId: '1', seriesId: '5' }],
    ['a frame with an empty area list keeps the catalog default', 'refresh:{"areas":[],"library_id":1}', { libraryId: '1' }],
  ])('%s', (_frame, data, expected) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(parseRefresh(data)).toEqual(expected);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
