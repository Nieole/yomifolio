/**
 * @vitest-environment jsdom
 *
 * 守系列详情页管理员「自定义调序」弹窗：始终以服务端规范书序为初始列表，
 * 支持分卷切换、移位/跳转/拖拽、按自动规则重置、取消不写以及保存刷新与失败保草稿。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AuthProvider, useAuth } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import type { BookView, SeriesBookSortMode, SeriesContextResponse } from '../../api/generated';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { bookView, seriesContext, volumeSummary } from '../../test/fixtures';
import SeriesDetailPage from './index';

function AuthProbe() {
  const { loading, isAdmin } = useAuth();
  return <span data-testid="auth-probe">{loading ? '加载中' : isAdmin ? '管理员' : '普通用户'}</span>;
}

const BOOK_1 = bookView(101, { name: '第1局.cbz', title: '第1局', file_modified_at: '2026-04-01T00:00:00Z' });
const BOOK_2 = bookView(102, { name: '第2局.cbz', title: '第2局', file_modified_at: '2026-04-02T00:00:00Z' });
const BOOK_3 = bookView(103, { name: '第3局.cbz', title: '第3局', file_modified_at: '2026-04-03T00:00:00Z' });
const BOOK_4 = bookView(104, { name: '第4局.cbz', title: '第4局', file_modified_at: '2026-04-04T00:00:00Z' });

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

function mockBaseApi(getContext: () => SeriesContextResponse): FetchStub {
  return fetchStub()
    .on('GET', '/api/auth/status', {
      setup_required: false,
      authenticated: true,
      csrf_token: 'csrf',
      user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
    })
    .on('GET', '/api/metadata/providers', [])
    .on('GET', '/api/identification/series/1', { series_id: 1, library_id: 1, status: 'unprocessed', conclusions: [], excluded_candidates: [] })
    .on('GET', '/api/series/1/context', () => getContext())
    .on('GET', '/api/series/1/franchise', []);
}

async function renderAdminSeriesPage(initialEntry: string) {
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
  await screen.findByText('管理员');
  await screen.findByText('进入批量选择');
}

function openManualModal() {
  fireEvent.click(screen.getByRole('button', { name: '书序设置' }));
  fireEvent.click(screen.getByRole('button', { name: /自定义调序/ }));
}

function modalRowTitles(dialog: HTMLElement): string[] {
  return within(dialog)
    .getAllByTestId('manual-order-row')
    .map((row) => within(row).getByTestId('manual-order-title').textContent ?? '');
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

describe('系列详情页「自定义调序」弹窗', () => {
  it('不受本地浏览排序影响，支持移位按钮、输入目标位次直达、原生拖拽，取消不发请求', async () => {
    setupPopoverMocks();
    const stub = mockBaseApi(() =>
      seriesContext(1, {
        series: { name: '测试系列', book_sort_mode: 'auto' },
        books: [BOOK_1, BOOK_2, BOOK_3, BOOK_4],
      }),
    );

    await renderAdminSeriesPage('/series/1');

    // 先将本地浏览排序切为倒序：页面卡片变为 4 -> 3 -> 2 -> 1
    fireEvent.click(screen.getByRole('button', { name: '切换为倒序' }));
    expect(bookCardHrefs()).toEqual(['/reader/104', '/reader/103', '/reader/102', '/reader/101']);

    // 打开自定义调序弹窗：初始顺序必须是服务端当前规范书序 1 -> 2 -> 3 -> 4
    openManualModal();
    const dialog = screen.getByRole('dialog');
    expect(modalRowTitles(dialog)).toEqual(['第1局', '第2局', '第3局', '第4局']);

    // 上移/下移/置顶/置底按钮
    const rows = () => within(dialog).getAllByTestId('manual-order-row');
    fireEvent.click(within(rows()[0]).getByRole('button', { name: /下移/ }));
    expect(modalRowTitles(dialog)).toEqual(['第2局', '第1局', '第3局', '第4局']);

    fireEvent.click(within(rows()[3]).getByRole('button', { name: /置顶/ }));
    expect(modalRowTitles(dialog)).toEqual(['第4局', '第2局', '第1局', '第3局']);

    fireEvent.click(within(rows()[0]).getByRole('button', { name: /置底/ }));
    expect(modalRowTitles(dialog)).toEqual(['第2局', '第1局', '第3局', '第4局']);

    fireEvent.click(within(rows()[2]).getByRole('button', { name: /上移/ }));
    expect(modalRowTitles(dialog)).toEqual(['第2局', '第3局', '第1局', '第4局']);

    // 输入目标位次直接跳转：将第 1 位（第2局）直接移至第 4 位
    const jumpInput = within(rows()[0]).getByRole('textbox', { name: /目标位次/ });
    fireEvent.change(jumpInput, { target: { value: '4' } });
    fireEvent.keyDown(jumpInput, { key: 'Enter' });
    expect(modalRowTitles(dialog)).toEqual(['第3局', '第1局', '第4局', '第2局']);

    // 原生 HTML5 拖拽：将第 3 位（第4局）拖到第 1 位
    const currentRows = rows();
    fireEvent.dragStart(currentRows[2], { dataTransfer: { effectAllowed: 'move', setData: () => {} } });
    fireEvent.dragOver(currentRows[0]);
    fireEvent.drop(currentRows[0]);
    fireEvent.dragEnd(currentRows[2]);
    expect(modalRowTitles(dialog)).toEqual(['第4局', '第3局', '第1局', '第2局']);

    // 在跳转输入框上触发 dragStart 应被阻止，不会劫持文本选择或改写顺序
    const updatedRows = rows();
    const firstJumpInput = within(updatedRows[0]).getByRole('textbox', { name: /目标位次/ });
    const dragNotCancelled = fireEvent.dragStart(firstJumpInput, {
      dataTransfer: { effectAllowed: 'move', setData: () => {} },
    });
    expect(dragNotCancelled).toBe(false);
    fireEvent.dragOver(updatedRows[3]);
    fireEvent.drop(updatedRows[3]);
    expect(modalRowTitles(dialog)).toEqual(['第4局', '第3局', '第1局', '第2局']);

    // 点击取消：关闭弹窗，不发出任何写请求
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(document.querySelector('dialog[open]')).toBeNull();
    const writeCalls = stub.calls.filter((c) => c.method === 'PUT' || c.method === 'POST');
    expect(writeCalls).toHaveLength(0);
  });

  it('保存自定义书序后提交 PUT 请求、关闭弹窗、刷新系列上下文与模式徽章', async () => {
    setupPopoverMocks();
    let mode: SeriesBookSortMode = 'auto';
    let currentBooks: BookView[] = [BOOK_1, BOOK_2, BOOK_3];
    const byId = new Map<number, BookView>([
      [BOOK_1.id, BOOK_1],
      [BOOK_2.id, BOOK_2],
      [BOOK_3.id, BOOK_3],
    ]);

    const stub = mockBaseApi(() =>
      seriesContext(1, {
        series: { name: '测试系列', book_sort_mode: mode },
        books: currentBooks,
      }),
    );
    stub.on('PUT', '/api/series/1/book-order/manual', ({ body }) => {
      const parsed = body as { volume: string; book_ids: number[] };
      mode = 'manual';
      currentBooks = parsed.book_ids.map((id) => byId.get(id)!);
      return { series_id: 1, book_sort_mode: 'manual' };
    });

    await renderAdminSeriesPage('/series/1');
    expect(bookCardHrefs()).toEqual(['/reader/101', '/reader/102', '/reader/103']);

    openManualModal();
    const dialog = screen.getByRole('dialog');
    const rows = within(dialog).getAllByTestId('manual-order-row');
    fireEvent.click(within(rows[2]).getByRole('button', { name: /置顶/ }));
    expect(modalRowTitles(dialog)).toEqual(['第3局', '第1局', '第2局']);

    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(document.querySelector('dialog[open]')).toBeNull();
    });
    await waitFor(() => {
      expect(bookCardHrefs()).toEqual(['/reader/103', '/reader/101', '/reader/102']);
    });
    expect(screen.getByTestId('series-book-order-badge').textContent).toBe('自定义书序');

    const putCalls = stub.calls.filter((c) => c.method === 'PUT' && c.path === '/api/series/1/book-order/manual');
    expect(putCalls).toHaveLength(1);
    expect(putCalls[0].body).toEqual({ volume: '', book_ids: [103, 101, 102] });
  });

  it('保存失败时通过 Toast 展示后端错误并保留弹窗与当前草稿', async () => {
    setupPopoverMocks();
    const stub = mockBaseApi(() =>
      seriesContext(1, {
        series: { name: '测试系列', book_sort_mode: 'auto' },
        books: [BOOK_1, BOOK_2, BOOK_3],
      }),
    );
    stub.on(
      'PUT',
      '/api/series/1/book-order/manual',
      jsonResponse(
        {
          code: 'manual_order_volume_mismatch',
          error: '提交的书序包含不属于当前分卷的书籍。',
        },
        { status: 400 },
      ),
    );

    await renderAdminSeriesPage('/series/1');
    openManualModal();
    const dialog = screen.getByRole('dialog');
    const rows = within(dialog).getAllByTestId('manual-order-row');
    fireEvent.click(within(rows[2]).getByRole('button', { name: /置顶/ }));
    expect(modalRowTitles(dialog)).toEqual(['第3局', '第1局', '第2局']);

    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));

    expect(await screen.findByText('提交的书序包含不属于当前分卷的书籍。')).toBeTruthy();
    // 弹窗保持打开，且用户草稿未丢失
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(modalRowTitles(dialog)).toEqual(['第3局', '第1局', '第2局']);
  });

  it('多卷系列支持分卷切换（单卷视图默认选中当前分卷）以及按自动规则重置', async () => {
    setupPopoverMocks();
    const v1a = bookView(201, { name: '01.cbz', title: '卷1-话1', volume: '第1卷' });
    const v1b = bookView(202, { name: '02.cbz', title: '卷1-话2', volume: '第1卷' });
    const v2a = bookView(301, { name: '01.cbz', title: '卷2-话1', volume: '第2卷' });
    const v2b = bookView(302, { name: '02.cbz', title: '卷2-话2', volume: '第2卷' });
    const extra1 = bookView(401, { name: '番外.cbz', title: '独立番外', volume: '' });

    let mode: SeriesBookSortMode = 'manual';
    let v1Order: BookView[] = [v1b, v1a];
    let v2Order: BookView[] = [v2b, v2a];

    const stub = mockBaseApi(() =>
      seriesContext(1, {
        series: { name: '多卷系列', book_sort_mode: mode },
        books: [...v1Order, ...v2Order, extra1],
        volumes: [volumeSummary('第1卷', v1Order), volumeSummary('第2卷', v2Order)],
      }),
    );
    stub.on('POST', '/api/series/1/book-order/reset', () => {
      mode = 'auto';
      v1Order = [v1a, v1b];
      v2Order = [v2a, v2b];
      return { series_id: 1, book_sort_mode: 'auto' };
    });

    // 在第2卷单卷视图中打开弹窗：默认选中第2卷
    await renderAdminSeriesPage('/series/1?volume=%E7%AC%AC2%E5%8D%B7');
    openManualModal();
    const dialog = screen.getByRole('dialog');

    const scopeSelect = within(dialog).getByRole('combobox', { name: '编辑分卷' }) as HTMLSelectElement;
    expect(scopeSelect.value).toBe('第2卷');
    expect(modalRowTitles(dialog)).toEqual(['卷2-话2', '卷2-话1']);

    // 切换分卷到第1卷与独立区
    fireEvent.change(scopeSelect, { target: { value: '第1卷' } });
    expect(modalRowTitles(dialog)).toEqual(['卷1-话2', '卷1-话1']);
    fireEvent.change(scopeSelect, { target: { value: '' } });
    expect(modalRowTitles(dialog)).toEqual(['独立番外']);

    // 切回第2卷并点击「按自动规则重置」：全系列统一重置并回到自动规则
    fireEvent.change(scopeSelect, { target: { value: '第2卷' } });
    expect(modalRowTitles(dialog)).toEqual(['卷2-话2', '卷2-话1']);

    fireEvent.click(within(dialog).getByRole('button', { name: '按自动规则重置' }));

    await waitFor(() => {
      expect(modalRowTitles(dialog)).toEqual(['卷2-话1', '卷2-话2']);
    });
    expect(screen.queryByTestId('series-book-order-badge')).toBeNull();
    fireEvent.change(scopeSelect, { target: { value: '第1卷' } });
    expect(modalRowTitles(dialog)).toEqual(['卷1-话1', '卷1-话2']);

    const resetCalls = stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/series/1/book-order/reset');
    expect(resetCalls).toHaveLength(1);
    expect(resetCalls[0].body).toEqual({});
  });
});
