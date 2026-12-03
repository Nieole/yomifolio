/**
 * @vitest-environment jsdom
 *
 * 本文件守卫「刷新覆盖的范围要和屏幕上真正显示的范围一致」。无限滚动把多屏累积在一个列表里，
 * 批量操作只改数据不改页码；刷新若只覆盖当前那一屏，用户往回看到的前几屏会停在旧进度上，
 * 看起来像操作失败，于是重复点。分页模式相反：一次只显示一页，刷新必须只重取当前页。
 */

import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchStub, hang, type FetchStub } from '../../../test/fetchStub';
import { ApplicationSessionProvider, useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';
import type { SeriesListItem } from '../../../api/generated';
import { seriesListItem, seriesPage } from '../../../test/fixtures';
import { EMPTY_ADVANCED_FILTERS } from './libraryFilterParams';
import { useLibrarySeries } from './useLibrarySeries';

const PAGE_SIZE = 3;
const BOOKS_PER_SERIES = 5;

// 假后端持有的整库数据：批量操作直接改这里，模拟「服务端已经写好、只等前端来取」。
let serverSeries: SeriesListItem[] = [];
// 假后端每页给哪几条；默认按 limit 等分，去重用例改成相邻两屏重叠。
let pageItemsFor: (page: number, limit: number) => SeriesListItem[];
const requests: string[] = [];
let stub: FetchStub;

function seriesOf(id: number, readPages = 0): SeriesListItem {
  return seriesListItem(id, {
    volume_count: BOOKS_PER_SERIES,
    book_count: BOOKS_PER_SERIES,
    read_pages: readPages,
    total_pages: BOOKS_PER_SERIES,
  });
}

/** 服务端侧的批量标记已读：每本一页，整本读完即 read_pages 追平总页数。 */
function markReadOnServer(ids: number[]) {
  serverSeries = serverSeries.map((s) => (ids.includes(s.id) ? { ...s, read_pages: BOOKS_PER_SERIES } : s));
}

function readCountOf(list: SeriesListItem[], id: number) {
  return list.find((s) => s.id === id)?.read_pages;
}

const idsOf = (list: SeriesListItem[]) => list.map((s) => s.id);
const pagesRequested = () => requests.map((q) => new URLSearchParams(q).get('page'));

/**
 * 复刻 /api/series/search 的分页形状：offset 请求带真实 total，游标请求 total 恒为 0
 * （后端不做 COUNT）；游标 cur-N 表示「第 N 页的起点」，与真实游标链一致。
 */
function mockSeriesSearch() {
  stub.on('GET', '/api/series/search', (req) => {
    requests.push(req.url.search.slice(1));
    const limit = Number(req.query.get('limit') || PAGE_SIZE);
    const cursor = req.query.get('cursor');
    const page = cursor ? Number(cursor.replace('cur-', '')) : Number(req.query.get('page') || '1');
    return seriesPage(pageItemsFor(page, limit).map((s) => ({ ...s })), {
      total: cursor ? 0 : serverSeries.length,
      page,
      limit,
      next_cursor: `cur-${page + 1}`,
      has_more: true,
    });
  });
}

interface HarnessProps {
  libId: string;
  page: number;
  appendMode: boolean;
}

function seriesParams({ libId, page, appendMode }: HarnessProps) {
  return {
    libId,
    page,
    pageSize: PAGE_SIZE,
    activeTag: null,
    activeAuthor: null,
    activeStatus: null,
    activeLetter: null,
    advanced: EMPTY_ADVANCED_FILTERS,
    // name 支持游标分页，无限滚动的翻页会带上 cursor——正是前几屏难以重取的那条链路。
    sortByField: 'name',
    sortDir: 'asc',
    enabled: true,
    appendMode,
  };
}

function renderSeries(props: HarnessProps) {
  return renderHook(
    (current: HarnessProps) => useLibrarySeries(seriesParams(current)),
    { initialProps: props },
  );
}

class QuietEventSource {
  static CLOSED = 2;
  readyState = 0;
  close() {}
}

// renderSharedSeries 在应用会话里渲染列表，连同会话的失效入口：扫描等共享刷新经它推进水位。
function renderSharedSeries(props: HarnessProps) {
  vi.stubGlobal('EventSource', QuietEventSource);
  const wrapper = ({ children }: PropsWithChildren) => createElement(ApplicationSessionProvider, { identity: '1:admin', isAdmin: true }, children);
  return renderHook(
    (current: HarnessProps) => ({ list: useLibrarySeries(seriesParams(current)), invalidate: useLibraryInvalidation() }),
    { initialProps: props, wrapper },
  );
}

// 推进请求与响应体的读取，直到列表静止。
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(200);
  });
}

