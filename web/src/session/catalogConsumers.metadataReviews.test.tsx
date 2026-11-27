/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../api/client';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import MetadataReviews from '../pages/MetadataReviews';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { useLibraryRefresh } from './ApplicationSessionProvider';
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
it('refreshes known committed review work even when a later operation fails', async () => {
  vi.stubGlobal('EventSource', Source);
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} });
  let applied = false;
  const item = (id: number) => ({ id, series_id: id, provider: 'anilist', library_id: 1, library_name: 'Library', series_name: `Review series ${id}`, fields: [{ id, field_name: 'title', current: 'old', proposed: 'new' }], confidence: 0.9, field_count: 1, locked_field_count: 0 });
  const status = { authenticated: true, setup_required: false, user: { id: 1, role: 'admin' } };
  // 状态探测归票 12：过渡期 apiClient 与 fetch 两边都桩，哪边先迁走都不红。
  apiClient.defaults.adapter = async config => {
    const data = config.url === '/api/auth/status' ? status : [];
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
  fetchStub()
    .on('GET', '/api/auth/status', status)
    .on('GET', '/api/metadata/reviews', () => ({ items: applied ? [item(2)] : [item(1), item(2)], total: applied ? 1 : 2, limit: 30, offset: 0 }))
    .on('POST', '/api/metadata/reviews/bulk-apply', () => {
      applied = true;
      return { applied: [1] };
    })
    .on('POST', '/api/metadata/reviews/bulk-reject', jsonResponse({ error: 'later write failed' }, { status: 500 }));
  function Projection() { return <output data-testid="catalog">{useLibraryRefresh()}</output>; }
  render(<><Projection /><MetadataReviews embedded /></>, { wrapper });
  await screen.findAllByText('Review series 1');
  fireEvent.click(screen.getAllByTitle(messages['reviewInbox.markApply'])[0]);
  fireEvent.click(screen.getAllByTitle(messages['reviewInbox.markReject'])[1]);
  fireEvent.click(screen.getByText(messages['reviewInbox.applyMarked']));
  await waitFor(() => expect(screen.getByTestId('catalog').textContent).not.toBe('0'));
  await waitFor(() => expect(screen.queryAllByText('Review series 1')).toHaveLength(0));
  expect(screen.getAllByText('Review series 2').length).toBeGreaterThan(0);
});
