// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { fetchStub } from '../test/fetchStub';
import ReadingLists from './ReadingLists';

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: false }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('defers member covers until they scroll near the viewport', async () => {
  fetchStub()
    .on('GET', '/api/reading-lists/', [{ id: 1, name: '清单甲', description: '', item_count: 1 }])
    .on('GET', '/api/reading-lists/1/items', [{
      id: 1, reading_list_id: 1, series_id: 10, series_name: '甲的系列', series_title: '', book_count: 1,
      cover_path: 'series-10.jpg', next_book_id: 0, note: '', read_books: 0, completed_books: 0, total_books: 1,
    }]);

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
