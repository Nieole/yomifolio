/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../api/client';
import { AuthProvider } from '../auth/AuthProvider';
import { fetchStub } from '../test/fetchStub';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import Collections from '../pages/collections';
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
function refresh() { act(() => Source.current.onmessage?.({ data: 'refresh' })); }
it('scan refresh updates selected collection members and preserves the unsaved creation form', async () => {
  vi.stubGlobal('EventSource', Source);
  let title = 'Original member';
  const requests: string[] = [];
  apiClient.defaults.adapter = async config => {
    const url = config.url ?? ''; requests.push(url);
    const data = url === '/api/auth/status' ? { authenticated: true, setup_required: false, user: { id: 1, role: 'admin' } }
      : url === '/api/collection-views' ? [{ view_id: 'collection:3', kind: 'collection', numeric_id: 3, name: 'Chosen collection', series_count: 1 }]
        : url.includes('/collections/3/series') ? [{ series_id: 8, series_name: title, book_count: 2 }] : [];
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
  // 状态探测走 fetch：同一份登录态由 fetchStub 再答一次。
  fetchStub().on('GET', '/api/auth/status', { authenticated: true, setup_required: false, user: { id: 1, role: 'admin' } });
  render(<Collections />, { wrapper });
  fireEvent.click(await screen.findByText('Chosen collection'));
  await screen.findByText('Original member');
  fireEvent.click(await screen.findByText(messages['collections.create']));
  const name = await screen.findByPlaceholderText(messages['collections.namePlaceholder']);
  fireEvent.change(name, { target: { value: 'Unsaved title' } });
  title = 'Refreshed member';
  const before = requests.length;
  refresh();
  await screen.findByText('Refreshed member');
  expect((name as HTMLInputElement).value).toBe('Unsaved title');
  expect(requests.slice(before).filter(url => url.includes('/collections/3/series'))).toHaveLength(1);
});
