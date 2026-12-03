// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { REQUEST_TIMEOUT_MS } from '../../api/http';
import { fetchStub, hang, jsonResponse, type StubRequest } from '../../test/fetchStub';
import { useGlobalSearch, type GlobalSearchSession } from './useGlobalSearch';
import { MemoryRouter, useLocation } from 'react-router-dom';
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
  const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });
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
  const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });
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
      <MemoryRouter><ApplicationSessionProvider identity={identity} isAdmin={false}>{children}</ApplicationSessionProvider></MemoryRouter>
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
  const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });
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
  const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });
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
  const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });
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
  const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });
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

// 键盘选择与选中后导航：会话挂在 MemoryRouter 里，path 是会话导航之后的地址。
function navigableSession(hits: { id: string; title: string }[]) {
  const stub = fetchStub();
  stub.on('GET', '/api/search', {
    hits: hits.map(({ id, title }) => ({ id, score: 0.5, fields: { id, title, type: id.startsWith('s_') ? 'series' : 'book' } })),
    has_more: false, next_cursor: '',
  });
  const { result } = renderHook(() => ({ search: useGlobalSearch(), path: useLocation().pathname }), { wrapper: MemoryRouter });
  return { result, stub };
}
// press 把一次按键交给会话，返回事件，用来断言它有没有阻止浏览器的默认动作。
function press(search: GlobalSearchSession, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
  act(() => search.handleSearchKeyDown(event));
  return event;
}
// searchFor 输入关键词并等过 300ms 防抖；桩同步应答，所以等完时结果已经落地。
async function searchFor(search: GlobalSearchSession, query: string) {
  act(() => { search.setIsSearchModalOpen(true); search.setSearchQuery(query); });
  await tick();
}
const highlighted = (search: GlobalSearchSession) => search.searchResults[search.selectedIndex]?.fields?.title;

it('keeps the arrow-key highlight inside the result list', async () => {
  vi.useFakeTimers();
  const { result } = navigableSession([{ id: 's_1', title: 'First' }, { id: 's_2', title: 'Second' }]);
  await searchFor(result.current.search, 'needle');
  expect(highlighted(result.current.search)).toBe('First');
  expect(press(result.current.search, 'ArrowUp').defaultPrevented).toBe(true);
  expect(highlighted(result.current.search)).toBe('First');
  press(result.current.search, 'ArrowDown');
  expect(highlighted(result.current.search)).toBe('Second');
  expect(press(result.current.search, 'ArrowDown').defaultPrevented).toBe(true);
  expect(highlighted(result.current.search)).toBe('Second');
  press(result.current.search, 'ArrowUp');
  expect(highlighted(result.current.search)).toBe('First');
});

it('does nothing on Enter while there is no current hit to open', async () => {
  vi.useFakeTimers();
  const { result } = navigableSession([]);
  act(() => { result.current.search.setIsSearchModalOpen(true); result.current.search.setSearchQuery('nothing'); });
  expect(result.current.search.searchStatus).toBe('debouncing');
  press(result.current.search, 'ArrowDown');
  press(result.current.search, 'Enter');
  expect(result.current.path).toBe('/');
  await tick();
  expect(result.current.search.searchStatus).toBe('success');
  press(result.current.search, 'Enter');
  expect(result.current.path).toBe('/');
  expect(result.current.search.isSearchModalOpen).toBe(true);
  expect(result.current.search.searchQuery).toBe('nothing');
});

it('opens a series hit on its series page and a book hit in the reader, then closes and clears the search', async () => {
  vi.useFakeTimers();
  const { result } = navigableSession([{ id: 's_3', title: 'A series' }, { id: 'b_4', title: 'A book' }]);
  await searchFor(result.current.search, 'mixed');
  press(result.current.search, 'Enter');
  expect(result.current.path).toBe('/series/3');
  expect(result.current.search.isSearchModalOpen).toBe(false);
  expect(result.current.search.searchQuery).toBe('');

  await searchFor(result.current.search, 'mixed');
  press(result.current.search, 'ArrowDown');
  press(result.current.search, 'Enter');
  expect(result.current.path).toBe('/reader/4');
  expect(result.current.search.isSearchModalOpen).toBe(false);
  expect(result.current.search.searchQuery).toBe('');
});

it('opens a hit picked from the list, but not one the current results no longer hold', async () => {
  vi.useFakeTimers();
  const { result } = navigableSession([{ id: 'b_7', title: 'Picked' }]);
  await searchFor(result.current.search, 'first');
  const picked = result.current.search.searchResults[0];
  act(() => result.current.search.setSearchQuery('second'));
  act(() => result.current.search.selectResult(picked));
  expect(result.current.path).toBe('/');
  await tick();
  act(() => result.current.search.selectResult(result.current.search.searchResults[0]));
  expect(result.current.path).toBe('/reader/7');
});

it('closes on Escape, keeps the query, and starts the highlight over when reopened', async () => {
  vi.useFakeTimers();
  const { result, stub } = navigableSession([{ id: 's_1', title: 'First' }, { id: 's_2', title: 'Second' }]);
  await searchFor(result.current.search, 'kept');
  press(result.current.search, 'ArrowDown');
  press(result.current.search, 'Escape');
  expect(result.current.search.isSearchModalOpen).toBe(false);
  expect(result.current.path).toBe('/');
  act(() => result.current.search.setIsSearchModalOpen(true));
  expect(result.current.search.searchQuery).toBe('kept');
  expect(result.current.search.searchResults).toEqual([]);
  await tick();
  expect(stub.requests('GET', '/api/search')).toHaveLength(2);
  expect(highlighted(result.current.search)).toBe('First');
});

it.each([
  ['isComposing', { isComposing: true }],
  ['keyCode 229', { keyCode: 229 }],
])('leaves arrows, Enter and Escape to the input method while composing (%s)', async (_label, composing) => {
  vi.useFakeTimers();
  const { result } = navigableSession([{ id: 's_1', title: 'First' }, { id: 's_2', title: 'Second' }]);
  await searchFor(result.current.search, 'needle');
  press(result.current.search, 'ArrowDown');
  for (const key of ['ArrowDown', 'ArrowUp', 'Enter', 'Escape']) {
    expect(press(result.current.search, key, composing).defaultPrevented).toBe(false);
  }
  expect(highlighted(result.current.search)).toBe('Second');
  expect(result.current.path).toBe('/');
  expect(result.current.search.isSearchModalOpen).toBe(true);
  press(result.current.search, 'Enter');
  expect(result.current.path).toBe('/series/2');
});
