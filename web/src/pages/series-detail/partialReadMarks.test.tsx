/**
 * @vitest-environment jsdom
 *
 * 本文件守卫「标记已读只写进去一部分时，页面如实显示哪些书已经标好」：后端分批提交，后面的批次失败时
 * 答 500 `read_marks_incomplete`，详情列出已经写进去的书。页面要按这份详情重新读一遍系列，标好的书显示
 * 为已读、没标上的仍是未读，并提示这次没有全部完成，而不是笼统地说失败、让用户以为一本也没标上。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { fetchStub, jsonResponse } from '../../test/fetchStub';
import { bookView, seriesContext } from '../../test/fixtures';
import { refusal } from '../../test/libraryFixtures';
import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import SeriesDetailPage from './index';

const UNREAD = seriesContext(1, { series: { name: '测试系列' }, books: [bookView(11), bookView(12)] });
// 后端只写进了 11 号书：重读系列时它已读完，12 号书仍是未读。
const PARTLY_READ = seriesContext(1, { series: { name: '测试系列' }, books: [bookView(11, { is_read: true, last_read_page: 10 }), bookView(12)] });

function mockApi() {
  const reader = {
    setup_required: false,
    authenticated: true,
    csrf_token: 'csrf',
    user: { id: 2, username: 'reader', role: 'regular', display_name: 'reader', must_change_password: false },
  };
  let marked = false;
  const stub = fetchStub()
    .on('GET', '/api/auth/status', reader)
    .on('GET', '/api/metadata/providers', [])
    .on('GET', '/api/series/1/context', () => (marked ? PARTLY_READ : UNREAD))
    .on('GET', '/api/series/1/franchise', [])
    .on('POST', '/api/books/bulk-progress', () => {
      marked = true;
      return jsonResponse(refusal('read_marks_incomplete', '标记阅读状态没有全部完成：列出的书已经标好，其余的请重试。', { committed_book_ids: [11] }), { status: 500 });
    });
  return () => stub.requests('POST', '/api/books/bulk-progress').map((req) => req.body);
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
  await screen.findByText('进入批量选择');
}

function bookCard(name: string) {
  return screen.getByRole('link', { name: new RegExp(name) });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

describe('标记已读只写进去一部分', () => {
  it('写进去的书显示为已读，其余仍是未读，并提示没有全部完成', async () => {
    const marks = mockApi();
    await renderPage();

    fireEvent.click(screen.getByRole('button', { name: '进入批量选择' }));
    fireEvent.click(bookCard('书11'));
    fireEvent.click(bookCard('书12'));
    fireEvent.click(screen.getByRole('button', { name: '标为已读' }));

    await waitFor(() => expect(marks()).toHaveLength(1));
    expect(marks()[0]).toMatchObject({ book_ids: [11, 12], is_read: true });
    expect(await screen.findByText('批量更新进度成功 / 操作失败')).toBeTruthy();
    await waitFor(() => expect(within(bookCard('书11')).getByTitle('标记为未读')).toBeTruthy());
    expect(within(bookCard('书12')).getByTitle('快速标记为已读')).toBeTruthy();
  });
});
