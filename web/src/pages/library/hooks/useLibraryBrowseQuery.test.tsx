/**
 * @vitest-environment jsdom
 *
 * 守资料库浏览查询：从 URL 恢复查询、本地只记显示偏好，改了查询就回第 1 页，套用视图不带识别状态与关键词，
 * 刷新覆盖屏幕上已有的范围。破了的话，分享出去的链接混进打开者本地的旧筛选，改排序后带着旧排序的游标翻页，
 * 或者批量操作之后前几屏停在旧数据上。
 */

import type { ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApplicationSessionProvider, useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import { fetchStub, hang, type FetchStub } from '../../../test/fetchStub';
import { seriesListItem, seriesPage } from '../../../test/fixtures';
import type { SeriesListItem } from '../../../api/generated';
import { DEFAULT_VIEW, EMPTY_ADVANCED_FILTERS, viewOf } from './libraryQuery';
import { useLibraryBrowseQuery } from './useLibraryBrowseQuery';

const LIB = '7';
const SEARCH = '/api/series/search';

let stub: FetchStub;
const searches = () => stub.requests('GET', SEARCH).map((req) => req.query);
const lastSearch = () => searches().at(-1)!;

function storeSettings(settings: object) {
  window.localStorage.setItem(`library:${LIB}:settings`, JSON.stringify(settings));
}

function renderBrowse(entry: string, { canFilterIdentification = true } = {}) {
  return renderHook(
    () => ({ browse: useLibraryBrowseQuery({ libId: LIB, canFilterIdentification }), search: useLocation().search }),
    { wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter> },
  );
}

class QuietEventSource {
  static CLOSED = 2;
  readyState = 0;
  close() {}
}

// renderBrowseInSession 在应用会话里渲染，连同会话的失效入口：扫描这类共享刷新经它推进水位。
function renderBrowseInSession(entry: string) {
  vi.stubGlobal('EventSource', QuietEventSource);
  return renderHook(
    () => ({ browse: useLibraryBrowseQuery({ libId: LIB, canFilterIdentification: true }), invalidate: useLibraryInvalidation() }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[entry]}>
          <ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider>
        </MemoryRouter>
      ),
    },
  );
}

// 推进到关键词防抖（300ms）到点，请求与响应体也都读完。
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
}

// vitest 没开 globals，testing-library 的自动清理不会生效。
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  stub = fetchStub().on('GET', SEARCH, seriesPage([seriesListItem(1)]));
});

describe('查询从哪里恢复', () => {
  it('URL 带一个筛选键时整体以 URL 为准，不拼本地存档', async () => {
    storeSettings({ activeTag: 'stored', sortByField: 'updated', page: 4 });

    const { result } = renderBrowse('/library/7?author=url');
    await settle();

    expect(result.current.browse.query).toMatchObject({ activeAuthor: 'url', activeTag: null, sortByField: 'name', page: 1 });
    expect(searches()).toHaveLength(1);
    expect(lastSearch().get('authors')).toBe('url');
    expect(lastSearch().get('tags')).toBeNull();
    expect(lastSearch().get('sortBy')).toBe('name_asc');
  });

  it('URL 没有筛选键时读本地存档，只恢复排序和每页数量', async () => {
    storeSettings({ activeTag: 'stored', keyword: 'piece', page: 4, activeIdentification: 'not_found', sortByField: 'updated', sortDir: 'desc', pageSize: 50 });

    const { result } = renderBrowse('/library/7?from=search');
    await settle();

    expect(result.current.search).toBe('?from=search&sort=updated&dir=desc&size=50');
    expect(searches()).toHaveLength(1);
    expect(Object.fromEntries(lastSearch())).toEqual({ libraryId: LIB, sortBy: 'updated_desc', limit: '50', page: '1' });
  });
});

const storedSettings = () => JSON.parse(window.localStorage.getItem(`library:${LIB}:settings`) ?? 'null');

