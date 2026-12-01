/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import ReadingLists from '../pages/ReadingLists';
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
const item = (seriesName: string) => ({ id: 1, reading_list_id: 1, series_id: 10, series_name: seriesName, series_title: '', book_count: 1, cover_path: '', next_book_id: 0, note: '', read_books: 0, completed_books: 0, total_books: 1 });

it('目录刷新时重取阅读清单与选中清单的成员', async () => {
  vi.stubGlobal('EventSource', Source);
  let listName = '原来的清单';
  let seriesName = '原来的系列';
  const stub = fetchStub()
    .on('GET', '/api/auth/status', { authenticated: true, setup_required: false, user: { id: 1, role: 'regular' } })
    .on('GET', '/api/reading-lists/', () => [{ id: 1, name: listName, description: '', item_count: 1 }])
    .on('GET', '/api/reading-lists/1/items', () => [item(seriesName)]);
  render(<ReadingLists />, { wrapper });
  await screen.findByText('原来的系列');
  const before = stub.requests('GET', '/api/reading-lists/').length;

  listName = '改过名的清单';
  seriesName = '新加的系列';
  refresh();

  expect(await screen.findByText('新加的系列')).toBeTruthy();
  expect(screen.getAllByText('改过名的清单').length).toBeGreaterThan(0);
  expect(stub.requests('GET', '/api/reading-lists/').length - before).toBe(1);
});
