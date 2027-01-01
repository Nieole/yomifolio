/**
 * @vitest-environment jsdom
 *
 * 本文件守卫「系列页的书序与分卷就是服务端给的那一份」：阅读器的上一本/下一本与卷内列表按服务端
 * 的书序走，系列页自己再排一遍、再分一遍卷，两边就会对不上——点开一本读完翻到下一本时跳了顺序。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { fetchStub } from '../../test/fetchStub';
import { bookView, seriesContext, volumeSummary } from '../../test/fixtures';
import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import SeriesDetailPage from './index';

// 服务端的书序：卷按 2、10、12，卷内按话数（文件名 b 在 a 前），散书里 extra 按 title 排在第 3 话。
// 「第二巻」的一本卷名首尾带空格，服务端把它并进同一卷。
const SECOND_A = bookView(11, { name: 'b.cbz', title: '第1话', volume: ' 第二巻' });
const SECOND_B = bookView(12, { name: 'a.cbz', title: '第2话', volume: '第二巻' });
const TENTH = bookView(21, { name: 'c.cbz', volume: '第十巻' });
const TWELFTH = bookView(31, { name: 'd.cbz', volume: '第十二巻' });
const FIRST = bookView(41, { name: '第1话.cbz' });
const EXTRA = bookView(42, { name: 'extra.cbz', title: '第3话' });
const FIFTH = bookView(43, { name: '第5话.cbz' });

const CONTEXT = seriesContext(1, {
  books: [SECOND_A, SECOND_B, TENTH, TWELFTH, FIRST, EXTRA, FIFTH],
  volumes: [
    volumeSummary('第二巻', [SECOND_A, SECOND_B]),
    volumeSummary('第十巻', [TENTH]),
    volumeSummary('第十二巻', [TWELFTH]),
  ],
});

function mockApi() {
  fetchStub()
    .on('GET', '/api/auth/status', {
      setup_required: false,
      authenticated: true,
      csrf_token: 'csrf',
      user: { id: 1, username: 'reader', role: 'regular', display_name: 'reader', must_change_password: false },
    })
    .on('GET', '/api/metadata/providers', [])
    .on('GET', '/api/series/1/context', CONTEXT)
    .on('GET', '/api/series/1/franchise', []);
}

async function renderPage() {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/series/1']}>
          <AuthProvider>
            <Routes>
              <Route path="/series/:seriesId" element={<SeriesDetailPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
  await screen.findByText('第十二巻');
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

describe('系列页的书序与分卷', () => {
  it('卷按服务端的顺序排列，卷名只差首尾空格的书在同一卷', async () => {
    mockApi();
    await renderPage();

    const volumeNames = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent).filter((text) => text?.includes('巻'));
    expect(volumeNames).toEqual(['第二巻', '第十巻', '第十二巻']);
  });

  it('卷内与散书都按服务端的书序列出', async () => {
    // 展开全部卷，好让每本书都渲染出来。
    window.localStorage.setItem('series_open_volumes_1', JSON.stringify(['第二巻', '第十巻', '第十二巻']));
    mockApi();
    await renderPage();

    const readerLinks = screen
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
      .filter((href) => href?.startsWith('/reader/'));
    expect(readerLinks).toEqual(['/reader/11', '/reader/12', '/reader/21', '/reader/31', '/reader/41', '/reader/42', '/reader/43']);
    expect(screen.getByRole('link', { name: /第3话/ }).getAttribute('href')).toBe('/reader/42');
  });
});

it('混合目录按本计数，明确的分卷内容按话计数，保留原文件名', async () => {
  mockApi();
  await renderPage();
  expect(screen.getByText('7 本')).toBeTruthy();
  expect(screen.getByText('2 话')).toBeTruthy();
  expect(screen.getByText('extra.cbz')).toBeTruthy();
});

it('目录直接提供可分享的分卷地址', async () => {
  mockApi();
  await renderPage();
  expect(screen.getByRole('link', { name: '打开分卷 第二巻' }).getAttribute('href'))
    .toBe('/series/1?volume=' + encodeURIComponent('第二巻'));
});