// vitest 没开 globals，testing-library 的自动清理不会生效。
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.useFakeTimers();
  stub = fetchStub();
  requests.length = 0;
  serverSeries = Array.from({ length: 9 }, (_, i) => seriesOf(i + 1));
  pageItemsFor = (page, limit) => serverSeries.slice((page - 1) * limit, page * limit);
  mockSeriesSearch();
});

describe('资料库列表刷新范围', () => {
  it('无限滚动滚过 3 屏后批量标记已读，第 1 屏的卡片也跟着更新', async () => {
    const view = renderSeries({ libId: '8001', page: 1, appendMode: true });
    await settle();
    view.rerender({ libId: '8001', page: 2, appendMode: true });
    await settle();
    view.rerender({ libId: '8001', page: 3, appendMode: true });
    await settle();
    expect(idsOf(view.result.current.allSeries)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

    // 勾选第 1 屏的系列 1、2 与第 3 屏的系列 9，服务端已改完，前端来刷新。
    markReadOnServer([1, 2, 9]);
    act(() => view.result.current.refreshLoadedSeries());
    await settle();

    expect(readCountOf(view.result.current.allSeries, 1)).toBe(BOOKS_PER_SERIES);
    expect(readCountOf(view.result.current.allSeries, 2)).toBe(BOOKS_PER_SERIES);
    expect(readCountOf(view.result.current.allSeries, 9)).toBe(BOOKS_PER_SERIES);
    // 刷新不改变已累积的条数与顺序。
    expect(idsOf(view.result.current.allSeries)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('无限滚动的刷新不动向前滚动的游标链', async () => {
    const view = renderSeries({ libId: '8003', page: 1, appendMode: true });
    await settle();
    view.rerender({ libId: '8003', page: 2, appendMode: true });
    await settle();
    view.rerender({ libId: '8003', page: 3, appendMode: true });
    await settle();

    act(() => view.result.current.refreshLoadedSeries());
    await settle();

    expect(view.result.current.pageCursorMap[4]).toBe('cur-4');
    requests.length = 0;
    view.rerender({ libId: '8003', page: 4, appendMode: true });
    await settle();
    expect(requests.some((q) => q.includes('cursor=cur-4'))).toBe(true);
  });

  it('分页模式的刷新仍然只重取当前页', async () => {
    const view = renderSeries({ libId: '8002', page: 3, appendMode: false });
    await settle();
    expect(idsOf(view.result.current.allSeries)).toEqual([7, 8, 9]);

    requests.length = 0;
    markReadOnServer([7]);
    act(() => view.result.current.refreshLoadedSeries());
    await settle();

    expect(pagesRequested()).toEqual(['3']);
    // 分页模式一次只显示一页：刷新后仍然只有当前页，且吃到最新数据。
    expect(idsOf(view.result.current.allSeries)).toEqual([7, 8, 9]);
    expect(readCountOf(view.result.current.allSeries, 7)).toBe(BOOKS_PER_SERIES);
  });

  it('无限滚动翻页时按 id 去重累积，已存在项吃到最新数据', async () => {
    // 相邻两屏重叠一条（翻页期间有新数据插入就会这样）：累积结果不得出现重复。
    pageItemsFor = (page, limit) => serverSeries.slice((page - 1) * (limit - 1), (page - 1) * (limit - 1) + limit);

    const view = renderSeries({ libId: '8004', page: 1, appendMode: true });
    await settle();
    expect(idsOf(view.result.current.allSeries)).toEqual([1, 2, 3]);

    markReadOnServer([3]);
    view.rerender({ libId: '8004', page: 2, appendMode: true });
    await settle();

    expect(idsOf(view.result.current.allSeries)).toEqual([1, 2, 3, 4, 5]);
    expect(readCountOf(view.result.current.allSeries, 3)).toBe(BOOKS_PER_SERIES);
  });
});

it('shared scan refresh updates every loaded page without resetting its cursor chain', async () => {
  const view = renderSharedSeries({ libId: 'shared-refresh', page: 1, appendMode: true });
  await settle();
  view.rerender({ libId: 'shared-refresh', page: 2, appendMode: true });
  await settle();
  markReadOnServer([1, 4]);
  act(() => view.result.current.invalidate({ libraryId: 'shared-refresh' }));
  await settle();
  expect(readCountOf(view.result.current.list.allSeries, 1)).toBe(BOOKS_PER_SERIES);
  expect(readCountOf(view.result.current.list.allSeries, 4)).toBe(BOOKS_PER_SERIES);
  expect(idsOf(view.result.current.list.allSeries)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(view.result.current.list.pageCursorMap[3]).toBe('cur-3');
});

it('another library refreshing leaves this list alone', async () => {
  const view = renderSharedSeries({ libId: 'quiet-library', page: 1, appendMode: false });
  await settle();
  requests.length = 0;
  act(() => view.result.current.invalidate({ libraryId: 'other-library' }));
  await settle();
  expect(requests).toEqual([]);
});

describe('资料库列表按识别状态筛选', () => {
  it('把识别状态与其它条件一起带进查询', async () => {
    serverSeries = [seriesOf(1)];
    renderHook(() =>
      useLibrarySeries({
        libId: '1',
        page: 1,
        pageSize: PAGE_SIZE,
        activeTag: null,
        activeAuthor: null,
        activeStatus: 'ongoing',
        activeIdentification: 'not_found',
        activeLetter: null,
        advanced: EMPTY_ADVANCED_FILTERS,
        sortByField: 'name',
        sortDir: 'asc',
        enabled: true,
      }),
    );
    await settle();

    const query = new URLSearchParams(requests[0]);
    expect(query.get('identification')).toBe('not_found');
    expect(query.get('status')).toBe('ongoing');
  });
});

describe('资料库系列搜索去重', () => {
  it('两个同时发起的相同搜索只发一次请求，两边拿到同一份数据', async () => {
    const params = {
      libId: 'dedup',
      page: 1,
      pageSize: PAGE_SIZE,
      activeTag: null,
      activeAuthor: null,
      activeStatus: null,
      activeLetter: null,
      advanced: EMPTY_ADVANCED_FILTERS,
      sortByField: 'name',
      sortDir: 'asc',
      enabled: true,
    };
    const view = renderHook(() => ({ first: useLibrarySeries(params), second: useLibrarySeries(params) }));
    await settle();

    expect(stub.requests('GET', '/api/series/search')).toHaveLength(1);
    expect(idsOf(view.result.current.first.allSeries)).toEqual([1, 2, 3]);
    // Response 的 body 只能读一次：共享的若是 Response，后到的那一边读不出数据、报成失败。
    expect(idsOf(view.result.current.second.allSeries)).toEqual([1, 2, 3]);
    expect(view.result.current.second.error).toBeNull();
  });
});

describe('资料库系列搜索中止', () => {
  const searchesOf = (libraryId: string) => stub.requests('GET', '/api/series/search').filter((req) => req.query.get('libraryId') === libraryId);

  it('换了查询条件，旧查询的请求随之中止', async () => {
    stub.on('GET', '/api/series/search', (req) => (req.query.get('libraryId') === 'slow' ? hang()(req) : seriesPage([seriesOf(1)])));
    const view = renderSeries({ libId: 'slow', page: 1, appendMode: false });
    await settle();

    view.rerender({ libId: 'fast', page: 1, appendMode: false });
    await settle();

    expect(searchesOf('slow')[0].signal?.aborted).toBe(true);
    expect(idsOf(view.result.current.allSeries)).toEqual([1]);
  });

  it('换到别的一屏之后，旧那一屏留下的重取不再发出，也不盖掉新的一屏', async () => {
    const view = renderSeries({ libId: '1', page: 1, appendMode: false });
    await settle();
    // 批量动作开始时拿到的是这一屏的重取；动作写完之前用户已经翻到了第 2 页。
    const staleRefresh = view.result.current.refreshLoadedSeries;
    view.rerender({ libId: '1', page: 2, appendMode: false });
    await settle();
    expect(idsOf(view.result.current.allSeries)).toEqual([4, 5, 6]);
    const sent = requests.length;

    act(() => staleRefresh());
    await settle();

    expect(requests).toHaveLength(sent);
    expect(idsOf(view.result.current.allSeries)).toEqual([4, 5, 6]);
  });

  it('同一搜索还有别的等待方时，一方换走不中止共用的请求', async () => {
    const gate = Promise.withResolvers<unknown>();
    stub.on('GET', '/api/series/search', (req) => (req.query.get('libraryId') === 'shared' ? gate.promise : seriesPage([])));
    const view = renderHook(
      ({ firstLib }: { firstLib: string }) => ({
        first: useLibrarySeries(seriesParams({ libId: firstLib, page: 1, appendMode: false })),
        second: useLibrarySeries(seriesParams({ libId: 'shared', page: 1, appendMode: false })),
      }),
      { initialProps: { firstLib: 'shared' } },
    );
    await settle();
    expect(searchesOf('shared')).toHaveLength(1);

    view.rerender({ firstLib: 'elsewhere' });
    await settle();
    expect(searchesOf('shared')[0].signal?.aborted).toBe(false);

    gate.resolve(seriesPage([seriesOf(5)]));
    await settle();
    expect(idsOf(view.result.current.second.allSeries)).toEqual([5]);
    expect(view.result.current.second.error).toBeNull();
  });
});
