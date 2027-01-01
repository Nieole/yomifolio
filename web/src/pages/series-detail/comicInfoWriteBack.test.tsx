/**
 * @vitest-environment jsdom
 *
 * 守系列详情页的 ComicInfo 写回：确认后才发请求，整系列写回在后台开跑并按服务端给的本数提示，单本写回与失败各有提示。
 * 判据渲染真的页面与真的 AuthProvider，只替掉 HTTP。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { bookView, seriesContext } from '../../test/fixtures';
import { refusal } from '../../test/libraryFixtures';
import SeriesDetailPage from './index';

const CONTEXT = seriesContext(1, { series: { name: '测试系列' }, books: [bookView(11, { name: '第一卷.cbz' })] });

const ADMIN = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf',
  user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
};

async function renderPage(context = CONTEXT): Promise<FetchStub> {
  const stub = fetchStub()
    .on('GET', '/api/auth/status', ADMIN)
    .on('GET', '/api/metadata/providers', [])
    .on('GET', '/api/identification/series/1', { series_id: 1, library_id: 1, status: 'unprocessed', conclusions: [], excluded_candidates: [] })
    .on('GET', '/api/series/1/context', context)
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
  fireEvent.click(await screen.findByRole('button', { name: '管理系列' }));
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
  it('空系列不打开无法执行的确认框', async () => {
    const stub = await renderPage(seriesContext(1));
    fireEvent.click(screen.getByRole('button', { name: zhCN['series.header.writeComicInfo'] }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stub.requests('POST', /comicinfo$/)).toHaveLength(0);
  });

  it('整系列写回在确认后发出，并提示后台开始写回几本', async () => {
    const stub = await renderPage();
    stub.on('POST', '/api/series/1/comicinfo', jsonResponse({ run_id: 9, task_key: 'write_comicinfo_series_1', total: 1 }, { status: 202 }));

    fireEvent.click(screen.getByRole('button', { name: zhCN['series.header.writeComicInfo'] }));

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '确认写入' }));
    expect(await screen.findByText('已在后台开始写回 1 本的 ComicInfo，进度见任务中心')).toBeTruthy();
    expect(stub.requests('POST', '/api/series/1/comicinfo')[0].body).toEqual({ targets: [{ id: 11, name: '第一卷.cbz', volume: '' }] });
  });

  it('不确认就不写回', async () => {
    const stub = await renderPage();

    fireEvent.click(screen.getByRole('button', { name: zhCN['series.header.writeComicInfo'] }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toMatch(/数据库.*模型.*ComicInfo.xml.*不可撤销/);
    expect(dialog.textContent).toContain('1 册');
    expect(dialog.textContent).toContain('第一卷.cbz');
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(await screen.findByText('已取消，未写入文件')).toBeTruthy();

    expect(stub.requests('POST', /comicinfo$/)).toHaveLength(0);
  });

  it('整系列写回被拒时提示服务端给的原因', async () => {
    const stub = await renderPage();
    stub.on('POST', '/api/series/1/comicinfo', jsonResponse(refusal('task_already_running', '同样的任务已在运行'), { status: 409 }));

    fireEvent.click(screen.getByRole('button', { name: zhCN['series.header.writeComicInfo'] }));

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '确认写入' }));
    expect(await screen.findByText('同样的任务已在运行')).toBeTruthy();
  });

  it('单本写回打到这本书的端点并提示完成', async () => {
    const stub = await renderPage();
    stub.on('POST', '/api/books/11/comicinfo', { book_id: 11 });

    openBookMenu();

    fireEvent.click(screen.getByRole('button', { name: zhCN['series.book.writeComicInfo'] }));

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '确认写入' }));
    expect(await screen.findByText(zhCN['series.book.writeComicInfoDone'])).toBeTruthy();
    expect(stub.requests('POST', '/api/books/11/comicinfo')).toHaveLength(1);
  });
});
