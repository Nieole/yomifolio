import { describe, expect, it } from 'vitest';
import {
  EMPTY_ADVANCED_FILTERS,
  hasAdvancedFilters,
  parseFiltersFromSearch,
  parseNumberParam,
  parseReadStateParam,
  supportsCursorPagination,
  writeFiltersToSearch,
  type AdvancedFilters,
  type LibraryUrlFilters,
} from './libraryFilterParams';
import { DEFAULT_PAGE_SIZE } from '../types';

// 资料库首访时的筛选：每个维度都是默认值。
const DEFAULTS: LibraryUrlFilters = {
  activeTag: null,
  activeAuthor: null,
  activeStatus: null,
  activeIdentification: null,
  activeLetter: null,
  sortByField: 'name',
  sortDir: 'asc',
  keyword: '',
  advanced: EMPTY_ADVANCED_FILTERS,
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
};

// 每个维度都取非默认值的一份筛选，往返时任何一个键丢了都会露出来。
const EVERY_KEY_SET: LibraryUrlFilters = {
  activeTag: 'action',
  activeAuthor: '尾田',
  activeStatus: 'ongoing',
  activeIdentification: 'not_found',
  activeLetter: 'A',
  sortByField: 'updated',
  sortDir: 'desc',
  keyword: 'one piece',
  advanced: {
    readState: 'reading',
    minRating: 8,
    maxRating: 9.5,
    minProgress: 0, // zero must survive the URL round-trip
    maxProgress: 100,
    addedWithinDays: 30,
  },
  page: 3,
  pageSize: 50,
};

describe('parseNumberParam', () => {
  it('treats null / empty / whitespace as "no filter"', () => {
    expect(parseNumberParam(null)).toBeNull();
    expect(parseNumberParam('')).toBeNull();
    expect(parseNumberParam('   ')).toBeNull();
  });

  it('preserves zero as a real value (not null)', () => {
    // 边界：0 是合法评分/进度下界，必须与「未设置」区分。
    expect(parseNumberParam('0')).toBe(0);
  });

  it('parses integers, decimals and negatives', () => {
    expect(parseNumberParam('8')).toBe(8);
    expect(parseNumberParam('5.5')).toBe(5.5);
    expect(parseNumberParam('-3')).toBe(-3);
    expect(parseNumberParam('1e2')).toBe(100);
  });

  it('rejects non-finite / non-numeric input', () => {
    expect(parseNumberParam('abc')).toBeNull();
    expect(parseNumberParam('Infinity')).toBeNull();
    expect(parseNumberParam('NaN')).toBeNull();
  });
});

describe('parseReadStateParam', () => {
  it('accepts only the three known reading states', () => {
    expect(parseReadStateParam('unread')).toBe('unread');
    expect(parseReadStateParam('reading')).toBe('reading');
    expect(parseReadStateParam('completed')).toBe('completed');
  });

  it('rejects anything else', () => {
    expect(parseReadStateParam('done')).toBeNull();
    expect(parseReadStateParam('')).toBeNull();
    expect(parseReadStateParam(null)).toBeNull();
    expect(parseReadStateParam('UNREAD')).toBeNull();
  });
});

describe('supportsCursorPagination', () => {
  it('is true for cursor-capable sort fields (must match backend supportsCursor)', () => {
    expect(supportsCursorPagination('name')).toBe(true);
    expect(supportsCursorPagination('updated')).toBe(true);
    expect(supportsCursorPagination('created')).toBe(true);
    expect(supportsCursorPagination('favorite')).toBe(true);
    expect(supportsCursorPagination('books')).toBe(true);
    expect(supportsCursorPagination('volumes')).toBe(true);
    expect(supportsCursorPagination('pages')).toBe(true);
  });

  it('is false for offset-only sort fields (rating nullable, read per-user derived)', () => {
    expect(supportsCursorPagination('rating')).toBe(false);
    expect(supportsCursorPagination('read')).toBe(false);
    expect(supportsCursorPagination('')).toBe(false);
  });
});

