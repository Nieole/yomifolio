// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import ReadingLists from './ReadingLists';

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('../api/client', () => ({
  apiClient: { get: mocks.get, defaults: { headers: { common: {} as Record<string, string> } } },
  isCancel: () => false,
  getApiErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: false }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('defers member covers until they scroll near the viewport', async () => {
  mocks.get.mockImplementation((url: string) => {
    if (url === '/api/reading-lists/') return Promise.resolve({ data: [{ id: 1, name: '清单甲', description: '', item_count: 1 }] });
    if (url === '/api/reading-lists/1/items') {
      return Promise.resolve({ data: [{
        id: 1, reading_list_id: 1, series_id: 10, series_name: '甲的系列', series_title: '', book_count: 1,
        cover_path: 'series-10.jpg', next_book_id: 0, note: '', read_books: 0, completed_books: 0, total_books: 1,
      }] });
    }
    return Promise.resolve({ data: [] });
  });

  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>
          <ReadingLists />
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );

  const cover = await screen.findByRole('img', { name: '甲的系列' });
  expect(cover.getAttribute('src')).toBe('/api/thumbnails/series-10.jpg');
  expect(cover.getAttribute('loading')).toBe('lazy');
});
