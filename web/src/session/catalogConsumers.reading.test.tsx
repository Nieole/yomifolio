/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useSeriesProgress } from '../pages/series-detail/hooks/useSeriesProgress';
import { useReadStateMutation } from '../reading/useReadStateMutation';
import { fetchStub, hang, jsonResponse, networkError } from '../test/fetchStub';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import { useLibraryRefresh } from './ApplicationSessionProvider';
import { useSeriesContext } from '../features/series-context/useSeriesContext';
import { bookView, readMarkResult, seriesContext } from '../test/fixtures';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { STATS_REFRESH } from './refreshScopes';
import { refusal } from '../test/libraryFixtures';
import type { PropsWithChildren } from 'react';
class Source {
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
function wrapper({ children }: PropsWithChildren) { return <MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>; }
it('publishes known partial reading commits and retains the retry identity', async () => {
  vi.stubGlobal('EventSource', Source);
  // 状态探测答不出。
  const stub = fetchStub().on('GET', '/api/auth/status', () => { throw new SyntaxError('no status'); });
  stub.on('POST', '/api/books/bulk-progress', () => (stub.requests('POST', '/api/books/bulk-progress').length === 1
    ? jsonResponse(refusal('read_marks_incomplete', '标记阅读状态没有全部完成', { committed_book_ids: [7] }), { status: 500 })
    : readMarkResult([7])));
  const bodies = () => stub.requests('POST', '/api/books/bulk-progress').map(req => req.body);
  const view = renderHook(() => ({ mutation: useReadStateMutation(useLatestRequest()), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  await act(async () => {
    const outcome = await view.result.current.mutation.markBooks([7, 8], true);
    expect(outcome).toMatchObject({ status: 'done', value: { committed: true, incomplete: true } });
  });
  expect(view.result.current.revision).toBeGreaterThan(0);
  await act(async () => { await view.result.current.mutation.markBooks([7, 8], true); });
  expect(bodies()).toHaveLength(2);
  expect(bodies()[1]).toEqual(bodies()[0]);
});

it('marking a book read broadcasts once and lands the series projection without ordering the two', async () => {
  vi.stubGlobal('EventSource', Source);
  let read = false;
  // 状态探测与系列上下文答法相同。
  const getReply = () => seriesContext(8, { books: [bookView(7, { is_read: read })] });
  fetchStub()
    .on('GET', '/api/auth/status', getReply)
    .on('GET', '/api/series/8/context', getReply)
    .on('POST', '/api/books/bulk-progress', () => { read = true; return readMarkResult([7]); });
  const showToast = vi.fn();
  const statsRefreshed = vi.fn();
  const view = renderHook(() => {
    const ctx = useSeriesContext({ seriesId: '8' });
    const progress = useSeriesProgress({ seriesId: '8', reload: ctx.reload, showToast, t: key => key });
    useLatestRequest({ refresh: STATS_REFRESH, onRefresh: statsRefreshed });
    return { ctx, progress };
  }, { wrapper });
  await waitFor(() => expect(view.result.current.ctx.books[0]?.is_read).toBe(false));

  await act(async () => view.result.current.progress.quickToggleBook(7, true));

  expect(view.result.current.ctx.books[0]?.is_read).toBe(true);
  expect(statsRefreshed).toHaveBeenCalledTimes(1);
  expect(showToast).toHaveBeenCalledWith('series.toast.statusUpdated', 'success');
  expect(view.result.current.progress.busy).toBe(false);
});

it('reading commits survive a failed detail refresh without reporting a failed write', async () => {
  vi.stubGlobal('EventSource', Source);
  let committed = false;
  // 状态探测与系列上下文答法相同。
  const getReply = () => {
    if (committed) throw new Error('refresh unavailable');
    return seriesContext(8);
  };
  fetchStub()
    .on('GET', '/api/auth/status', getReply)
    .on('GET', '/api/series/8/context', getReply)
    .on('POST', '/api/books/bulk-progress', () => { committed = true; return readMarkResult([7]); });
  const showToast = vi.fn();
  const view = renderHook(() => {
    const ctx = useSeriesContext({ seriesId: '8' });
    const progress = useSeriesProgress({ seriesId: '8', reload: ctx.reload, showToast, t: key => key });
    return { ctx, progress };
  }, { wrapper });
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  await act(async () => view.result.current.progress.quickToggleBook(7, true));
  expect(showToast).toHaveBeenCalledWith('series.toast.statusUpdated / series.content.loadFailed', 'error');
  expect(showToast).not.toHaveBeenCalledWith('series.toast.actionFailed', 'error');
});

it('late reading completion cannot refresh or notify the newly selected series', async () => {
  vi.stubGlobal('EventSource', Source);
  // 状态探测一直不答。
  const write = Promise.withResolvers<Response>();
  const stub = fetchStub().on('GET', '/api/auth/status', hang()).on('POST', '/api/books/bulk-progress', () => write.promise);
  const reload = vi.fn(); const showToast = vi.fn();
  const view = renderHook(({ id }) => ({ progress: useSeriesProgress({ seriesId: id, reload, showToast, t: key => key }), revision: useLibraryRefresh({ area: 'stats' }) }), { initialProps: { id: '8' }, wrapper });
  let writing: Promise<void>;
  act(() => { writing = view.result.current.progress.quickToggleBook(7, true); });
  await waitFor(() => expect(stub.requests('POST', '/api/books/bulk-progress')).toHaveLength(1));
  view.rerender({ id: '9' });
  await act(async () => { write.resolve(jsonResponse(readMarkResult([7]))); await writing; });
  expect(reload).not.toHaveBeenCalled();
  expect(showToast).not.toHaveBeenCalled();
  expect(view.result.current.progress.busy).toBe(false);
  expect(view.result.current.revision).toBeGreaterThan(0);
});

it('failed reading requests without committed identities leave other projections unchanged', async () => {
  vi.stubGlobal('EventSource', Source);
  // 状态探测同样连不上。
  fetchStub()
    .on('GET', '/api/auth/status', networkError())
    .on('POST', '/api/books/bulk-progress', () => { throw new TypeError('connection lost'); });
  const view = renderHook(() => ({ mutation: useReadStateMutation(useLatestRequest()), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  await act(async () => { await expect(view.result.current.mutation.markBooks([7], true)).resolves.toMatchObject({ status: 'failed', error: { message: 'connection lost' } }); });
  expect(view.result.current.revision).toBe(0);
});
