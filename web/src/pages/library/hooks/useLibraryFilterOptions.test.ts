/**
 * @vitest-environment jsdom
 *
 * 守资料库筛选下拉的候选：标签与作者各取各的，一边失败不拖垮另一边；联想按输入带上查询词与条数；
 * 离开资料库页时还没回来的候选请求一并中止。
 */

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { fetchStub, hang, jsonResponse } from '../../../test/fetchStub';
import { useLibraryFilterOptions } from './useLibraryFilterOptions';

afterEach(cleanup);

it('标签候选取不到时，作者候选照样列出，当前选中的标签也保留在下拉里', async () => {
  const stub = fetchStub()
    .on('GET', '/api/tags/search', jsonResponse({ error: 'boom' }, { status: 500 }))
    .on('GET', '/api/authors/search', [{ name: '鸟山明' }]);

  const { result } = renderHook(() => useLibraryFilterOptions({ activeTag: '少年', activeAuthor: null }));

  await waitFor(() => expect(result.current.filterOptionsLoading).toBe(false));
  expect(result.current.allAuthors).toEqual([{ name: '鸟山明' }]);
  expect(result.current.allTags).toEqual([{ name: '少年' }]);
  expect(stub.requests('GET', '/api/tags/search')[0].query.get('limit')).toBe('30');
  expect(stub.requests('GET', '/api/authors/search')[0].query.get('limit')).toBe('30');
});

it('联想带上输入的词并放宽条数；清空输入时回到默认条数且不带词', async () => {
  const stub = fetchStub()
    .on('GET', '/api/tags/search', (req) => [{ name: `标签:${req.query.get('q') ?? ''}` }])
    .on('GET', '/api/authors/search', (req) => [{ name: `作者:${req.query.get('q') ?? ''}` }]);
  const { result } = renderHook(() => useLibraryFilterOptions({ activeTag: null, activeAuthor: null }));

  act(() => result.current.searchTagOptions('热血 漫画'));
  await waitFor(() => expect(result.current.allTags).toEqual([{ name: '标签:热血 漫画' }]));
  act(() => result.current.searchAuthorOptions(''));
  await waitFor(() => expect(result.current.allAuthors).toEqual([{ name: '作者:' }]));

  const [tagSearch] = stub.requests('GET', '/api/tags/search');
  expect(tagSearch.query.get('limit')).toBe('50');
  const [authorSearch] = stub.requests('GET', '/api/authors/search');
  expect(authorSearch.query.get('limit')).toBe('30');
  expect(authorSearch.query.has('q')).toBe(false);
});

it('离开资料库页时中止还没回来的候选请求', async () => {
  const stub = fetchStub()
    .on('GET', '/api/tags/search', hang())
    .on('GET', '/api/authors/search', hang());
  const { result, unmount } = renderHook(() => useLibraryFilterOptions({ activeTag: null, activeAuthor: null }));
  act(() => result.current.loadFilterOptions());
  expect(result.current.filterOptionsLoading).toBe(true);

  unmount();

  expect(stub.calls.map((req) => req.signal?.aborted)).toEqual([true, true]);
});
