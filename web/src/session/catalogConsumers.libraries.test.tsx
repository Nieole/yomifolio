/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider, useLibraryRefresh } from './ApplicationSessionProvider';
import { useLibraryManagement } from '../features/libraries/useLibraryManagement';
import { RelocationModal } from '../components/layout/RelocationModal';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { useState, type PropsWithChildren } from 'react';
class Source {
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
function wrapper({ children }: PropsWithChildren) { return <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></ToastProvider></LocaleProvider>; }
function refresh() { act(() => Source.current.onmessage?.({ data: 'refresh:{}' })); }

it('目录刷新时重取资料库列表，不动正在填的表单', async () => {
  vi.stubGlobal('EventSource', Source);
  let name = '改名前';
  const stub = fetchStub()
    .on('GET', '/api/libraries', () => [{ id: 1, name, path: '/books' }])
    .on('GET', '/api/system/capabilities', {});
  const view = renderHook(() => useLibraryManagement(true, vi.fn()), { wrapper });
  await waitFor(() => expect(view.result.current.libraries[0]?.name).toBe('改名前'));
  act(() => { view.result.current.setShowAddModal(true); view.result.current.addForm.setPath('/draft'); });
  const before = stub.requests('GET', '/api/libraries').length;

  name = '改名后';
  refresh();

  await waitFor(() => expect(view.result.current.libraries[0]?.name).toBe('改名后'));
  expect(stub.requests('GET', '/api/libraries').length - before).toBe(1);
  expect(view.result.current.showAddModal).toBe(true);
  expect(view.result.current.addForm.values.path).toBe('/draft');
});

it('保存成功而随后的列表刷新失败时提示刷新失败：刷新订阅与服务端刷新帧重取的那次替保存报告结果', async () => {
  vi.stubGlobal('EventSource', Source);
  const stub = fetchStub()
    .on('GET', '/api/libraries', [])
    .on('GET', '/api/system/capabilities', {});
  const view = renderHook(() => useLibraryManagement(true, vi.fn()), { wrapper });
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  act(() => { view.result.current.setShowAddModal(true); view.result.current.addForm.bindings.onNameChange('新库'); view.result.current.addForm.setPath('/books'); });

  // 保存之后的列表读取全部挂住，等刷新订阅与服务端的刷新帧都各自发出重取，再一起以失败放行。
  const held: Array<() => void> = [];
  stub
    .on('POST', '/api/libraries', { saved: true, id: 2 })
    .on('GET', '/api/libraries', () => new Promise((resolve) => { held.push(() => resolve(jsonResponse({ error: 'boom' }, { status: 500 }))); }));
  let saving!: Promise<void>;
  act(() => { saving = view.result.current.handleAddLibrary({ preventDefault() {} } as React.FormEvent); });
  await waitFor(() => expect(held.length).toBeGreaterThan(0));
  refresh();
  // eslint-disable-next-line no-restricted-syntax -- 等刷新帧引发的重取发出；它可能取代前一次，请求数不定，没有可数的事件。
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  await act(async () => { held.forEach((release) => release()); await saving; });

  expect(await screen.findByText(messages['librarySave.refreshFailed'])).toBeTruthy();
  expect(view.result.current.librariesError).toBe(true);
});

// 资料库的集合与名字变了：别的资料库页、统计与带着资料库名的审核条目都要重取，和全量失效命中的一样多。
it.each([
  ['新增', 'POST', '/api/libraries'],
  ['编辑', 'PUT', '/api/libraries/1'],
] as const)('%s资料库提交后失效命中每一个作用域', async (_name, method, path) => {
  vi.stubGlobal('EventSource', Source);
  const stub = fetchStub()
    .on('GET', '/api/libraries', [{ id: 1, name: '漫画', path: '/books' }])
    .on('GET', '/api/system/capabilities', {})
    .on(method, path, { id: 1, name: '漫画', path: '/books' });
  const view = renderHook(() => ({
    libraries: useLibraryManagement(true, vi.fn()),
    revisions: [useLibraryRefresh({ libraryId: '9' }), useLibraryRefresh({ area: 'stats' }), useLibraryRefresh({ area: 'reviews' })],
  }), { wrapper });
  await waitFor(() => expect(view.result.current.libraries.libraries).toHaveLength(1));
  if (method === 'POST') {
    act(() => { view.result.current.libraries.setShowAddModal(true); view.result.current.libraries.addForm.bindings.onNameChange('漫画'); view.result.current.libraries.addForm.setPath('/books'); });
    await act(() => view.result.current.libraries.handleAddLibrary({ preventDefault() {} } as React.FormEvent));
  } else {
    act(() => view.result.current.libraries.openEditLibraryModal(1));
    await act(() => view.result.current.libraries.handleEditLibrarySubmit({ preventDefault() {} } as React.FormEvent));
  }

  expect(stub.requests(method, path)).toHaveLength(1);
  expect(view.result.current.revisions).toEqual([1, 1, 1]);
});

// 侧栏的资料库列表与它打开的迁移弹窗：弹窗可以先关掉，列表留着。
function LibraryListWithRelocation() {
  const { libraries } = useLibraryManagement(true, vi.fn());
  const [open, setOpen] = useState(true);
  return <>
    <output data-testid="paths">{libraries.map((library) => library.path).join(',')}</output>
    {open && <RelocationModal library={{ id: 1, name: 'Books', path: '/old' }} onClose={() => setOpen(false)} />}
  </>;
}

it('确认迁移在弹窗关掉之后才答复已完成，资料库列表照样重取', async () => {
  vi.stubGlobal('EventSource', Source);
  let path = '/old';
  const commit = Promise.withResolvers<Response>();
  const stub = fetchStub()
    .on('GET', '/api/libraries', () => [{ id: 1, name: 'Books', path }])
    .on('GET', '/api/system/capabilities', {})
    .on('GET', '/api/libraries/1/relocation-source-roots', { candidates: [], records_outside_current_root: false })
    .on('GET', '/api/libraries/1/relocation-plans/latest', {
      id: 12, library_id: 1, library_name: 'Books', library_root: '/old', source_root: '/old', target_root: '/new', run_id: 7,
      status: 'checked', series_count: 1, book_count: 2, blocker_count: 0, anomaly_count: 0, policy_count: 0, anomaly_counts: {},
      samples: [], created_at: '', updated_at: '',
    })
    .on('GET', '/api/relocation-plans/12/details', { items: [], total: 0, offset: 0, limit: 50 })
    .on('POST', '/api/relocation-plans/12/commit', () => commit.promise);
  render(<LibraryListWithRelocation />, { wrapper });
  await waitFor(() => expect(screen.getByTestId('paths').textContent).toBe('/old'));
  fireEvent.click(await screen.findByText(messages['relocation.commit']));
  await waitFor(() => expect(stub.requests('POST', '/api/relocation-plans/12/commit')).toHaveLength(1));
  fireEvent.click(screen.getByText(messages['relocation.close']));
  await waitFor(() => expect(screen.queryByText(messages['relocation.commit'])).toBeNull());

  path = '/new';
  commit.resolve(jsonResponse({ id: 5, plan_id: 12, library_id: 1, run_id: 9, status: 'completed', series_count: 1, book_count: 2, code: '' }));

  await waitFor(() => expect(screen.getByTestId('paths').textContent).toBe('/new'));
});
