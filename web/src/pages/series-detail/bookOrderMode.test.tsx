/**
 * @vitest-environment jsdom
 *
 * 守系列详情页管理员的「系列书序」策略切换：普通用户不可见，管理员可切换策略并刷新上下文、
 * 展示非 auto 模式徽章，失败时通过 Toast 提示后端双语错误。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AuthProvider, useAuth } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import type { SeriesBookSortMode, SeriesContextResponse } from '../../api/generated';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { bookView, seriesContext, volumeSummary } from '../../test/fixtures';
import SeriesDetailPage from './index';

function AuthProbe() {
  const { loading, isAdmin } = useAuth();
  return <span data-testid="auth-probe">{loading ? '加载中' : isAdmin ? '管理员' : '普通用户'}</span>;
}

const BOOK_CH4 = bookView(101, { name: '第4局 愚弄.cbz', title: '第4局 愚弄', file_modified_at: '2026-04-02T00:00:00Z' });
const BOOK_CH160 = bookView(102, { name: '第160局 5决.cbz', title: '第160局 5决', file_modified_at: '2026-04-01T00:00:00Z' });
const BOOK_ALPHA = bookView(103, { name: 'aaa 第999局.cbz', title: 'aaa 第999局', file_modified_at: '2026-04-03T00:00:00Z' });

function makeContext(mode: SeriesBookSortMode): SeriesContextResponse {
  const booksByMode: Record<SeriesBookSortMode, typeof BOOK_CH4[]> = {
    auto: [BOOK_CH4, BOOK_CH160, BOOK_ALPHA],
    natural: [BOOK_ALPHA, BOOK_CH4, BOOK_CH160],
    modified_at: [BOOK_CH160, BOOK_CH4, BOOK_ALPHA],
    manual: [BOOK_CH160, BOOK_ALPHA, BOOK_CH4],
  };
  return seriesContext(1, {
    series: { name: '测试系列', book_sort_mode: mode },
    books: booksByMode[mode],
  });
}

function setupPopoverMocks() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 320, bottom: 300, width: 320, height: 300,
    toJSON: () => ({}),
  });
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
    unobserve() {}
  });
}

function mockBaseApi(role: 'admin' | 'regular', getContext: () => SeriesContextResponse): FetchStub {
  return fetchStub()
    .on('GET', '/api/auth/status', {
      setup_required: false,
      authenticated: true,
      csrf_token: 'csrf',
      user: { id: 1, username: role, role, display_name: role, must_change_password: false },
    })
    .on('GET', '/api/metadata/providers', [])
    .on('GET', '/api/identification/series/1', { series_id: 1, library_id: 1, status: 'unprocessed', conclusions: [], excluded_candidates: [] })
    .on('GET', '/api/series/1/context', () => getContext())
    .on('GET', '/api/series/1/franchise', []);
}

async function renderSeriesPage(initialEntry: string, role: 'admin' | 'regular') {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <AuthProvider>
            <AuthProbe />
            <Routes>
              <Route path="/series/:seriesId" element={<SeriesDetailPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
  await screen.findByText(role === 'admin' ? '管理员' : '普通用户');
  await screen.findByText('进入批量选择');
}

function bookCardHrefs(): string[] {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="/reader/"]'))
    .map((link) => link.getAttribute('href'))
    .filter((href): href is string => Boolean(href));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

describe('系列详情页管理员「书序设置」', () => {
  it('普通读者不可见书序设置入口与模式徽章，仅保留浏览排序', async () => {
    mockBaseApi('regular', () => makeContext('natural'));
    await renderSeriesPage('/series/1', 'regular');

    expect(screen.getByRole('combobox', { name: '浏览排序' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '书序设置' })).toBeNull();
    expect(screen.queryByTestId('series-book-order-badge')).toBeNull();
  });

  it('管理员切换系列书序策略（含切回自定义书序）后立即刷新上下文、更新页面书序与模式徽章', async () => {
    setupPopoverMocks();
    let currentMode: SeriesBookSortMode = 'auto';
    const stub = mockBaseApi('admin', () => makeContext(currentMode));
    stub.on('PUT', '/api/series/1/book-order/mode', ({ body }) => {
      const parsed = body as { mode: SeriesBookSortMode };
      currentMode = parsed.mode;
      return { series_id: 1, book_sort_mode: currentMode };
    });

    await renderSeriesPage('/series/1', 'admin');

    // 默认 auto 模式：不显示非默认模式徽章
    expect(screen.queryByTestId('series-book-order-badge')).toBeNull();
    expect(bookCardHrefs()).toEqual(['/reader/101', '/reader/102', '/reader/103']);

    // 打开「书序设置」菜单：应包含四种书序策略与「自定义调序」弹窗入口
    fireEvent.click(screen.getByRole('button', { name: '书序设置' }));
    expect(screen.getByRole('button', { name: /智能书序/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /文件名自然序/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /文件修改时间/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /自定义书序/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /自定义调序/ })).toBeTruthy();

    // 切换为「文件名自然序」
    fireEvent.click(screen.getByRole('button', { name: /文件名自然序/ }));
    await waitFor(() => {
      expect(bookCardHrefs()).toEqual(['/reader/103', '/reader/101', '/reader/102']);
    });
    expect(screen.getByTestId('series-book-order-badge').textContent).toBe('文件名自然序');

    // 校验发出的 PUT 请求体
    const putCalls = () => stub.calls.filter((c) => c.method === 'PUT' && c.path === '/api/series/1/book-order/mode');
    expect(putCalls()).toHaveLength(1);
    expect(putCalls()[0].body).toEqual({ mode: 'natural' });

    // 切换为「文件修改时间」
    fireEvent.click(screen.getByRole('button', { name: '书序设置' }));
    fireEvent.click(screen.getByRole('button', { name: /文件修改时间/ }));
    await waitFor(() => {
      expect(bookCardHrefs()).toEqual(['/reader/102', '/reader/101', '/reader/103']);
    });
    expect(screen.getByTestId('series-book-order-badge').textContent).toBe('修改时间序');

    // 切回「智能书序」：徽章消失、书序还原
    fireEvent.click(screen.getByRole('button', { name: '书序设置' }));
    fireEvent.click(screen.getByRole('button', { name: /智能书序/ }));
    await waitFor(() => {
      expect(bookCardHrefs()).toEqual(['/reader/101', '/reader/102', '/reader/103']);
    });
    expect(screen.queryByTestId('series-book-order-badge')).toBeNull();

    // 从「智能书序」直接切回「自定义书序」：发送 mode='manual' 恢复已保留的手工书序，不打开调序弹窗
    fireEvent.click(screen.getByRole('button', { name: '书序设置' }));
    fireEvent.click(screen.getByRole('button', { name: /自定义书序/ }));
    await waitFor(() => {
      expect(bookCardHrefs()).toEqual(['/reader/102', '/reader/103', '/reader/101']);
    });
    expect(screen.getByTestId('series-book-order-badge').textContent).toBe('自定义书序');
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(putCalls().at(-1)?.body).toEqual({ mode: 'manual' });
  });

  it('在多卷总览视图与单卷视图中管理员均可见书序设置入口与自定义书序徽章', async () => {
    const vol1Book = bookView(201, { name: '01.cbz', volume: '第1卷' });
    const multiContext = seriesContext(1, {
      series: { name: '多卷系列', book_sort_mode: 'manual' },
      books: [vol1Book],
      volumes: [volumeSummary('第1卷', [vol1Book])],
    });
    mockBaseApi('admin', () => multiContext);

    await renderSeriesPage('/series/1', 'admin');
    expect(screen.getByRole('button', { name: '书序设置' })).toBeTruthy();
    expect(screen.getByTestId('series-book-order-badge').textContent).toBe('自定义书序');

    cleanup();
    mockBaseApi('admin', () => multiContext);
    await renderSeriesPage('/series/1?volume=%E7%AC%AC1%E5%8D%B7', 'admin');
    expect(screen.getByRole('button', { name: '书序设置' })).toBeTruthy();
    expect(screen.getByTestId('series-book-order-badge').textContent).toBe('自定义书序');
  });

  it('切换系列书序失败时通过 Toast 展示后端错误提示且保持原展示不变', async () => {
    setupPopoverMocks();
    const stub = mockBaseApi('admin', () => makeContext('auto'));
    stub.on(
      'PUT',
      '/api/series/1/book-order/mode',
      jsonResponse(
        {
          code: 'invalid_book_sort_mode',
          error: '不支持的系列书序模式，可选：智能书序、文件名自然序、文件修改时间、自定义书序。',
        },
        { status: 400 },
      ),
    );

    await renderSeriesPage('/series/1', 'admin');
    fireEvent.click(screen.getByRole('button', { name: '书序设置' }));
    fireEvent.click(screen.getByRole('button', { name: /文件名自然序/ }));

    expect(
      await screen.findByText('不支持的系列书序模式，可选：智能书序、文件名自然序、文件修改时间、自定义书序。'),
    ).toBeTruthy();
    expect(screen.queryByTestId('series-book-order-badge')).toBeNull();
    expect(bookCardHrefs()).toEqual(['/reader/101', '/reader/102', '/reader/103']);
  });
});
