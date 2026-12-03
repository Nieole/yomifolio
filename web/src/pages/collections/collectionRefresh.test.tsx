/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { fetchStub, jsonResponse } from '../../test/fetchStub';
import { refusal } from '../../test/libraryFixtures';
import { seriesListItem, smartCollectionPage, smartCollectionView, smartFilter } from '../../test/fixtures';
import { useCollectionSeries } from './useCollectionSeries';
const SHELF = smartFilter(1, { name: 'Smart shelf', pageSize: 2 });
afterEach(() => { cleanup(); });
it('refreshes the loaded smart shelf without changing its continuation page size', async () => {
  const stub = fetchStub().on('GET', '/api/collection-views/smart/1/series', req => {
    const limit = Number(req.query.get('limit') ?? 2); const offset = Number(req.query.get('offset') ?? 0);
    const items = Array.from({ length: 5 }, (_, index) => seriesListItem(index + 1, { name: `Series ${index + 1}`, book_count: 1 })).slice(offset, offset + limit);
    return smartCollectionPage(SHELF, items, { total: 5, limit, offset });
  });
  const requests = () => stub.requests('GET', '/api/collection-views/smart/1/series').map(req => Object.fromEntries(req.query));
  const collection = smartCollectionView(SHELF, { series_count: 5 });
  const onFilter = () => {};
  const view = renderHook(() => useCollectionSeries(onFilter));
  act(() => view.result.current.open(collection));
  await waitFor(() => expect(view.result.current.items).toHaveLength(2));
  expect(requests()).toEqual([{}]);
  act(() => view.result.current.loadMore());
  await waitFor(() => expect(view.result.current.items).toHaveLength(4));
  act(() => view.result.current.refresh(collection));
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  expect(view.result.current.items).toHaveLength(4);
  expect(requests().at(-1)).toEqual({ limit: '4', offset: '0' });
  act(() => view.result.current.loadMore());
  await waitFor(() => expect(view.result.current.items).toHaveLength(5));
  expect(requests().at(-1)).toEqual({ limit: '2', offset: '4' });
});

it('refreshes at most the page the server takes when more than that is loaded', async () => {
  const shelf = smartFilter(1, { name: 'Big shelf', pageSize: 60 });
  const stub = fetchStub().on('GET', '/api/collection-views/smart/1/series', req => {
    const limit = Number(req.query.get('limit') ?? 60); const offset = Number(req.query.get('offset') ?? 0);
    if (limit > 100) return jsonResponse(refusal('invalid_query'), { status: 400 });
    const items = Array.from({ length: 150 }, (_, index) => seriesListItem(index + 1, { book_count: 1 })).slice(offset, offset + limit);
    return smartCollectionPage(shelf, items, { total: 150, limit, offset });
  });
  const collection = smartCollectionView(shelf, { series_count: 150 });
  const view = renderHook(() => useCollectionSeries(() => {}));
  act(() => view.result.current.open(collection));
  await waitFor(() => expect(view.result.current.items).toHaveLength(60));
  act(() => view.result.current.loadMore());
  await waitFor(() => expect(view.result.current.items).toHaveLength(120));

  act(() => view.result.current.refresh(collection));
  await waitFor(() => expect(view.result.current.loading).toBe(false));

  expect(stub.requests('GET', '/api/collection-views/smart/1/series').at(-1)?.query.get('limit')).toBe('100');
  expect(view.result.current.items).toHaveLength(100);
});

it('a refresh before the first page lands asks for the first page as opening does', async () => {
  const stub = fetchStub().on('GET', '/api/collection-views/smart/1/series', req => {
    const limit = Number(req.query.get('limit') ?? 2); const offset = Number(req.query.get('offset') ?? 0);
    const items = Array.from({ length: 5 }, (_, index) => seriesListItem(index + 1, { book_count: 1 })).slice(offset, offset + limit);
    return smartCollectionPage(SHELF, items, { total: 5, limit, offset });
  });
  const requests = () => stub.requests('GET', '/api/collection-views/smart/1/series').map(req => Object.fromEntries(req.query));
  const collection = smartCollectionView(SHELF, { series_count: 5 });
  const view = renderHook(() => useCollectionSeries(() => {}));
  act(() => {
    view.result.current.open(collection);
    view.result.current.refresh(collection);
  });
  await waitFor(() => expect(view.result.current.items).toHaveLength(2));
  // 第一页还没落地时没有「已加载的范围」：照打开时那样不带 limit，由后端按书架的每页条数给。
  expect(requests()).toEqual([{}, {}]);
  act(() => view.result.current.loadMore());
  await waitFor(() => expect(view.result.current.items).toHaveLength(4));
  expect(requests().at(-1)).toEqual({ limit: '2', offset: '2' });
});