describe('改了查询就回第 1 页', () => {
  it('深链停在原页；改了筛选回到第 1 页，URL 与本地存档跟着写', async () => {
    const { result } = renderBrowse('/library/7?status=ongoing&page=3');
    await settle();
    expect(searches().map((query) => query.get('page'))).toEqual(['3']);

    act(() => result.current.browse.update({ activeStatus: 'completed' }));
    await settle();

    expect(result.current.browse.query.page).toBe(1);
    expect(Object.fromEntries(lastSearch())).toMatchObject({ status: 'completed', page: '1' });
    expect(result.current.search).toBe('?status=completed');
    expect(storedSettings()).toEqual({ sortByField: 'name', sortDir: 'asc', pageSize: 30 });
  });

  it('改排序之后的整条请求序列里都没有旧排序的游标', async () => {
    // 复刻后端的游标链：next_cursor 由本次请求的排序与页码推出，真实游标载荷里同样带着排序。
    stub.on('GET', SEARCH, (req) => {
      const page = Number(req.query.get('page'));
      return seriesPage([], { total: 100, page, next_cursor: `${req.query.get('sortBy')}.cur-${page + 1}`, has_more: true });
    });
    const { result } = renderBrowse('/library/7');
    await settle();
    act(() => result.current.browse.goToPage(2));
    await settle();
    act(() => result.current.browse.goToPage(3));
    await settle();
    expect(lastSearch().get('cursor')).toBe('name_asc.cur-3');
    const before = searches().length;

    act(() => result.current.browse.update({ sortByField: 'updated' }));
    await settle();

    const after = searches().slice(before);
    expect(after.map((query) => [query.get('sortBy'), query.get('page'), query.get('cursor')])).toEqual([['updated_asc', '1', null]]);
  });

  it('关键词当即回到第 1 页，停手 300ms 后才按去掉首尾空白的关键词取数', async () => {
    const { result } = renderBrowse('/library/7?page=2');
    await settle();
    const before = searches().length;

    act(() => result.current.browse.update({ keyword: ' piece ' }));
    expect(result.current.browse.query.page).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299);
    });
    expect(searches()).toHaveLength(before);

    await settle();
    expect(searches().slice(before).map((query) => [query.get('q'), query.get('page')])).toEqual([['piece', '1']]);
    expect(result.current.search).toBe('?q=piece');
    expect(storedSettings()).not.toHaveProperty('keyword');
  });
});

// 假后端的整库：9 部系列，每页 3 部；游标 cur-N 是第 N 页的起点，游标请求不做 COUNT（total 为 0）。
let serverSeries: SeriesListItem[] = [];
const PAGE_SIZE = 3;

function serveLibrary() {
  serverSeries = Array.from({ length: 9 }, (_, i) => seriesListItem(i + 1, { read_pages: 0 }));
  stub.on('GET', SEARCH, (req) => {
    const cursor = req.query.get('cursor');
    const page = cursor ? Number(cursor.replace('cur-', '')) : Number(req.query.get('page'));
    const items = serverSeries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((s) => ({ ...s }));
    return seriesPage(items, { total: cursor ? 0 : serverSeries.length, page, limit: PAGE_SIZE, next_cursor: `cur-${page + 1}`, has_more: page < 3 });
  });
}

const idsOf = (list: SeriesListItem[]) => list.map((s) => s.id);

