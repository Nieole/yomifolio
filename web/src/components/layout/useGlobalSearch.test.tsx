// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { REQUEST_TIMEOUT_MS } from '../../api/http';
import { fetchStub, hang, jsonResponse, type StubRequest } from '../../test/fetchStub';
import { useGlobalSearch } from './useGlobalSearch';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import type { ReactNode } from 'react';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

// requests 让每个搜索请求挂着，由用例决定何时应答；被放弃的请求随 signal 中止而失败。
function requests() {
  const pending: { req: StubRequest; finish: (title: string, more?: boolean, cursor?: string) => void; fail: () => void }[] = [];
  const stub = fetchStub();
  stub.on('GET', '/api/search', (req) => {
    const reply = Promise.withResolvers<Response>();
    pending.push({ req, finish: (title, more = false, cursor = '') => reply.resolve(jsonResponse({
      hits: title ? [{ id: 's_1', fields: { title, type: 'series' } }] : [], has_more: more, next_cursor: cursor,
    })), fail: () => reply.reject(new TypeError('Failed to fetch')) });
    return reply.promise;
  });
  return pending;
}
async function tick(ms = 300) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }

it('removes old selectable hits immediately and abandons superseded requests', async () => {
  vi.useFakeTimers();
  const pending = requests();
  const { result } = renderHook(() => useGlobalSearch());
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('first'); });
  await tick();
  expect(pending[0].req.query.get('q')).toBe('first');
  expect(pending[0].req.query.get('target')).toBe('all');
  expect(pending[0].req.query.has('cursor')).toBe(false);
  await act(async () => pending[0].finish('First'));
  expect(result.current.searchResults[0]?.fields?.title).toBe('First');
  act(() => result.current.setSearchQuery('second'));
  expect(result.current.searchResults).toEqual([]);
  await tick();
  act(() => result.current.setSearchQuery('third'));
  expect(pending[1].req.signal?.aborted).toBe(true);
  await tick();
  await act(async () => pending[2].finish('Third'));
  await act(async () => pending[1].finish('Obsolete'));
  expect(result.current.searchResults[0]?.fields?.title).toBe('Third');
  expect(result.current.searchStatus).toBe('success');
});

it('invalidates scope, close/reopen and reset even when old requests finish', async () => {
  vi.useFakeTimers();
  const pending = requests();
  const { result } = renderHook(() => useGlobalSearch());
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('same'); });
  await tick();
  act(() => result.current.setSearchTarget('series'));
  await tick();
  expect(pending[1].req.query.get('q')).toBe('same');
  expect(pending[1].req.query.get('target')).toBe('series');
  await act(async () => pending[0].finish('Old scope'));
  expect(result.current.searchResults).toEqual([]);
  act(() => result.current.setIsSearchModalOpen(false));
  await act(async () => pending[1].finish('Closed'));
  expect(result.current.searchResults).toEqual([]);
  act(() => result.current.setIsSearchModalOpen(true));
  expect(result.current.searchResults).toEqual([]);
  await tick();
  await act(async () => pending[2].finish('Reopened'));
  expect(result.current.searchResults[0]?.fields?.title).toBe('Reopened');
  act(() => result.current.setSearchQuery('reset me'));
  await tick();
  act(() => result.current.resetSearch());
  await act(async () => pending[3].finish('Reset'));
  expect(result.current.searchResults).toEqual([]);
  expect(result.current.searchQuery).toBe('');
});

