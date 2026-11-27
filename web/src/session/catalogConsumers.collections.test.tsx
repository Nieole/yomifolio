/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../api/client';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import Collections from '../pages/collections';
import { fetchStub } from '../test/fetchStub';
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
  const status = { authenticated: true, setup_required: false, user: { id: 1, role: 'admin' } };
  // 状态探测归票 12：过渡期 apiClient 与 fetch 两边都桩，哪边先迁走都不红。
  apiClient.defaults.adapter = async config => {
    const data = config.url === '/api/auth/status' ? status : [];
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
  const stub = fetchStub()
    .on('GET', '/api/auth/status', status)
    .on('GET', '/api/collection-views', [{ view_id: 'collection:3', kind: 'collection', numeric_id: 3, name: 'Chosen collection', series_count: 1 }])
    .on('GET', '/api/collections/3/series', () => [{ series_id: 8, series_name: title, book_count: 2 }])
    .on('GET', '/api/franchise-state', { available: true, stale: false, status: 'current' });
  const memberRequests = () => stub.requests('GET', '/api/collections/3/series').length;
  render(<Collections />, { wrapper });
  fireEvent.click(await screen.findByText('Chosen collection'));
  await screen.findByText('Original member');
  fireEvent.click(await screen.findByText(messages['collections.create']));
  const name = await screen.findByPlaceholderText(messages['collections.namePlaceholder']);
  fireEvent.change(name, { target: { value: 'Unsaved title' } });
  title = 'Refreshed member';
  const before = memberRequests();
  refresh();
  await screen.findByText('Refreshed member');
  expect((name as HTMLInputElement).value).toBe('Unsaved title');
  expect(memberRequests() - before).toBe(1);
});
