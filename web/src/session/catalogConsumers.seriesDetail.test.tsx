/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useSeriesProgress } from '../pages/series-detail/hooks/useSeriesProgress';
import { fetchStub, jsonResponse, type FetchStub, type StubRequest } from '../test/fetchStub';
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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
// 状态探测走 fetch；这几例不看登录态，答未登录。
const SIGNED_OUT = { setup_required: false, authenticated: false };

interface Reply { status?: number; data: unknown }
type Answer = (method: string, path: string, body: unknown) => Reply | Promise<Reply>;

// serve 把用例的应答挂到 fetchStub 上：系列上下文、标签与作者、元数据保存、标记已读都按 answer 应答。
function serve(answer: Answer): FetchStub {
  const viaFetch = async (req: StubRequest) => {
    const { status = 200, data } = await answer(req.method, req.path, req.body);
    return jsonResponse(data, { status });
  };
  return fetchStub()
    .on('GET', '/api/auth/status', SIGNED_OUT)
    .on('GET', /^\/api\/series\/\d+\/context$/, viaFetch)
    .on('GET', '/api/tags/all', viaFetch)
    .on('GET', '/api/authors/all', viaFetch)
    .on('PUT', /^\/api\/series\/info\/\d+$/, viaFetch)
    .on('POST', '/api/books/bulk-progress', viaFetch);
}
function wrapper({ children }: PropsWithChildren) { return <MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>; }
function refresh() { act(() => Source.current.onmessage?.({ data: 'refresh:{}' })); }
it('session refresh preserves the series draft and its original save version', async () => {
  vi.stubGlobal('EventSource', Source);
  let summary = 'Server before';
  let version = 'v1';
  let saved: Record<string, unknown> | undefined;
  serve((method, path, body) => {
    let data: unknown = [];
    if (path === '/api/series/8/context') data = { series: { id: 8, library_id: 1, name: 'Series', title: { String: 'Title', Valid: true }, summary: { String: summary, Valid: true }, book_count: 1 }, books: [], tags: [], authors: [], links: [], metadata_version: version };
    if (method === 'PUT') saved = body as Record<string, unknown>;
    return { data };
  });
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
  serve(async (method, path) => {
    let data: unknown = [];
    const id = Number(/series\/(\d+)\/context/.exec(path)?.[1]);
    if (id) data = { series: { id, library_id: 1, name: `Series ${id}`, title: { String: `Title ${id}`, Valid: true }, summary: { String: `Summary ${id}`, Valid: true }, book_count: 1 }, books: [], tags: [], authors: [], links: [], metadata_version: `v${id}` };
    if (method === 'PUT') await new Promise<void>(resolve => { finish = resolve; });
    return { data };
  });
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

it('a refresh scoped to one series reloads that series page and leaves another series page alone', async () => {
  vi.stubGlobal('EventSource', Source);
  let edition = 'before';
  const stub = serve((_method, path) => {
    const id = Number(/series\/(\d+)\/context/.exec(path)?.[1]);
    return { data: { series: { id, library_id: 1, name: `Series ${id}`, book_count: 1 }, books: [], tags: [], authors: [], links: [], metadata_version: `${id}-${edition}` } };
  });
  const view = renderHook(() => ({ identified: useSeriesContext({ seriesId: '8' }), other: useSeriesContext({ seriesId: '9' }) }), { wrapper });
  await waitFor(() => expect([view.result.current.identified.metadataVersion, view.result.current.other.metadataVersion]).toEqual(['8-before', '9-before']));
  edition = 'after';
  act(() => Source.current.onmessage?.({ data: 'refresh:{"library_id":1,"series_id":8}' }));
  await waitFor(() => expect(view.result.current.identified.metadataVersion).toBe('8-after'));
  expect(stub.requests('GET', '/api/series/9/context')).toHaveLength(1);
  expect(view.result.current.other.metadataVersion).toBe('9-before');
});

it('ordinary series reload and retry do not declare catalog writes', async () => {
  vi.stubGlobal('EventSource', Source);
  serve(() => ({ data: { series: { id: 8 }, books: [] } }));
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
  serve(async (method, path) => {
    if (method === 'PUT' || method === 'POST') {
      committed = true;
      return { data: { committed_book_ids: [7] }, status: kind === 'partial reading' ? 500 : 200 };
    }
    if (path.endsWith('/context') && committed) await new Promise<void>((_, reject) => pending.push(() => reject(new Error('refresh unavailable'))));
    return { data: { series: { id: 8, title: { String: 'Title', Valid: true } }, books: [], metadata_version: 'v1' } };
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
  serve(async (method, path) => {
    if (method === 'PUT' || method === 'POST') {
      if (phase === 'write') await new Promise<void>(resolve => { finishWrite = resolve; });
      committed = true;
      return { data: { committed_book_ids: [7] }, status: kind === 'partial reading' ? 500 : 200 };
    }
    const id = Number(/series\/(\d+)\/context/.exec(path)?.[1]);
    if (id === 8 && committed) await new Promise<void>((_, reject) => { rejectRefresh = () => reject(new Error('old refresh failed')); });
    return { data: { series: { id, title: { String: `Title ${id}`, Valid: true } }, books: [], metadata_version: `v${id}` } };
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