it('drops requests and results when the effective application identity/connection scope is replaced', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', class { close() {} });
  const pending = requests();
  let identity = 'reader-1';
  const { result, rerender } = renderHook(() => useGlobalSearch(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ApplicationSessionProvider identity={identity} isAdmin={false}>{children}</ApplicationSessionProvider>
    ),
  });
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('private'); });
  await tick();
  identity = 'reader-2';
  rerender();
  await act(async () => pending[0].finish('Private old hit'));
  expect(result.current.searchResults).toEqual([]);
  expect(result.current.isSearchModalOpen).toBe(false);
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('private'); });
  await tick();
  await act(async () => pending[1].finish('Accepted second reader', true, 'reader-two-cursor'));
  await act(async () => { result.current.loadMore(); result.current.loadMore(); });
  expect(pending).toHaveLength(3);
  expect(pending[2].req.query.get('cursor')).toBe('reader-two-cursor');
  identity = 'reader-3';
  rerender();
  await act(async () => pending[2].finish('Private old append', true, 'obsolete'));
  expect(result.current.searchResults).toEqual([]);
  expect(result.current.hasMore).toBe(false);
  expect(result.current.isSearchModalOpen).toBe(false);
});

it('reports a search the server never answers as failed once the request timeout passes', async () => {
  vi.useFakeTimers();
  const stub = fetchStub();
  stub.on('GET', '/api/search', hang());
  const { result } = renderHook(() => useGlobalSearch());
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('stuck'); });
  await tick();
  expect(result.current.searchStatus).toBe('loading');
  await tick(REQUEST_TIMEOUT_MS - 1);
  expect(result.current.searchStatus).toBe('loading');
  await tick(1);
  expect(result.current.searchStatus).toBe('error');
  expect(stub.requests('GET', '/api/search')[0].signal?.aborted).toBe(true);
});

it('reports a continuation the server never answers as failed and keeps the accepted hits', async () => {
  vi.useFakeTimers();
  const stub = fetchStub();
  stub.on('GET', '/api/search', (req) => req.query.has('cursor') ? hang()(req)
    : { hits: [{ id: 's_1', fields: { title: 'Accepted', type: 'series' } }], has_more: true, next_cursor: 'next' });
  const { result } = renderHook(() => useGlobalSearch());
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('stuck'); });
  await tick();
  expect(result.current.searchStatus).toBe('success');
  await act(async () => result.current.loadMore());
  expect(result.current.appendStatus).toBe('loading');
  await tick(REQUEST_TIMEOUT_MS);
  expect(result.current.appendStatus).toBe('error');
  expect(result.current.searchResults[0]?.fields?.title).toBe('Accepted');
});

it('silently abandons a stuck search when the user keeps typing, without a later timeout error', async () => {
  vi.useFakeTimers();
  const stub = fetchStub();
  stub.on('GET', '/api/search', (req) => req.query.get('q') === 'stuck' ? hang()(req) : { hits: [], has_more: false });
  const { result } = renderHook(() => useGlobalSearch());
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('stuck'); });
  await tick();
  act(() => result.current.setSearchQuery('stuck then more'));
  expect(stub.requests('GET', '/api/search')[0].signal?.aborted).toBe(true);
  expect(result.current.searchStatus).toBe('debouncing');
  await tick();
  expect(result.current.searchStatus).toBe('success');
  await tick(REQUEST_TIMEOUT_MS);
  expect(result.current.searchStatus).toBe('success');
});

it('reports the search the user waits on as timed out after silently dropping the one they typed past', async () => {
  vi.useFakeTimers();
  const stub = fetchStub();
  stub.on('GET', '/api/search', hang());
  const { result } = renderHook(() => useGlobalSearch());
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('slow'); });
  await tick();
  await tick(REQUEST_TIMEOUT_MS - 1000);
  act(() => result.current.setSearchQuery('slower'));
  await tick();
  const [typedPast, waitedOn] = stub.requests('GET', '/api/search');
  expect(typedPast.signal?.aborted).toBe(true);
  expect(waitedOn.query.get('q')).toBe('slower');
  await tick(1000);
  expect(result.current.searchStatus).toBe('loading');
  await tick(REQUEST_TIMEOUT_MS - 1000 - 1);
  expect(result.current.searchStatus).toBe('loading');
  await tick(1);
  expect(result.current.searchStatus).toBe('error');
  expect(waitedOn.signal?.aborted).toBe(true);
});