describe('EMPTY_ADVANCED_FILTERS / hasAdvancedFilters', () => {
  it('EMPTY_ADVANCED_FILTERS has every dimension unset', () => {
    expect(EMPTY_ADVANCED_FILTERS).toEqual({
      readState: null,
      minRating: null,
      maxRating: null,
      minProgress: null,
      maxProgress: null,
      addedWithinDays: null,
    });
    expect(hasAdvancedFilters(EMPTY_ADVANCED_FILTERS)).toBe(false);
  });

  it('reports active when any single dimension is set', () => {
    expect(hasAdvancedFilters({ ...EMPTY_ADVANCED_FILTERS, readState: 'reading' })).toBe(true);
    expect(hasAdvancedFilters({ ...EMPTY_ADVANCED_FILTERS, maxRating: 9 })).toBe(true);
    expect(hasAdvancedFilters({ ...EMPTY_ADVANCED_FILTERS, addedWithinDays: 7 })).toBe(true);
  });

  it('treats a zero bound as an active filter (0 !== null)', () => {
    // 回归：minRating=0 / minProgress=0 是真实筛选，不能被当成「无筛选」。
    expect(hasAdvancedFilters({ ...EMPTY_ADVANCED_FILTERS, minRating: 0 })).toBe(true);
    expect(hasAdvancedFilters({ ...EMPTY_ADVANCED_FILTERS, minProgress: 0 })).toBe(true);
  });
});

