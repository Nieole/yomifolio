/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import Organize from '../pages/Organize';
import { fetchStub } from '../test/fetchStub';
import type { PropsWithChildren } from 'react';
class Source {
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
function wrapper({ children }: PropsWithChildren) { return <MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><ApplicationSessionProvider identity="1:regular" isAdmin={false}>{children}</ApplicationSessionProvider></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>; }
function refresh() { act(() => Source.current.onmessage?.({ data: 'refresh:{}' })); }
const report = (seriesName: string) => ({
  summary: [{ type: 'empty_pages', severity: 'error', count: 1 }],
  issues: [{ type: 'empty_pages', severity: 'error', series_id: 1, series_name: seriesName }],
  limit: 80,
});

it('目录刷新时重取健康报告', async () => {
  vi.stubGlobal('EventSource', Source);
  let seriesName = '扫描前的问题系列';
  const stub = fetchStub()
    .on('GET', '/api/auth/status', { authenticated: true, setup_required: false, user: { id: 1, role: 'regular' } })
    .on('GET', '/api/libraries', [])
    .on('GET', '/api/health/report', () => report(seriesName));
  render(<Organize />, { wrapper });
  await screen.findAllByText('扫描前的问题系列');
  const before = stub.requests('GET', '/api/health/report').length;

  seriesName = '扫描后的问题系列';
  refresh();

  expect((await screen.findAllByText('扫描后的问题系列')).length).toBeGreaterThan(0);
  expect(screen.queryByText('扫描前的问题系列')).toBeNull();
  expect(stub.requests('GET', '/api/health/report').length - before).toBe(1);
});
