/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';
import { AuthProvider } from './auth/AuthProvider';
import { LocaleProvider } from './i18n/LocaleProvider';
import { ToastProvider } from './components/ToastProvider';
import { messages } from './i18n/locales/zh-CN';
import { fetchStub } from './test/fetchStub';
import { libraryView } from './test/libraryFixtures';
import { dashboardStats } from './test/fixtures';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

async function home(names: string[], role = 'regular') {
  vi.stubGlobal('EventSource', class { close() {} });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  const libraries = names.map((name, i) => libraryView({ id: i + 10, name }));
  fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/auth/status', {
      setup_required: false, authenticated: true, csrf_token: 'csrf',
      user: { id: 1, username: role, role, display_name: role, must_change_password: false },
    })
    .on('GET', '/api/libraries', libraries)
    .on('GET', '/api/stats/dashboard', dashboardStats({
      library_sizes: libraries.map(({ id, name }) => ({ library_id: id, library_name: name, total_size: 100 })),
    }));
  await act(async () => {
    render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider><MemoryRouter><AuthProvider><App /></AuthProvider></MemoryRouter></ToastProvider>
    </LocaleProvider>);
  });
  return within(screen.getByRole('main'));
}

it('读者首页仅通过库卡片进库，不展示存储诊断', async () => {
  const page = await home(['日漫', '日漫典藏版']);
  expect(await page.findByRole('heading', { name: '首页', level: 1 })).toBeTruthy();
  const links = page.getAllByRole('link', { name: '日漫典藏版' }).filter(link => !link.closest('aside'));
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/library/11']);
  expect(page.queryByText('资料库物理存储占用')).toBeNull();
  expect(page.queryByRole('button', { name: '添加新资料库' })).toBeNull();
});

it('查看全部和图例的更多打开完整列表，可展开并按长名称末尾查找、清除', async () => {
  const names = Array.from({ length: 24 }, (_, i) => '同前缀'.repeat(12) + (i + 1));
  const page = await home(names, 'admin');
  const storage = await page.findByText('资料库物理存储占用');
  expect(storage.closest('details')?.open).toBe(false);
  fireEvent.click(storage);
  const legend = within(storage.closest('details')!);
  expect(legend.getByRole('link', { name: names[1] }).getAttribute('href')).toBe('/library/11');
  const cards = within(await page.findByRole('region', { name: '我的资料库' }));
  const target = { name: names[23] };
  expect(cards.queryByRole('link', target)).toBeNull();
  fireEvent.click(cards.getByRole('button', { name: '展开全部' }));
  expect(cards.getByRole('link', target)).toBeTruthy();
  expect(page.getByRole('link', { name: /更多/ }).getAttribute('href')).toBe('/libraries');
  fireEvent.click(cards.getByRole('link', { name: '查看全部' }));
  const list = within(await page.findByRole('region', { name: '全部资料库' }));
  expect(list.getAllByRole('link')).toHaveLength(24);
  const search = list.getByRole('searchbox');
  fireEvent.change(search, { target: { value: '24' } });
  expect(list.getAllByRole('link')).toHaveLength(1);
  expect(list.getByRole('link', target).getAttribute('href')).toBe('/library/33');
  fireEvent.change(search, { target: { value: '不存在' } });
  expect(list.getByText('没有匹配的资料库')).toBeTruthy();
  fireEvent.click(list.getByRole('button', { name: '清除搜索' }));
  expect(list.getAllByRole('link')).toHaveLength(24);
});

it.each(['admin', 'regular'])('空库首页按身份提供建库入口 %s', async role => {
  const page = await home([], role);
  expect(await page.findByRole('heading', { name: '首页', level: 1 })).toBeTruthy();
  const cards = within(page.getByRole('region', { name: '我的资料库' }));
  expect(cards.getByText('还没有资料库')).toBeTruthy();
  expect(!!cards.queryByRole('button', { name: '添加新资料库' })).toBe(role === 'admin');
  expect(!!page.queryByText('先把第一个资料库接进来')).toBe(role === 'admin');
});