describe('分页模式', () => {
  it('无限滚动返回第三页时可浏览之前累积的系列', async () => {
    serveLibrary();
    window.localStorage.setItem('yomifolio_pagination_mode', 'infinite');
    const { result } = renderBrowse('/library/7?size=3&page=3');
    await settle();
    expect(idsOf(result.current.browse.result.allSeries)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it('切换分页模式从第 1 页从头开始，选择记在设备偏好里', async () => {
    serveLibrary();
    const { result } = renderBrowse(`/library/7?size=${PAGE_SIZE}`);
    await settle();
    act(() => result.current.browse.update({ paginationMode: 'infinite' }));
    await settle();
    act(() => result.current.browse.goToPage(2));
    await settle();
    act(() => result.current.browse.goToPage(3));
    await settle();
    expect(idsOf(result.current.browse.result.allSeries)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

    act(() => result.current.browse.update({ paginationMode: 'paged' }));
    await settle();

    expect(result.current.browse.query.page).toBe(1);
    expect(idsOf(result.current.browse.result.allSeries)).toEqual([1, 2, 3]);
    expect(window.localStorage.getItem('yomifolio_pagination_mode')).toBe('paged');

    act(() => result.current.browse.update({ paginationMode: 'infinite' }));
    await settle();
    act(() => result.current.browse.goToPage(2));
    await settle();

    expect(idsOf(result.current.browse.result.allSeries)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(window.localStorage.getItem('yomifolio_pagination_mode')).toBe('infinite');
  });

  it('下次打开资料库时沿用记下的分页模式', async () => {
    window.localStorage.setItem('yomifolio_pagination_mode', 'infinite');

    const { result } = renderBrowse('/library/7');

    expect(result.current.browse.query.paginationMode).toBe('infinite');
  });
});

describe('视图', () => {
  it('保存视图收下的条件里没有识别状态与关键词', () => {
    const { result } = renderBrowse('/library/7?tag=SF&read=unread&ident=not_found&q=piece&size=50');

    const view = viewOf(result.current.browse.query);

    expect(view).toEqual({ ...DEFAULT_VIEW, activeTag: 'SF', advanced: { ...EMPTY_ADVANCED_FILTERS, readState: 'unread' }, pageSize: 50 });
  });

  it('套用视图时整体换上视图条件（高级筛选也按视图），清空识别状态与关键词，回到第 1 页，分页模式不动', async () => {
    window.localStorage.setItem('yomifolio_pagination_mode', 'infinite');
    const { result } = renderBrowse('/library/7?tag=SF&read=unread&ident=not_found&q=piece&page=3');
    await settle();

    const advanced = { ...EMPTY_ADVANCED_FILTERS, minRating: 8, addedWithinDays: 30 };
    act(() => result.current.browse.applyView({ ...DEFAULT_VIEW, activeAuthor: 'ONE', sortByField: 'updated', advanced }));
    await settle();

    expect(result.current.browse.query).toMatchObject({ activeTag: null, activeAuthor: 'ONE', advanced, activeIdentification: null, keyword: '', page: 1, paginationMode: 'infinite' });
    expect(result.current.search).toBe('?author=ONE&sort=updated&rmin=8&days=30');
    expect(Object.fromEntries(lastSearch())).toEqual({ libraryId: LIB, limit: '30', authors: 'ONE', minRating: '8', addedWithinDays: '30', sortBy: 'updated_asc', page: '1' });
  });

  it('重置后筛选键从 URL 上全部去掉，别的键留着，分页模式不动', async () => {
    window.localStorage.setItem('yomifolio_pagination_mode', 'infinite');
    const { result } = renderBrowse('/library/7?from=search&tag=a&sort=updated&dir=desc&size=50&page=3');
    await settle();

    act(() => result.current.browse.reset());
    await settle();

    expect(result.current.search).toBe('?from=search');
    expect(result.current.browse.query).toMatchObject({ page: 1, pageSize: 30, paginationMode: 'infinite' });
  });
});

describe('识别状态', () => {
  it('管理员按识别状态筛选时把它和别的条件一起发出去', async () => {
    renderBrowse('/library/7?status=ongoing&ident=not_found');
    await settle();

    expect(Object.fromEntries(lastSearch())).toMatchObject({ status: 'ongoing', identification: 'not_found' });
  });

  it('别的账号即便 URL 里带着识别状态也不发给服务端，URL 上照旧留着', async () => {
    const { result } = renderBrowse('/library/7?status=ongoing&ident=not_found', { canFilterIdentification: false });
    await settle();

    expect(lastSearch().get('identification')).toBeNull();
    expect(lastSearch().get('status')).toBe('ongoing');
    expect(result.current.search).toBe('?status=ongoing&ident=not_found');
  });
});

/** 服务端侧的批量标记已读：每部系列 5 页，读完即 read_pages 追平。 */
function markReadOnServer(ids: number[]) {
  serverSeries = serverSeries.map((s) => (ids.includes(s.id) ? { ...s, read_pages: 5 } : s));
}
const readPagesOf = (list: SeriesListItem[], id: number) => list.find((s) => s.id === id)?.read_pages;

describe('刷新已加载的范围', () => {
  // 无限滚动把多屏累积在一个列表里；刷新若只覆盖当前那一屏，往回看到的前几屏停在旧数据上，看起来像操作失败。
  it('无限滚动滚过 3 屏之后刷新，第 1 屏也跟着更新，条数、顺序与游标链都不变', async () => {
    window.localStorage.setItem('yomifolio_pagination_mode', 'infinite');
    serveLibrary();
    const { result } = renderBrowse(`/library/7?size=${PAGE_SIZE}`);
    await settle();
    act(() => result.current.browse.goToPage(2));
    await settle();
    act(() => result.current.browse.goToPage(3));
    await settle();

    markReadOnServer([1, 2, 9]);
    act(() => result.current.browse.result.refreshLoadedSeries());
    await settle();

    const list = result.current.browse.result.allSeries;
    expect(idsOf(list)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect([1, 2, 9].map((id) => readPagesOf(list, id))).toEqual([5, 5, 5]);
    // 游标链没被刷新改写：接着往后翻仍按游标取第 4 屏。
    const before = searches().length;
    act(() => result.current.browse.goToPage(4));
    await settle();
    expect(searches().slice(before).map((query) => query.get('cursor'))).toEqual(['cur-4']);
  });

  it('分页模式的刷新只重取当前页', async () => {
    serveLibrary();
    const { result } = renderBrowse(`/library/7?size=${PAGE_SIZE}&page=3`);
    await settle();
    const before = searches().length;

    markReadOnServer([7]);
    act(() => result.current.browse.result.refreshLoadedSeries());
    await settle();

    expect(searches().slice(before).map((query) => query.get('page'))).toEqual(['3']);
    expect(idsOf(result.current.browse.result.allSeries)).toEqual([7, 8, 9]);
    expect(readPagesOf(result.current.browse.result.allSeries, 7)).toBe(5);
  });

  it('无限滚动翻页时按 id 去重累积，已存在的项吃到最新数据', async () => {
    window.localStorage.setItem('yomifolio_pagination_mode', 'infinite');
    serveLibrary();
    // 相邻两屏重叠一条（翻页期间有新数据插入就会这样）：累积结果不得出现重复。
    stub.on('GET', SEARCH, (req) => {
      const page = Number(req.query.get('page'));
      const start = (page - 1) * (PAGE_SIZE - 1);
      return seriesPage(serverSeries.slice(start, start + PAGE_SIZE).map((s) => ({ ...s })), { total: 9, page, next_cursor: '' });
    });
    const { result } = renderBrowse(`/library/7?size=${PAGE_SIZE}`);
    await settle();
    expect(idsOf(result.current.browse.result.allSeries)).toEqual([1, 2, 3]);

    markReadOnServer([3]);
    act(() => result.current.browse.goToPage(2));
    await settle();

    expect(idsOf(result.current.browse.result.allSeries)).toEqual([1, 2, 3, 4, 5]);
    expect(readPagesOf(result.current.browse.result.allSeries, 3)).toBe(5);
  });

  it('本库的共享刷新静默重取已加载的每一屏', async () => {
    window.localStorage.setItem('yomifolio_pagination_mode', 'infinite');
    serveLibrary();
    const { result } = renderBrowseInSession(`/library/7?size=${PAGE_SIZE}`);
    await settle();
    act(() => result.current.browse.goToPage(2));
    await settle();

    markReadOnServer([1, 4]);
    act(() => result.current.invalidate({ libraryId: LIB }));
    await settle();

    const list = result.current.browse.result.allSeries;
    expect(idsOf(list)).toEqual([1, 2, 3, 4, 5, 6]);
    expect([1, 4].map((id) => readPagesOf(list, id))).toEqual([5, 5]);
  });

  it('别的资料库刷新不动这份列表', async () => {
    const { result } = renderBrowseInSession('/library/7');
    await settle();
    const before = searches().length;

    act(() => result.current.invalidate({ libraryId: 'other-library' }));
    await settle();

    expect(searches()).toHaveLength(before);
  });

  it('翻到别的一屏之后，旧那一屏留下的重取不再发出，也不盖掉新的一屏', async () => {
    serveLibrary();
    const { result } = renderBrowse(`/library/7?size=${PAGE_SIZE}`);
    await settle();
    // 批量动作开始时拿到的是这一屏的重取；动作写完之前用户已经翻到了第 2 页。
    const staleRefresh = result.current.browse.result.refreshLoadedSeries;
    act(() => result.current.browse.goToPage(2));
    await settle();
    const before = searches().length;

    act(() => staleRefresh());
    await settle();

    expect(searches()).toHaveLength(before);
    expect(idsOf(result.current.browse.result.allSeries)).toEqual([4, 5, 6]);
  });

  it('改了查询，旧查询在飞的请求随之中止，结果只来自新查询', async () => {
    stub.on('GET', SEARCH, (req) => (req.query.get('tags') === 'slow' ? hang()(req) : seriesPage([seriesListItem(1)])));
    const { result } = renderBrowse('/library/7?tag=slow');
    await settle();

    act(() => result.current.browse.update({ activeTag: 'fast' }));
    await settle();

    const slow = stub.requests('GET', SEARCH).find((req) => req.query.get('tags') === 'slow')!;
    expect(slow.signal?.aborted).toBe(true);
    expect(idsOf(result.current.browse.result.allSeries)).toEqual([1]);
  });
});
