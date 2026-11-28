/**
 * @vitest-environment jsdom
 *
 * 守系列详情页的 ComicInfo 写回：确认后才发请求，整系列写回按服务端的计数提示，单本写回与失败各有提示。
 * 判据渲染真的页面与真的 AuthProvider，只替掉 HTTP。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { apiClient } from '../../api/client';
import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import type { SeriesContextResponse } from './types';
import SeriesDetailPage from './index';

const CONTEXT: SeriesContextResponse = {
  series: { id: 1, name: '测试系列', library_id: 1, path: '/lib/1', book_count: 1, locked_fields: { String: '', Valid: false } },
  books: [{ id: 11, name: '书11', library_id: 1, volume: '', page_count: 10, last_read_page: { Valid: false, Int64: 0 } }],
  tags: [],
  authors: [],
  links: [],
};

const ADMIN = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf',
  user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
};

// 鉴权探测与刮削源迁到 fetch 之前仍走 axios：两边都桩同样的应答。
async function renderPage(): Promise<FetchStub> {
  vi.spyOn(apiClient, 'get').mockImplementation(((url: string) =>
    Promise.resolve({ data: url.startsWith('/api/auth/status') ? ADMIN : [] })) as never);
  const stub = fetchStub()
    .on('GET', '/api/auth/status', ADMIN)
    .on('GET', '/api/metadata/providers', [])
    .on('GET', '/api/series/1/context', CONTEXT)
    .on('GET', '/api/series/1/franchise', []);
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
  await screen.findByRole('button', { name: zhCN['series.header.writeComicInfo'] });
  return stub;
}

// 书卡的更多操作是悬浮菜单，单本写回藏在里面。jsdom 不做布局，给浮层一个可见的锚点。
function openBookMenu() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 320, bottom: 300, width: 320, height: 300,
    toJSON: () => ({}),
  });
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
    unobserve() {}
  });
  fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

describe('系列详情的 ComicInfo 写回', () => {
  it('整系列写回在确认后发出，并按服务端的计数提示', async () => {
    const stub = await renderPage();
    stub.on('POST', '/api/series/1/comicinfo', { written: 3, skipped: 1, failed: 0 });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    fireEvent.click(screen.getByRole('button', { name: zhCN['series.header.writeComicInfo'] }));

    expect(await screen.findByText('写入完成：3 成功 · 1 跳过 · 0 失败')).toBeTruthy();
    expect(stub.requests('POST', '/api/series/1/comicinfo')).toHaveLength(1);
  });

  it('不确认就不写回', async () => {
    const stub = await renderPage();
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    fireEvent.click(screen.getByRole('button', { name: zhCN['series.header.writeComicInfo'] }));

    expect(stub.requests('POST', /comicinfo$/)).toHaveLength(0);
  });

  it('整系列写回被拒时提示服务端给的原因', async () => {
    const stub = await renderPage();
    stub.on('POST', '/api/series/1/comicinfo', jsonResponse({ error: '归档只读' }, { status: 500 }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    fireEvent.click(screen.getByRole('button', { name: zhCN['series.header.writeComicInfo'] }));

    expect(await screen.findByText('归档只读')).toBeTruthy();
  });

  it('单本写回打到这本书的端点并提示完成', async () => {
    const stub = await renderPage();
    stub.on('POST', '/api/books/11/comicinfo', {});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    openBookMenu();

    fireEvent.click(screen.getByRole('button', { name: zhCN['series.book.writeComicInfo'] }));

    expect(await screen.findByText(zhCN['series.book.writeComicInfoDone'])).toBeTruthy();
    expect(stub.requests('POST', '/api/books/11/comicinfo')).toHaveLength(1);
  });
});
