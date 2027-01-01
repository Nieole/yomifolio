/**
 * @vitest-environment jsdom
 *
 * 守合集页「后端会拒的动作不摆给普通用户」：合集与智能书架是站点级数据（表里没有 user_id），
 * 新建、改名、删除、固化快照与成员增删在后端一律要管理员。浏览是读操作，普通用户要原样保留
 * （反向判据），管理员那侧也必须一切照旧。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';

import { AuthProvider, useAuth } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub } from '../../test/fetchStub';
import { seriesListItem, seriesPage, collectionSeriesItem, collectionView, franchiseState, smartCollectionPage, smartCollectionView, smartFilter } from '../../test/fixtures';
import Collections from './index';

const MANUAL_VIEW = collectionView(3, { name: '手工精选', series_count: 1 });
const SMART_VIEW = smartCollectionView(smartFilter(7, { name: '高分书架' }), { series_count: 0 });

// 探针消费真的 useAuth，把「鉴权已落地」变成一条可等待的判据：普通用户那侧全是「找不到」，
// 不等这一步的话，鉴权还没回来时用例就跑完了，任何实现都能通过。
function AuthProbe() {
  const { loading, isAdmin } = useAuth();
  return <span>{loading ? '加载中' : isAdmin ? '管理员' : '普通用户'}</span>;
}

async function renderPage(role: 'admin' | 'regular') {
  const status = {
    setup_required: false,
    authenticated: true,
    csrf_token: 'csrf',
    user: { id: 1, username: role, role, display_name: role, must_change_password: false },
  };
  fetchStub()
    .on('GET', '/api/auth/status', status)
    .on('GET', '/api/collection-views', [MANUAL_VIEW, SMART_VIEW])
    .on('GET', '/api/collection-views/smart/7/series', smartCollectionPage(smartFilter(7, { name: '高分书架' }), []))
    .on('GET', '/api/series/search', seriesPage([seriesListItem(42, { name: '跨库推荐', is_favorite: true })]))
    .on('GET', '/api/collections/3/series', [collectionSeriesItem(201, { series_name: '手工系列 甲' })])
    .on('GET', '/api/franchise-state', franchiseState());
  render(
    <BrowserRouter>
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
        <AuthProvider>
          <AuthProbe />
          <Collections />
        </AuthProvider>
      </LocaleProvider>
    </BrowserRouter>,
  );
  await screen.findByText(role === 'admin' ? '管理员' : '普通用户');
  await screen.findByText('高分书架');
}

// 左栏里某个合集所在的那一行，好把「有没有删除按钮」问到具体一行头上。
function listRow(name: string): HTMLElement {
  const rows = screen
    .getAllByText(name)
    .map((node) => node.closest('div.group'))
    .filter((node): node is HTMLElement => node !== null);
  if (rows.length !== 1) throw new Error(`左栏应恰好有一行 ${name}，实得 ${rows.length}`);
  return rows[0];
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('合集页的管理员动作', () => {
  it('普通用户看得到合集，但没有新建与删除入口', async () => {
    await renderPage('regular');

    expect(screen.queryByRole('button', { name: '新建合集' })).toBeNull();
    expect(within(listRow('手工精选')).queryByRole('button', { name: '删除' })).toBeNull();
    expect(within(listRow('高分书架')).queryByRole('button', { name: '删除' })).toBeNull();
    // 反向判据：两个合集本身照旧列得出来，页面不是一屏空白。
    expect(screen.getByText('高分书架')).toBeTruthy();
  });

  it('普通用户进合集后看得到成员，但没有改名、快照与移除成员', async () => {
    await renderPage('regular');
    fireEvent.click(within(listRow('手工精选')).getByText('手工精选'));

    expect(await screen.findByText('手工系列 甲')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '编辑' })).toBeNull();
    expect(screen.queryByRole('button', { name: '固化快照' })).toBeNull();
    expect(screen.queryByRole('button', { name: '移除' })).toBeNull();
  });

  it('管理员一切照旧：新建、删除、改名与移除成员都在', async () => {
    await renderPage('admin');

    expect(screen.getByRole('button', { name: '新建合集' })).toBeTruthy();
    expect(within(listRow('手工精选')).getByRole('button', { name: '删除' })).toBeTruthy();
    expect(within(listRow('高分书架')).getByRole('button', { name: '删除' })).toBeTruthy();

    fireEvent.click(within(listRow('手工精选')).getByText('手工精选'));
    expect(await screen.findByText('手工系列 甲')).toBeTruthy();
    expect(screen.getByRole('button', { name: '编辑' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '移除' })).toBeTruthy();
  });
});

it('读者能区分精选、人工合集与智能书架，切换时不残留其他分类的成员', async () => {
  await renderPage('regular');
  fireEvent.click(screen.getByText('手工精选'));
  await screen.findByText('手工系列 甲');
  fireEvent.click(screen.getByRole('button', { name: '精选' }));
  await screen.findByText('跨库推荐');
  expect((screen.getByRole('link', { name: '跨库推荐' })).getAttribute('href')).toBe('/series/42');
  expect(screen.queryByText('手工系列 甲')).toBeNull();
  expect(screen.queryByRole('button', { name: '移出精选' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /智能书架/ }));
  expect(screen.queryByText('跨库推荐')).toBeNull();
  expect(screen.getByText('高分书架')).toBeTruthy();
  expect(screen.queryByText('手工精选')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /人工合集/ }));
  expect(screen.getByText('手工精选')).toBeTruthy();
  expect(screen.queryByText('高分书架')).toBeNull();
});

it('从资料库的智能书架入口只看到智能书架', async () => {
  window.history.replaceState(null, '', '/collections?tab=smart');
  try {
    await renderPage('regular');
    expect(screen.queryByText('手工精选')).toBeNull();
    expect(screen.getByRole('button', { name: /^智能书架/ }).getAttribute('aria-pressed')).toBe('true');
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

it('智能书架空结果不引导读者手工添加', async () => {
  await renderPage('regular');
  fireEvent.click(screen.getByText('高分书架'));
  await screen.findByText('暂无符合书架规则的系列');
  expect(screen.queryByText(zhCN['collections.noSeriesHint'])).toBeNull();
});
