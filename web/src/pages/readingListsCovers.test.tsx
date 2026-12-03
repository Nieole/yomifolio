// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { fetchStub } from '../test/fetchStub';
import { readingList, readingListItem } from '../test/fixtures';
import ReadingLists from './ReadingLists';

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: false }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('defers member covers until they scroll near the viewport', async () => {
  fetchStub()
    .on('GET', '/api/reading-lists/', [readingList(1, { name: '清单甲' })])
    .on('GET', '/api/reading-lists/1/items', [readingListItem(1, 10, { series_name: '甲的系列', cover_path: 'series-10.jpg' })]);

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
