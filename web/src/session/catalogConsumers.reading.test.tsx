/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useSeriesProgress } from '../pages/series-detail/hooks/useSeriesProgress';
import { useReadStateMutation } from '../reading/useReadStateMutation';
import { apiClient } from '../api/client';
import { fetchStub, hang, jsonResponse, networkError } from '../test/fetchStub';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import { useLibraryRefresh } from './ApplicationSessionProvider';
import { useSeriesContext } from '../pages/series-detail/hooks/useSeriesContext';
import type { PropsWithChildren } from 'react';
class Source {
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}
const original = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = original; vi.unstubAllGlobals(); localStorage.clear(); });
function wrapper({ children }: PropsWithChildren) { return <MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>; }
it('publishes known partial reading commits and retains the retry identity', async () => {
  vi.stubGlobal('EventSource', Source);
  // 状态探测在 apiClient 与 fetch 两边都桩，都答不出。
  apiClient.defaults.adapter = async () => { throw new SyntaxError('no status'); };
  const stub = fetchStub().on('GET', '/api/auth/status', () => { throw new SyntaxError('no status'); });
  stub.on('POST', '/api/books/bulk-progress', () => jsonResponse(
    { committed_book_ids: [7], updated: 1, warnings: 0 },
    { status: stub.requests('POST', '/api/books/bulk-progress').length === 1 ? 500 : 200 },
  ));
  const bodies = () => stub.requests('POST', '/api/books/bulk-progress').map(req => req.body);
  const view = renderHook(() => ({ mutation: useReadStateMutation(), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  await act(async () => {
    const outcome = await view.result.current.mutation.markBooks([7, 8], true);
    expect(outcome).toMatchObject({ committed: true, incomplete: true });
  });
  expect(view.result.current.revision).toBeGreaterThan(0);
  await act(async () => { await view.result.current.mutation.markBooks([7, 8], true); });
  expect(bodies()).toHaveLength(2);
  expect(bodies()[1]).toEqual(bodies()[0]);
});

it('reading commits survive a failed detail refresh without reporting a failed write', async () => {
  vi.stubGlobal('EventSource', Source);
  let committed = false;
  // 状态探测与系列上下文在 apiClient 与 fetch 两边都桩，答法相同。
  const getReply = () => {
    if (committed) throw new Error('refresh unavailable');
    return { series: { id: 8 }, books: [] };
  };
  apiClient.defaults.adapter = async config => ({ data: getReply(), status: 200, statusText: 'OK', headers: {}, config });
  fetchStub()
    .on('GET', '/api/auth/status', getReply)
    .on('GET', '/api/series/8/context', getReply)
    .on('POST', '/api/books/bulk-progress', () => { committed = true; return { committed_book_ids: [7], warnings: 0 }; });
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
  // 状态探测在 apiClient 与 fetch 两边都桩，一直不答。
  apiClient.defaults.adapter = () => new Promise(() => {});
  const write = Promise.withResolvers<Response>();
  const stub = fetchStub().on('GET', '/api/auth/status', hang()).on('POST', '/api/books/bulk-progress', () => write.promise);
  const reload = vi.fn(); const showToast = vi.fn();
  const view = renderHook(({ id }) => ({ progress: useSeriesProgress({ seriesId: id, reload, showToast, t: key => key }), revision: useLibraryRefresh({ area: 'stats' }) }), { initialProps: { id: '8' }, wrapper });
  let writing: Promise<void>;
  act(() => { writing = view.result.current.progress.quickToggleBook(7, true); });
  await waitFor(() => expect(stub.requests('POST', '/api/books/bulk-progress')).toHaveLength(1));
  view.rerender({ id: '9' });
  await act(async () => { write.resolve(jsonResponse({ committed_book_ids: [7] })); await writing; });
  expect(reload).not.toHaveBeenCalled();
  expect(showToast).not.toHaveBeenCalled();
  expect(view.result.current.progress.busy).toBe(false);
  expect(view.result.current.revision).toBeGreaterThan(0);
});

it('failed reading requests without committed identities leave other projections unchanged', async () => {
  vi.stubGlobal('EventSource', Source);
  // 状态探测在 apiClient 与 fetch 两边都桩，同样连不上。
  apiClient.defaults.adapter = async () => { throw new Error('connection lost'); };
  fetchStub()
    .on('GET', '/api/auth/status', networkError())
    .on('POST', '/api/books/bulk-progress', () => { throw new TypeError('connection lost'); });
  const view = renderHook(() => ({ mutation: useReadStateMutation(), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  await act(async () => { await expect(view.result.current.mutation.markBooks([7], true)).rejects.toThrow('connection lost'); });
  expect(view.result.current.revision).toBe(0);
});
