/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useSeriesProgress } from '../pages/series-detail/hooks/useSeriesProgress';
import { apiClient } from '../api/client';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import { useLibraryRefresh } from './ApplicationSessionProvider';
import { useSeriesContext } from '../pages/series-detail/hooks/useSeriesContext';
import { useSeriesEdit } from '../features/series-metadata/useSeriesEdit';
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
function refresh() { act(() => Source.current.onmessage?.({ data: 'refresh' })); }
it('session refresh preserves the series draft and its original save version', async () => {
  vi.stubGlobal('EventSource', Source);
  let summary = 'Server before';
  let version = 'v1';
  let saved: Record<string, unknown> | undefined;
  apiClient.defaults.adapter = async config => {
    let data: unknown = [];
    if (config.url === '/api/series/8/context') data = { series: { id: 8, library_id: 1, name: 'Series', title: { String: 'Title', Valid: true }, summary: { String: summary, Valid: true }, book_count: 1 }, books: [], tags: [], authors: [], links: [], metadata_version: version };
    if (config.method === 'put') saved = JSON.parse(String(config.data));
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
  const showToast = vi.fn();
  const t = (key: string) => key;
  const view = renderHook(() => {
    const ctx = useSeriesContext({ seriesId: '8' });
    const edit = useSeriesEdit({ seriesId: '8', series: ctx.series, tags: ctx.tags, authors: ctx.authors, links: ctx.links, metadataVersion: ctx.metadataVersion, reload: ctx.reload, showToast, t });
    return { ctx, edit };
  }, { wrapper });
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  act(() => view.result.current.edit.setIsEditing(true));
  act(() => view.result.current.edit.onFormChange('summary', 'My draft'));
  summary = 'Server after'; version = 'v2';
  refresh();
  await waitFor(() => expect(view.result.current.ctx.metadataVersion).toBe('v2'));
  expect(view.result.current.edit.editForm.summary).toBe('My draft');
  await act(async () => view.result.current.edit.save());
  expect(saved?.expected_version).toBe('v1');
});

it('does not let an old save reload or close the new series editor', async () => {
  vi.stubGlobal('EventSource', Source);
  let finish: (() => void) | undefined;
  apiClient.defaults.adapter = async config => {
    let data: unknown = [];
    const id = Number(/series\/(\d+)\/context/.exec(config.url ?? '')?.[1]);
    if (id) data = { series: { id, library_id: 1, name: `Series ${id}`, title: { String: `Title ${id}`, Valid: true }, summary: { String: `Summary ${id}`, Valid: true }, book_count: 1 }, books: [], tags: [], authors: [], links: [], metadata_version: `v${id}` };
    if (config.method === 'put') await new Promise<void>(resolve => { finish = resolve; });
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
  const showToast = vi.fn(); const t = (key: string) => key;
  const view = renderHook(({ id }: { id: string }) => {
    const ctx = useSeriesContext({ seriesId: id });
    const edit = useSeriesEdit({ seriesId: id, series: ctx.series, tags: ctx.tags, authors: ctx.authors, links: ctx.links, metadataVersion: ctx.metadataVersion, reload: ctx.reload, showToast, t });
    return { ctx, edit };
  }, { initialProps: { id: '8' }, wrapper });
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  act(() => view.result.current.edit.setIsEditing(true));
  let saving: Promise<void>;
  act(() => { saving = view.result.current.edit.save(); });
  await waitFor(() => expect(finish).toBeDefined());
  view.rerender({ id: '9' });
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(9));
  act(() => view.result.current.edit.setIsEditing(true));
  act(() => view.result.current.edit.onFormChange('summary', 'Draft for nine'));
  await act(async () => { finish?.(); await saving; });
  expect(view.result.current.ctx.series?.id).toBe(9);
  expect(view.result.current.edit.isEditing).toBe(true);
  expect(view.result.current.edit.editForm.summary).toBe('Draft for nine');
});

it('ordinary series reload and retry do not declare catalog writes', async () => {
  vi.stubGlobal('EventSource', Source);
  apiClient.defaults.adapter = async config => ({ data: { series: { id: 8 }, books: [] }, status: 200, statusText: 'OK', headers: {}, config });
  const view = renderHook(() => ({ ctx: useSeriesContext({ seriesId: '8' }), revision: useLibraryRefresh({ area: 'stats' }) }), { wrapper });
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  await act(async () => view.result.current.ctx.reload());
  act(() => view.result.current.ctx.retry());
  await waitFor(() => expect(view.result.current.ctx.loading).toBe(false));
  expect(view.result.current.revision).toBe(0);
});

it.each(['edit', 'reading', 'partial reading'] as const)('%s retains its refresh warning when context responses are deferred', async kind => {
  vi.stubGlobal('EventSource', Source);
  let committed = false;
  const pending: Array<() => void> = [];
  apiClient.defaults.adapter = async config => {
    if (config.method === 'put' || config.method === 'post') {
      committed = true;
      const response = { data: { committed_book_ids: [7] }, status: 500, statusText: 'partial', headers: {}, config };
      if (kind === 'partial reading') throw Object.assign(new Error('partial'), { isAxiosError: true, response });
      return { ...response, status: 200 };
    }
    if (config.url?.endsWith('/context') && committed) await new Promise<void>((_, reject) => pending.push(() => reject(new Error('refresh unavailable'))));
    return { data: { series: { id: 8, title: { String: 'Title', Valid: true } }, books: [], metadata_version: 'v1' }, status: 200, statusText: 'OK', headers: {}, config };
  };
  // 标记已读走 fetch，答法同上面的 post 分支。
  fetchStub().on('GET', '/api/auth/status', SIGNED_OUT).on('POST', '/api/books/bulk-progress', () => {
    committed = true;
    return jsonResponse({ committed_book_ids: [7] }, { status: kind === 'partial reading' ? 500 : 200 });
  });
  const showToast = vi.fn(); const t = (key: string) => key;
  const view = renderHook(() => {
    const ctx = useSeriesContext({ seriesId: '8' });
    return {
      ctx,
      edit: useSeriesEdit({ seriesId: '8', series: ctx.series, tags: ctx.tags, authors: ctx.authors, links: ctx.links, metadataVersion: ctx.metadataVersion, reload: ctx.reload, showToast, t }),
      progress: useSeriesProgress({ seriesId: '8', reload: ctx.reload, showToast, t }),
      revision: useLibraryRefresh({ area: 'stats' }),
    };
  }, { wrapper });
  await waitFor(() => expect(view.result.current.ctx.metadataVersion).toBe('v1'));
  let action: Promise<void>;
  act(() => { action = kind === 'edit' ? view.result.current.edit.save() : view.result.current.progress.quickToggleBook(7, true); });
  await waitFor(() => expect(pending.length).toBeGreaterThan(0));
  expect(showToast).not.toHaveBeenCalled();
  // Flush every held request, including the competing invalidation request in the regression.
  await act(async () => { pending.splice(0).forEach(reject => reject()); await action; });
  expect(showToast).toHaveBeenCalledWith(kind === 'edit' ? 'series.toast.savedRefreshFailed' : kind === 'reading' ? 'series.toast.statusUpdated / series.content.loadFailed' : 'series.toast.statusUpdated / series.toast.actionFailed', 'error');
  expect(showToast.mock.calls.every(([, level]) => level === 'error')).toBe(true);
  expect(view.result.current.revision).toBeGreaterThan(0);
  await act(async () => { pending.splice(0).forEach(reject => reject()); });
  expect(view.result.current.ctx.error).toBeTruthy();
});

it.each([
  ['edit', 'write'], ['reading', 'write'], ['partial reading', 'write'],
  ['edit', 'refresh'], ['reading', 'refresh'], ['partial reading', 'refresh'],
] as const)('%s delivers committed effects after switching targets during %s', async (kind, phase) => {
  vi.stubGlobal('EventSource', Source);
  let committed = false;
  let finishWrite: (() => void) | undefined;
  let rejectRefresh: (() => void) | undefined;
  apiClient.defaults.adapter = async config => {
    if (config.method === 'put' || config.method === 'post') {
      if (phase === 'write') await new Promise<void>(resolve => { finishWrite = resolve; });
      committed = true;
      const response = { data: { committed_book_ids: [7] }, status: 500, statusText: 'partial', headers: {}, config };
      if (kind === 'partial reading') throw Object.assign(new Error('partial'), { isAxiosError: true, response });
      return { ...response, status: 200 };
    }
    const id = Number(/series\/(\d+)\/context/.exec(config.url ?? '')?.[1]);
    if (id === 8 && committed) await new Promise<void>((_, reject) => { rejectRefresh = () => reject(new Error('old refresh failed')); });
    return { data: { series: { id, title: { String: `Title ${id}`, Valid: true } }, books: [], metadata_version: `v${id}` }, status: 200, statusText: 'OK', headers: {}, config };
  };
  // 标记已读走 fetch，答法同上面的 post 分支。
  fetchStub().on('GET', '/api/auth/status', SIGNED_OUT).on('POST', '/api/books/bulk-progress', async () => {
    if (phase === 'write') await new Promise<void>(resolve => { finishWrite = resolve; });
    committed = true;
    return jsonResponse({ committed_book_ids: [7] }, { status: kind === 'partial reading' ? 500 : 200 });
  });
  const showToast = vi.fn(); const t = (key: string) => key;
  const view = renderHook(({ id }) => {
    const ctx = useSeriesContext({ seriesId: id });
    return {
      ctx,
      edit: useSeriesEdit({ seriesId: id, series: ctx.series, tags: ctx.tags, authors: ctx.authors, links: ctx.links, metadataVersion: ctx.metadataVersion, reload: ctx.reload, showToast, t }),
      progress: useSeriesProgress({ seriesId: id, reload: ctx.reload, showToast, t }),
      revision: useLibraryRefresh({ area: 'stats' }),
    };
  }, { wrapper, initialProps: { id: '8' } });
  await waitFor(() => expect(view.result.current.ctx.metadataVersion).toBe('v8'));
  let action: Promise<void>;
  act(() => { action = kind === 'edit' ? view.result.current.edit.save() : view.result.current.progress.quickToggleBook(7, true); });
  await waitFor(() => expect(phase === 'write' ? finishWrite : rejectRefresh).toBeDefined());
  view.rerender({ id: '9' });
  await waitFor(() => expect(view.result.current.ctx.metadataVersion).toBe('v9'));
  act(() => { view.result.current.edit.setIsEditing(true); });
  act(() => { view.result.current.edit.onFormChange('summary', 'Draft nine'); });
  await act(async () => { finishWrite?.(); rejectRefresh?.(); await action; });
  await waitFor(() => expect(view.result.current.revision).toBeGreaterThan(0));
  expect(view.result.current.ctx.series?.id).toBe(9);
  expect(view.result.current.ctx.error).toBeNull();
  expect(view.result.current.edit.isEditing).toBe(true);
  expect(view.result.current.edit.editForm.summary).toBe('Draft nine');
  expect(showToast).not.toHaveBeenCalled();
});
