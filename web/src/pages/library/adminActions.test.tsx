/**
 * @vitest-environment jsdom
 *
 * 守资料库页「后端会拒的动作不摆给普通用户」：精选写的是 series.is_favorite（站点级标记，不是
 * 每用户收藏），与重扫、刮削、批量编辑、加入合集、智能视图存删一样在后端都要管理员。批量标记
 * 已读/未读走每用户的进度端点，必须原样留着（反向判据），管理员那侧也必须一切照旧。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';

import type { BulkUpdateSeriesProgressRequest } from '../../api/generated';
import { fetchStub, jsonResponse, networkError } from '../../test/fetchStub';
import { AuthProvider, useAuth } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { seriesListItem, seriesPage, smartFilter } from '../../test/fixtures';
import { ApplicationSessionScope } from '../../session/ApplicationSessionProvider';
import LibraryPage from './index';

const CARD_SERIES = seriesListItem(1, { name: '测试系列', volume_count: 1, book_count: 1, total_pages: 10 });

// 探针消费真的 useAuth，把「鉴权已落地」变成一条可等待的判据：普通用户那侧全是「找不到」，
// 不等这一步的话，鉴权还没回来时用例就跑完了，任何实现都能通过。
function AuthProbe() {
  const { loading, isAdmin } = useAuth();
  return <span>{loading ? '加载中' : isAdmin ? '管理员' : '普通用户'}</span>;
}

async function renderPage(role: 'admin' | 'regular', unavailable = false) {
  vi.stubGlobal('EventSource', class { close() {} });
  const status = {
    setup_required: false,
    authenticated: true,
    csrf_token: 'csrf',
    user: { id: 1, username: role, role, display_name: role, must_change_password: false },
  };
  const page = seriesPage([CARD_SERIES]);
  const stub = fetchStub()
    .on('GET', /^\/api\//, [])
    .on('POST', /^\/api\//, {})
    .on('GET', '/api/auth/status', status)
    .on('GET', '/api/series/search', page)
    .on('GET', '/api/series/matching-ids', [1, 2, 3])
    .on('GET', '/api/collections/', [{ id: 7, name: '精选合集', series_count: 1 }])
    .on('POST', '/api/collections/7/selection', { added: 1, existing: 1, unavailable: 1 })
    .on('GET', '/api/libraries/1/smart-filters/', unavailable ? networkError() : [smartFilter(42, { name: '公开未读', readState: 'unread' })])
    .on('GET', '/api/series/1/continue', {
      next_unread_book_id: 101, last_read_book_id: null, last_read_at: null, last_read_page: null,
      total_books: 1, read_books: 0, read_pages: 0, total_pages: 10,
    });
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/library/1']}>
          <AuthProvider>
            <AuthProbe />
            <Routes>
              <Route path="/library/:libId" element={<ApplicationSessionScope><LibraryPage /></ApplicationSessionScope>} />
              <Route path="/reader/:bookId" element={<ReaderDestination />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
  await screen.findByText(role === 'admin' ? '管理员' : '普通用户');
  // 等系列列表落地按文本找：按角色找要给整页每个按钮算可访问名，机器一忙，单次落空的检查就能耗光
  // findBy 的期限。按钮的角色由 enterSelection 里的 getByRole 同步再认一次。
  await screen.findByText('批量操作');
  return stub;
}

// 底部选择栏在未进入批量模式时不渲染，先照用户的顺序把它唤出来。
function enterSelection() {
  fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
  fireEvent.click(screen.getByRole('button', { name: '全选本页' }));
}

function action(name: string) {
  return screen.queryByRole('button', { name });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

describe('资料库页的管理员动作', () => {
  it('普通用户从资料库更多选项进入该库的馆藏检查', async () => {
    await renderPage('regular');
    fireEvent.click(screen.getByText('资料库更多选项'));
    expect(screen.getByRole('link', { name: '馆藏检查' }).getAttribute('href')).toBe('/organize?library_id=1');
  });

  it('普通用户的卡片上没有刮削、重扫与精选', async () => {
    await renderPage('regular');

    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    expect(action('加入精选')).toBeNull();
    expect(action('搜索元数据')).toBeNull();
    expect(action('重新扫描该系列')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    // 反向判据：系列本身照旧列得出来，进得去。
    expect(screen.getByRole('link', { name: /测试系列/ })).toBeTruthy();
  });

  it('普通用户的批量操作栏只剩标记已读/未读', async () => {
    await renderPage('regular');
    enterSelection();

    expect(action('加入精选')).toBeNull();
    expect(action('移出精选')).toBeNull();
    expect(action('加入合集')).toBeNull();
    expect(action('批量编辑')).toBeNull();
    // 反向判据：阅读进度是每用户写操作，后端放行，界面也必须留着。
    expect(action('标记已读')).toBeTruthy();
    expect(action('标记未读')).toBeTruthy();
  });

  it('管理员一切照旧：卡片动作与整条批量操作栏都在', async () => {
    await renderPage('admin');

    fireEvent.click(screen.getByRole('button', { name: '加入精选' }));
    await screen.findByTitle('移出精选');
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    expect(screen.getByText('搜索元数据')).toBeTruthy();
    expect(action('重新扫描该系列')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));

    enterSelection();
    expect(action('加入精选')).toBeTruthy();
    expect(action('加入合集')).toBeTruthy();
    expect(action('批量编辑')).toBeTruthy();
    expect(action('标记已读')).toBeTruthy();
  });
});

it('复选框直接进入批量选择，封面和标题仍指向系列', async () => {
  await renderPage('regular');
  fireEvent.click(screen.getByRole('checkbox', { name: '选择 测试系列' }));
  expect(action('标记已读')).toBeTruthy();
  for (const name of ['封面', '测试系列']) {
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBe('/series/1');
  }
});

function ReaderDestination() {
  const { bookId } = useParams();
  return <p>Reading {bookId}</p>;
}

it('卡片阅读按钮直接打开当前读者应读的书', async () => {
  await renderPage('regular');
  fireEvent.click(screen.getByRole('button', { name: '阅读' }));
  await screen.findByText('Reading 101');
});

it('管理员保存智能书架前能看到公开范围、动态规则和合集入口', async () => {
  await renderPage('admin');
  fireEvent.click(screen.getByText(/^智能书架/));
  expect(screen.getByText(/所有读者.*自动更新.*各自/)).toBeTruthy();
  expect(screen.getByRole('link', { name: '合集 → 智能书架' }).getAttribute('href')).toBe('/collections?tab=smart');
  expect(action('保存书架')).toBeTruthy();
});

it('读者直接看到服务器的智能书架，已删除的本地缓存不能再套用', async () => {
  localStorage.setItem('lib_smart_filters_cache_1', JSON.stringify([{ id: '2', name: '已删除' }]));
  await renderPage('regular');
  fireEvent.click(await screen.findByText('公开未读'));
  expect(screen.queryByText("已删除")).toBeNull();
  await screen.findByText('已应用智能书架「公开未读」');
  fireEvent.click(screen.getByText(/^智能书架/));
  expect(action('保存书架')).toBeNull();
  expect(action('删除智能书架')).toBeNull();
});

it('读取智能书架失败时可重试，不能误报空书架', async () => {
  await renderPage('regular', true);
  fireEvent.click(screen.getByText(/^智能书架/));
  await screen.findByText('无法加载智能书架');
  expect(action('重试')).toBeTruthy();
  expect(screen.queryByText(zhCN['home.smartFilters.empty'])).toBeNull();
});

it('扩大到全部匹配后取消改条件保留选择，加入合集按实际结果计数', async () => {
  await renderPage('admin');
  enterSelection();
  fireEvent.click(screen.getByText(/选择全部匹配/));
  await screen.findByText('已选 3 项');
  vi.stubGlobal('confirm', () => false);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'abc' } });
  expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
  fireEvent.click(screen.getByText('加入合集'));
  fireEvent.click(await screen.findByText('精选合集'));
  await screen.findByText('已加入 1，已有 1，未处理 1');
  expect(screen.queryByText('取消选择')).toBeNull();
});

it.each([
  ['加入精选', '/api/series/bulk-update'],
  ['标记已读', '/api/series/bulk-progress'],
])('%s confirms frozen IDs and keeps failures only', async (label, path) => {
  const stub = await renderPage('admin');
  stub.on('POST', path, {
    updated: 1, committed_book_ids: [7], warnings: 0,
    selection: { succeeded: [1], failed: [2], skipped: [3], partial: [2] },
  });
  enterSelection();
  fireEvent.click(screen.getByText(/选择全部匹配/));
  await screen.findByText('已选 3 项');
  fireEvent.click(screen.getByRole('button', { name: label }));
  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('已选择 3 项');
  expect(dialog.textContent).toContain(label);
  fireEvent.keyDown(dialog, { key: 'Escape' });
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('已选 3 项')).toBeTruthy();
  expect(stub.requests('POST', path)).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: label }));
  fireEvent.click(screen.getByText('应用'));
  await screen.findByText('成功 1 · 失败 1 · 未处理 1');
  const result = within(screen.getByRole('dialog'));
  for (const detail of ['成功 #1', '失败 #2', '未处理 #3', '部分完成 #2']) result.getByText(detail);
  expect(stub.requests('POST', path)[0].body).toMatchObject({ library_id: 1, series_ids: [1, 2, 3] });
  expect(screen.getByRole('dialog').querySelectorAll('button')).toHaveLength(1);
  fireEvent.click(screen.getByText('关闭'));
  await screen.findByText('已选 1 项');

  stub.on('POST', path, {
    updated: 1, committed_book_ids: [8], warnings: 0,
    selection: { succeeded: [2], failed: [], skipped: [] },
  });
  fireEvent.click(screen.getByRole('button', { name: label }));
  fireEvent.click(screen.getByText('应用'));
  await screen.findByText('成功 1 · 失败 0 · 未处理 0');
  const [first, retry] = stub.requests('POST', path);
  expect(retry.body).toMatchObject({ library_id: 1, series_ids: [2] });
  if (path.endsWith('bulk-progress')) {
    const { operation_id, occurred_at } = first.body as BulkUpdateSeriesProgressRequest;
    expect(operation_id).toBeTruthy();
    expect(occurred_at).toBeTruthy();
    expect(retry.body).toMatchObject({ operation_id, occurred_at });
  }
});

it('reports a rejected read selection as entirely unprocessed', async () => {
  const stub = await renderPage('admin');
  stub.on('POST', '/api/series/bulk-progress', jsonResponse({ code: 'read_marks_over_limit', error: '请缩小选择范围' }, { status: 400 }));
  enterSelection();
  fireEvent.click(screen.getByText(/选择全部匹配/));
  await screen.findByText('已选 3 项');
  fireEvent.click(screen.getByText('标记已读'));
  fireEvent.click(screen.getByText('应用'));
  await screen.findByText('成功 0 · 失败 0 · 未处理 3');
  const dialog = within(screen.getByRole('dialog'));
  dialog.getByText('未处理 #1, #2, #3');
  dialog.getByText('请缩小选择范围');
  expect(dialog.queryByText(zhCN['bulkEdit.unknown'])).toBeNull();
});

it('keeps the outcome unknown when the progress response is lost', async () => {
  const stub = await renderPage('admin');
  stub.on('POST', '/api/series/bulk-progress', networkError());
  enterSelection();
  fireEvent.click(screen.getByText('标记未读'));
  fireEvent.click(screen.getByText('应用'));
  await screen.findByText(zhCN['bulkEdit.unknown']);
  expect(screen.queryByText(/成功 0 · 失败 0/)).toBeNull();
});