describe('parseFiltersFromSearch', () => {
  it('returns null when no recognised query keys are present', () => {
    expect(parseFiltersFromSearch(new URLSearchParams(''))).toBeNull();
    expect(parseFiltersFromSearch(new URLSearchParams('foo=bar&baz=1'))).toBeNull();
  });

  // 任何一个筛选键出现，哪怕值是空的，URL 就整体为准：其余维度一律取默认，不与本地存档拼合。
  it.each(['tag', 'author', 'status', 'ident', 'letter', 'q', 'sort', 'dir', 'size', 'page', 'read', 'rmin', 'rmax', 'pmin', 'pmax', 'days'])(
    'treats a lone %s key as the whole filter, every other dimension at its default',
    (key) => {
      expect(parseFiltersFromSearch(new URLSearchParams(`${key}=&from=search`))).toEqual(DEFAULTS);
    },
  );

  it('fills the dimensions the URL leaves out with their defaults', () => {
    expect(parseFiltersFromSearch(new URLSearchParams('tag=action'))).toEqual({ ...DEFAULTS, activeTag: 'action' });
  });

  it('maps simple string filters', () => {
    const r = parseFiltersFromSearch(new URLSearchParams('tag=t&author=a&status=ongoing&letter=A&q=hello'));
    expect(r?.activeTag).toBe('t');
    expect(r?.activeAuthor).toBe('a');
    expect(r?.activeStatus).toBe('ongoing');
    expect(r?.activeLetter).toBe('A');
    expect(r?.keyword).toBe('hello');
  });

  it('only accepts asc/desc for dir, else falls back to asc', () => {
    expect(parseFiltersFromSearch(new URLSearchParams('dir=desc'))?.sortDir).toBe('desc');
    expect(parseFiltersFromSearch(new URLSearchParams('dir=asc'))?.sortDir).toBe('asc');
    expect(parseFiltersFromSearch(new URLSearchParams('dir=sideways'))?.sortDir).toBe('asc');
    expect(parseFiltersFromSearch(new URLSearchParams('dir=DESC'))?.sortDir).toBe('asc');
  });

  it('clamps pageSize: non-positive / non-numeric fall back to the default', () => {
    expect(parseFiltersFromSearch(new URLSearchParams('size=50'))?.pageSize).toBe(50);
    expect(parseFiltersFromSearch(new URLSearchParams('size=0'))?.pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(parseFiltersFromSearch(new URLSearchParams('size=-5'))?.pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(parseFiltersFromSearch(new URLSearchParams('size=abc'))?.pageSize).toBe(DEFAULT_PAGE_SIZE);
    // parseInt tolerates a trailing suffix.
    expect(parseFiltersFromSearch(new URLSearchParams('size=50abc'))?.pageSize).toBe(50);
  });

  it('clamps page: non-positive / non-numeric fall back to 1', () => {
    expect(parseFiltersFromSearch(new URLSearchParams('page=4'))?.page).toBe(4);
    expect(parseFiltersFromSearch(new URLSearchParams('page=0'))?.page).toBe(1);
    expect(parseFiltersFromSearch(new URLSearchParams('page=-2'))?.page).toBe(1);
    expect(parseFiltersFromSearch(new URLSearchParams('page=xyz'))?.page).toBe(1);
  });

  it('parses advanced numeric filters, keeping zero and dropping invalids', () => {
    const r = parseFiltersFromSearch(new URLSearchParams('rmin=0&rmax=10&pmin=25&pmax=&days=abc&read=reading'));
    expect(r?.advanced).toEqual({
      readState: 'reading',
      minRating: 0, // zero preserved
      maxRating: 10,
      minProgress: 25,
      maxProgress: null, // empty -> null
      addedWithinDays: null, // non-numeric -> null
    });
  });

  it('ignores an unknown read state while still returning an object (key presence triggers parse)', () => {
    const r = parseFiltersFromSearch(new URLSearchParams('read=bogus'));
    expect(r).not.toBeNull();
    expect(r?.advanced.readState).toBeNull();
  });
});

describe('writeFiltersToSearch', () => {
  it('leaves every key that equals its default out of the URL, keeping unrelated keys', () => {
    const base = new URLSearchParams(
      'from=search&tag=a&author=b&status=c&ident=not_found&letter=A&q=x&sort=updated&dir=desc&size=50&page=3' +
        '&read=reading&rmin=1&rmax=2&pmin=3&pmax=4&days=5',
    );

    const written = writeFiltersToSearch(base, DEFAULTS);

    expect(written.toString()).toBe('from=search');
    // 没有任何筛选键的 URL 不算带着筛选意图，水合回落到本地存档。
    expect(parseFiltersFromSearch(written)).toBeNull();
  });

  it('does not write a keyword that is only whitespace', () => {
    expect(writeFiltersToSearch(new URLSearchParams(), { ...DEFAULTS, keyword: '   ' }).has('q')).toBe(false);
  });

  it('trims the keyword it writes', () => {
    expect(writeFiltersToSearch(new URLSearchParams(), { ...DEFAULTS, keyword: '  one piece ' }).get('q')).toBe('one piece');
  });

  it('does not write a sort direction it would not read back', () => {
    expect(writeFiltersToSearch(new URLSearchParams(), { ...DEFAULTS, sortDir: 'sideways' }).has('dir')).toBe(false);
  });

  it('does not touch the base params', () => {
    const base = new URLSearchParams('tag=a');
    writeFiltersToSearch(base, DEFAULTS);
    expect(base.toString()).toBe('tag=a');
  });
});

describe('writeFiltersToSearch -> parseFiltersFromSearch', () => {
  it('round-trips every filter dimension', () => {
    expect(parseFiltersFromSearch(writeFiltersToSearch(new URLSearchParams(), EVERY_KEY_SET))).toEqual(EVERY_KEY_SET);
  });

  it('round-trips advanced filters without losing zero or null bounds', () => {
    const advanced: AdvancedFilters = { ...EVERY_KEY_SET.advanced, maxRating: null };
    const params = writeFiltersToSearch(new URLSearchParams(), { ...EVERY_KEY_SET, advanced });
    // null bound is absent from the URL entirely; zero bound is written
    expect(params.has('rmax')).toBe(false);
    expect(params.get('pmin')).toBe('0');

    expect(parseFiltersFromSearch(params)?.advanced).toEqual(advanced);
  });
});

describe('identification status in the URL', () => {
  it('reads a known identification status and counts it as filter intent', () => {
    expect(parseFiltersFromSearch(new URLSearchParams('ident=not_found'))?.activeIdentification).toBe('not_found');
    expect(parseFiltersFromSearch(new URLSearchParams('ident=owner_reviewed&q=x'))?.activeIdentification).toBe('owner_reviewed');
  });

  it('drops an unknown status instead of sending it to the server', () => {
    expect(parseFiltersFromSearch(new URLSearchParams('ident=matched'))?.activeIdentification).toBeNull();
    expect(parseFiltersFromSearch(new URLSearchParams('q=x'))?.activeIdentification).toBeNull();
  });
});
