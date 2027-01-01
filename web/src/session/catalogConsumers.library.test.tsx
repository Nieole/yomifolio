/** @vitest-environment jsdom */
import { SeriesListAction } from '../pages/series-detail/SeriesListAction';
import { useSmartFilters } from '../pages/library/hooks/useSmartFilters';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useLibraryBrowseQuery } from '../pages/library/hooks/useLibraryBrowseQuery';
import { useLibrarySelection } from '../pages/library/hooks/useLibrarySelection';
import { fetchStub, jsonResponse, responseHandled } from '../test/fetchStub';
import { readingList, readMarkResult, seriesListItem, seriesPage } from '../test/fixtures';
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
function wrapper({ children, path = '/' }: PropsWithChildren<{ path?: string }>) { return <MemoryRouter initialEntries={[path]}><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>; }
it('library query retries and projection patches preserve filters and selection without write effects', async () => {
  vi.stubGlobal('EventSource', Source);
  const page = seriesPage([seriesListItem(8, { name: 'Filtered series' })]);
  const stub = fetchStub().on('GET', '/api/series/search', page).on('GET', '/api/auth/status', SIGNED_OUT);
  const view = renderHook(() => {
    const list = useLibraryBrowseQuery({ libId: '1', canFilterIdentification: true }).result;
    const selection = useLibrarySelection({ allSeries: list.allSeries, onChanged: list.refreshLoadedSeries, onError: () => {} });
    return { list, selection, revision: useLibraryRefresh({ area: 'stats' }) };
  }, { wrapper: (props) => wrapper({ ...props, path: '/library/1?tag=chosen' }) });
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
  expect(searches.every(req => req.query.get('tag') === 'chosen')).toBe(true);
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

it.each(['failed lookup', 'unmounted'])('private list creation survives %s', async mode => {
  vi.stubGlobal('EventSource', Source);
  const creation = Promise.withResolvers<Response>();
  const stub = fetchStub()
    .on('GET', '/api/auth/status', SIGNED_OUT)
    .on('GET', '/api/reading-lists/', [])
    .on('POST', '/api/reading-lists/', () => creation.promise)
    .on('GET', '/api/reading-lists/7/items', jsonResponse({ code: 'internal', error: '读取成员失败' }, { status: 500 }));
  function Host({ show }: { show: boolean }) {
    return (
      <>
        <output aria-label="revision">{useLibraryRefresh({ area: 'reading-lists' })}</output>
        {show && <SeriesListAction seriesId={8} />}
      </>
    );
  }
  const view = render(<Host show />, { wrapper });
  fireEvent.click(screen.getByText('加入阅读清单'));
  fireEvent.change(await screen.findByPlaceholderText('清单名称'), { target: { value: 'Private' } });
  fireEvent.click(screen.getByText('新建私人清单并加入'));
  const req = stub.requests('POST', '/api/reading-lists/')[0];
  if (mode === 'unmounted') view.rerender(<Host show={false} />);
  await act(async () => {
    creation.resolve(jsonResponse(readingList(7, { private: true }), { status: 201 }));
    await responseHandled(req);
  });
  if (mode === 'unmounted') expect(stub.requests('GET', '/api/reading-lists/7/items')).toHaveLength(0);
  else screen.getByText('读取成员失败');
  expect(Number(screen.getByRole('status', { name: 'revision' }).textContent)).toBeGreaterThan(0);
});

it('smart shelf deletion invalidates collections after leaving the library', async () => {
  vi.stubGlobal('EventSource', Source);
  const deletion = Promise.withResolvers<Response>();
  fetchStub()
    .on('GET', '/api/auth/status', SIGNED_OUT)
    .on('DELETE', '/api/smart-filters/7', () => deletion.promise);
  let remove!: () => Promise<void>;
  function Library() {
    const filters = useSmartFilters({ libId: '1', onApplied: vi.fn(), onError: vi.fn(), onSaved: vi.fn() });
    useEffect(() => {
      remove = () => filters.deleteSmartFilter('7');
    });
    return null;
  }
  function Host({ show }: { show: boolean }) {
    return (
      <>
        <output aria-label="revision">{useLibraryRefresh({ area: 'collections' })}</output>
        {show && <Library />}
      </>
    );
  }
  const view = render(<Host show />, { wrapper });
  let pending!: Promise<void>;
  act(() => {
    pending = remove();
  });
  view.rerender(<Host show={false} />);
  await act(async () => {
    deletion.resolve(jsonResponse({}));
    await pending;
  });
  expect(Number(screen.getByRole('status', { name: 'revision' }).textContent)).toBeGreaterThan(0);
});
