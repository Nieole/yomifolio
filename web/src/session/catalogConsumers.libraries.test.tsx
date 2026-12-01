/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import { useLibraryManagement } from '../features/libraries/useLibraryManagement';
import { fetchStub } from '../test/fetchStub';
import type { PropsWithChildren } from 'react';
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
