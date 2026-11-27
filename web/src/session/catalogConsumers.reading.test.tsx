/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useSeriesProgress } from '../pages/series-detail/hooks/useSeriesProgress';
import { useReadStateMutation } from '../reading/useReadStateMutation';
import { apiClient } from '../api/client';
import { fetchStub } from '../test/fetchStub';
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
  const bodies: unknown[] = [];
  apiClient.defaults.adapter = async config => {
    bodies.push(JSON.parse(String(config.data)));
    const response = { data: { committed_book_ids: [7], updated: 1, warnings: 0 }, status: bodies.length === 1 ? 500 : 200, statusText: 'result', headers: {}, config };
    if (response.status === 500) throw Object.assign(new Error('partial'), { isAxiosError: true, response });
    return response;
  };
  const view = renderHook(() => ({ mutation: useReadStateMutation(), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  await act(async () => {
    const outcome = await view.result.current.mutation.markBooks([7, 8], true);
    expect(outcome).toMatchObject({ committed: true, incomplete: true });
  });
  expect(view.result.current.revision).toBeGreaterThan(0);
  await act(async () => { await view.result.current.mutation.markBooks([7, 8], true); });
  expect(bodies[1]).toEqual(bodies[0]);
});

it('reading commits survive a failed detail refresh without reporting a failed write', async () => {
  vi.stubGlobal('EventSource', Source);
  let committed = false;
  apiClient.defaults.adapter = async config => {
    if (config.method === 'post') committed = true;
    else if (committed) throw new Error('refresh unavailable');
    return { data: config.method === 'post' ? { committed_book_ids: [7], warnings: 0 } : { series: { id: 8 }, books: [] }, status: 200, statusText: 'OK', headers: {}, config };
  };
  // 系列上下文已走 fetch：同样在写入落地后失败。
  fetchStub().on('GET', '/api/series/8/context', () => {
    if (committed) throw new Error('refresh unavailable');
    return { series: { id: 8 }, books: [] };
  });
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
  let finish: (() => void) | undefined;
  apiClient.defaults.adapter = async config => {
    await new Promise<void>(resolve => { finish = resolve; });
    return { data: { committed_book_ids: [7] }, status: 200, statusText: 'OK', headers: {}, config };
  };
  const reload = vi.fn(); const showToast = vi.fn();
  const view = renderHook(({ id }) => ({ progress: useSeriesProgress({ seriesId: id, reload, showToast, t: key => key }), revision: useLibraryRefresh({ area: 'stats' }) }), { initialProps: { id: '8' }, wrapper });
  let writing: Promise<void>;
  act(() => { writing = view.result.current.progress.quickToggleBook(7, true); });
  await waitFor(() => expect(finish).toBeDefined());
  view.rerender({ id: '9' });
  await act(async () => { finish?.(); await writing; });
  expect(reload).not.toHaveBeenCalled();
  expect(showToast).not.toHaveBeenCalled();
  expect(view.result.current.progress.busy).toBe(false);
  expect(view.result.current.revision).toBeGreaterThan(0);
});

it('failed reading requests without committed identities leave other projections unchanged', async () => {
  vi.stubGlobal('EventSource', Source);
  apiClient.defaults.adapter = async () => { throw new Error('connection lost'); };
  const view = renderHook(() => ({ mutation: useReadStateMutation(), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  await act(async () => { await expect(view.result.current.mutation.markBooks([7], true)).rejects.toThrow('connection lost'); });
  expect(view.result.current.revision).toBe(0);
});
