/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useLibrarySeries } from '../pages/library/hooks/useLibrarySeries';
import { useLibrarySelection } from '../pages/library/hooks/useLibrarySelection';
import { EMPTY_ADVANCED_FILTERS } from '../pages/library/hooks/libraryFilterParams';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { readMarkResult, seriesListItem, seriesPage } from '../test/fixtures';
import { refusal } from '../test/libraryFixtures';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import { useLibraryRefresh } from './ApplicationSessionProvider';
import { useEffect, type PropsWithChildren } from 'react';
class Source {
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
// 这几例不看登录态，状态探测答未登录。
const SIGNED_OUT = { setup_required: false, authenticated: false };
function wrapper({ children }: PropsWithChildren) { return <MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>; }
it('library query retries and projection patches preserve filters and selection without write effects', async () => {
  vi.stubGlobal('EventSource', Source);
  const page = seriesPage([seriesListItem(8, { name: 'Filtered series' })]);
  const stub = fetchStub().on('GET', '/api/series/search', page).on('GET', '/api/auth/status', SIGNED_OUT);
  const view = renderHook(() => {
    const list = useLibrarySeries({ libId: '1', page: 1, pageSize: 30, activeTag: 'chosen', activeAuthor: null, activeStatus: null, activeLetter: null, advanced: EMPTY_ADVANCED_FILTERS, sortByField: 'name', sortDir: 'asc', enabled: true });
    const selection = useLibrarySelection({ allSeries: list.allSeries, onChanged: list.refreshLoadedSeries, onError: () => {} });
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
  // 标记已读没有全部完成，拒绝详情里带着已经写进去的那本。
  fetchStub().on('GET', '/api/auth/status', SIGNED_OUT).on('POST', '/api/series/bulk-progress', jsonResponse(refusal('read_marks_incomplete', '标记阅读状态没有全部完成', { committed_book_ids: [7] }), { status: 500 }));
  const onChanged = vi.fn(); const onError = vi.fn();
  const view = renderHook(() => ({ selection: useLibrarySelection({ allSeries: [], onChanged, onError }), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  act(() => view.result.current.selection.toggleSelectSeries(8));
  act(() => view.result.current.selection.toggleSelectSeries(9));
  await act(async () => view.result.current.selection.bulkProgress(true));
  expect(view.result.current.selection.selectedSeries).toEqual([8, 9]);
  expect(view.result.current.revision).toBeGreaterThan(0);
  expect(onChanged).toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith('home.bulkProgressFailed');
});

it.each(['favorite', 'reading'] as const)('a %s write finishing after the library page is left still publishes, without refreshing or reporting', async kind => {
  vi.stubGlobal('EventSource', Source);
  const write = Promise.withResolvers<Response>();
  fetchStub().on('GET', '/api/auth/status', SIGNED_OUT).on('POST', kind === 'favorite' ? '/api/series/bulk-update' : '/api/series/bulk-progress', () => write.promise);
  const onChanged = vi.fn(); const onError = vi.fn();
  const shown: { current?: ReturnType<typeof useLibrarySelection> } = {};
  // 选择挂在一个能单独卸下的页面里，旁边一直挂着刷新水位读数：离页之后已提交的写照样要广播。
  function LibraryPage() {
    const selection = useLibrarySelection({ allSeries: [], onChanged, onError });
    useEffect(() => { shown.current = selection; });
    return null;
  }
  function Revision() { return <output data-testid="revision">{useLibraryRefresh({ area: 'stats' })}</output>; }
  function Harness({ open }: { open: boolean }) { return <><Revision />{open && <LibraryPage />}</>; }
  const view = render(<Harness open />, { wrapper });
  act(() => shown.current!.toggleSelectSeries(8));
  let action!: Promise<void>;
  act(() => { action = kind === 'favorite' ? shown.current!.bulkFavorite(true) : shown.current!.bulkProgress(true); });
  view.rerender(<Harness open={false} />);
  await act(async () => { write.resolve(jsonResponse(kind === 'favorite' ? { updated: 1 } : readMarkResult([7]))); await action; });
  expect(Number(screen.getByTestId('revision').textContent)).toBeGreaterThan(0);
  expect(onChanged).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});
