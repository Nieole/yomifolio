/**
 * @vitest-environment jsdom
 *
 * 守资料库系列搜索的在途去重：同一应用会话里相同的搜索在途时只发一次，几个等待方拿到同一份数据；
 * 一方换走不中止别人还在等的请求；请求落定就从表里摘掉，不存结果。浏览查询的规则与刷新范围见 useLibraryBrowseQuery.test。
 */

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchStub, type FetchStub } from '../../../test/fetchStub';
import type { SeriesListItem } from '../../../api/generated';
import { seriesListItem, seriesPage } from '../../../test/fixtures';
import { DEFAULT_PERSISTED_QUERY, type LibraryQuery } from './libraryQuery';
import { useLibrarySeries } from './useLibrarySeries';

const SEARCH = '/api/series/search';
const QUERY: LibraryQuery = { ...DEFAULT_PERSISTED_QUERY, paginationMode: 'paged' };

let stub: FetchStub;
const searchesOf = (libraryId: string) => stub.requests('GET', SEARCH).filter((req) => req.query.get('libraryId') === libraryId);
const idsOf = (list: SeriesListItem[]) => list.map((s) => s.id);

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
});

beforeEach(() => {
  vi.useFakeTimers();
  stub = fetchStub().on('GET', SEARCH, seriesPage([seriesListItem(1), seriesListItem(2), seriesListItem(3)]));
});

describe('资料库系列搜索去重', () => {
  it('两个同时发起的相同搜索只发一次请求，两边拿到同一份数据', async () => {
    const view = renderHook(() => ({
      first: useLibrarySeries({ libId: 'dedup', query: QUERY, enabled: true }),
      second: useLibrarySeries({ libId: 'dedup', query: QUERY, enabled: true }),
    }));
    await settle();

    expect(searchesOf('dedup')).toHaveLength(1);
    expect(idsOf(view.result.current.first.allSeries)).toEqual([1, 2, 3]);
    // Response 的 body 只能读一次：共享的若是 Response，后到的那一边读不出数据、报成失败。
    expect(idsOf(view.result.current.second.allSeries)).toEqual([1, 2, 3]);
    expect(view.result.current.second.error).toBeNull();
  });

  it('请求落定之后不留结果：同一搜索再取一次就另发一份', async () => {
    const view = renderHook(() => useLibrarySeries({ libId: 'settled', query: QUERY, enabled: true }));
    await settle();
    expect(searchesOf('settled')).toHaveLength(1);

    act(() => view.result.current.retry());
    await settle();

    expect(searchesOf('settled')).toHaveLength(2);
  });

  it('同一搜索还有别的等待方时，一方换走不中止共用的请求', async () => {
    const gate = Promise.withResolvers<unknown>();
    stub.on('GET', SEARCH, (req) => (req.query.get('libraryId') === 'shared' ? gate.promise : seriesPage([])));
    const view = renderHook(
      ({ firstLib }: { firstLib: string }) => ({
        first: useLibrarySeries({ libId: firstLib, query: QUERY, enabled: true }),
        second: useLibrarySeries({ libId: 'shared', query: QUERY, enabled: true }),
      }),
      { initialProps: { firstLib: 'shared' } },
    );
    await settle();
    expect(searchesOf('shared')).toHaveLength(1);

    view.rerender({ firstLib: 'elsewhere' });
    await settle();
    expect(searchesOf('shared')[0].signal?.aborted).toBe(false);

    gate.resolve(seriesPage([seriesListItem(5)]));
    await settle();
    expect(idsOf(view.result.current.second.allSeries)).toEqual([5]);
    expect(view.result.current.second.error).toBeNull();
  });
});
