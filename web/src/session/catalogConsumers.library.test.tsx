/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useLibrarySeries } from '../pages/library/hooks/useLibrarySeries';
import { useLibrarySelection } from '../pages/library/hooks/useLibrarySelection';
import { EMPTY_ADVANCED_FILTERS } from '../pages/library/hooks/libraryFilterParams';
import { apiClient } from '../api/client';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import { useLibraryRefresh } from './ApplicationSessionProvider';
import type { PropsWithChildren } from 'react';
class Source {
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}
const original = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = original; vi.unstubAllGlobals(); localStorage.clear(); });
// 状态探测走 fetch；这几例不看登录态，答未登录。
const SIGNED_OUT = { setup_required: false, authenticated: false };
function wrapper({ children }: PropsWithChildren) { return <MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>; }
it('library query retries and projection patches preserve filters and selection without write effects', async () => {
  vi.stubGlobal('EventSource', Source);
  const page = { items: [{ id: 8, name: 'Filtered series' }], total: 1 };
  apiClient.defaults.adapter = async config => ({ data: page, status: 200, statusText: 'OK', headers: {}, config });
  const stub = fetchStub().on('GET', '/api/series/search', page).on('GET', '/api/auth/status', SIGNED_OUT);
  const view = renderHook(() => {
    const list = useLibrarySeries({ libId: '1', page: 1, pageSize: 30, activeTag: 'chosen', activeAuthor: null, activeStatus: null, activeLetter: null, advanced: EMPTY_ADVANCED_FILTERS, sortByField: 'name', sortDir: 'asc', refreshTrigger: 0, enabled: true });
    const selection = useLibrarySelection({ libId: '1', allSeries: list.allSeries, onChanged: list.refreshLoadedSeries, onError: () => {} });
    return { list, selection, revision: useLibraryRefresh({ area: 'stats' }) };
  }, { wrapper });
  await waitFor(() => expect(view.result.current.list.allSeries[0]?.id).toBe(8));
  act(() => view.result.current.selection.toggleSelectSeries(8));
  act(() => view.result.current.list.refreshLoadedSeries());
  act(() => view.result.current.list.retry());
  await waitFor(() => expect(view.result.current.list.loading).toBe(false));
  act(() => view.result.current.list.patchSeries(8, { is_favorite: true }));
  expect(view.result.current.selection.selectedSeries).toEqual([8]);
  expect(view.result.current.revision).toBe(0);
  const searches = stub.requests('GET', '/api/series/search');
  expect(searches.length).toBeGreaterThan(0);
  expect(searches.every(req => req.query.get('tags') === 'chosen')).toBe(true);
});

it('partial reading failure preserves the library selection and exposes committed work', async () => {
  vi.stubGlobal('EventSource', Source);
  apiClient.defaults.adapter = async config => {
    throw Object.assign(new Error('partial'), { isAxiosError: true, response: { data: { committed_book_ids: [7] }, config, status: 500 } });
  };
  // 标记已读走 fetch，答法同上。
  fetchStub().on('GET', '/api/auth/status', SIGNED_OUT).on('POST', '/api/series/bulk-progress', jsonResponse({ committed_book_ids: [7] }, { status: 500 }));
  const onChanged = vi.fn(); const onError = vi.fn();
  const view = renderHook(() => ({ selection: useLibrarySelection({ libId: '1', allSeries: [], onChanged, onError }), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  act(() => view.result.current.selection.toggleSelectSeries(8));
  act(() => view.result.current.selection.toggleSelectSeries(9));
  await act(async () => view.result.current.selection.bulkProgress(true));
  expect(view.result.current.selection.selectedSeries).toEqual([8, 9]);
  expect(view.result.current.revision).toBeGreaterThan(0);
  expect(onChanged).toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith('home.bulkProgressFailed');
});
