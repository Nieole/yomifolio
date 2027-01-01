/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { EmptyLibraryState } from './api/generated';
import App from './App';
import { AuthProvider } from './auth/AuthProvider';
import { LocaleProvider } from './i18n/LocaleProvider';
import { ToastProvider } from './components/ToastProvider';
import { messages } from './i18n/locales/zh-CN';
import { fetchStub, jsonResponse } from './test/fetchStub';
import { libraryView, refusal } from './test/libraryFixtures';
import { dashboardStats, seriesListItem, seriesPage } from './test/fixtures';

beforeAll(async () => {
  await Promise.all([import('./pages/Dashboard'), import('./pages/LibraryDirectory'), import('./pages/library'), import('./pages/series-detail'), import('./pages/Organize')]);
});
async function click(element: Element) {
  await act(async () => { fireEvent.click(element); });
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

async function home(names: string[], role = 'regular', path = '/', state?: EmptyLibraryState) {
  vi.stubGlobal('EventSource', class { close() {} });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  const libraries = names.map((name, i) => libraryView({ id: i + 10, name }));
  fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/auth/status', {
      setup_required: false, authenticated: true, csrf_token: 'csrf',
      user: { id: 1, username: role, role, display_name: role, must_change_password: false },
    })
    .on('GET', '/api/system/config', { config: { scanner: { scan_profile: 'metadata_scan' } } })
    .on('GET', '/api/libraries', libraries)
    .on('GET', '/api/health/report', jsonResponse({}, { status: 503 }))
    .on('GET', '/api/reviews/inbox/summary', { counts: { metadata: 3, identification: 7, total: 10 } })
    .on('GET', '/api/system/tasks/summary', [{ last_run: { status: 'failed' } }, { last_run: { status: 'interrupted' } }, { last_run: { status: 'completed' } }])
    .on('GET', '/api/preferences/home', { modules: ['continue', 'libraries', 'updated', 'added', 'recommendations', 'reading'] })
    .on('PUT', '/api/preferences/home', ({ body }) => (body as { reset?: boolean }).reset
      ? { modules: ['continue', 'libraries', 'updated', 'added', 'recommendations', 'reading'] } : body)
    .on('GET', '/api/books/search', ({ query }) => query.get('q') === '不存在' ? { items: [], total: 0 } : { total: 1, items: [{ id: 101, name: '01.cbz', title: '晨光', volume: '第二卷', series_id: 51, series_name: 'Prism', library_id: 11, library_name: '南' }] })
    .on('GET', '/api/series/99/context', jsonResponse(refusal('series_not_found', '系列不存在。'), { status: 404 }))
    .on('GET', '/api/series/search', ({ query }) => {
      if (query.get('libraryId') === '0') return seriesPage([
        seriesListItem(50, { library_id: 10, name: 'Prism' }),
        seriesListItem(51, { library_id: 11, name: 'Prism' }),
      ]);
      return seriesPage([], { empty_library: state });
    })
    .on('POST', '/api/libraries/10/scan', { run_id: 1, outcome: 'started' })
    .on('GET', '/api/stats/dashboard', dashboardStats({
      total_books: 3, read_books: 1,
      library_sizes: libraries.map(({ id, name }) => ({ library_id: id, library_name: name, total_size: 100 })),
    }));
  await act(async () => {
    render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider><MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter></ToastProvider>
    </LocaleProvider>);
  });
  return within(screen.getByRole('main'));
}

it('读者首页仅通过库卡片进库，不展示存储诊断', async () => {
  const page = await home(['日漫', '日漫典藏版']);
  expect(page.getByRole('heading', { name: '首页', level: 1 })).toBeTruthy();
  const links = page.getAllByRole('link', { name: '日漫典藏版' }).filter(link => !link.closest('aside'));
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/library/11']);
  expect(page.queryByText('资料库物理存储占用')).toBeNull();
  expect(page.queryByRole('button', { name: '添加新资料库' })).toBeNull();
});

it('查看全部和图例的更多打开完整列表，可展开并按长名称末尾查找、清除', async () => {
  const names = Array.from({ length: 24 }, (_, i) => '同前缀'.repeat(12) + (i + 1));
  const page = await home(names, 'admin');
  const edit = page.getByRole('button', { name: '自定义首页' });
  expect(page.queryByText('资料库物理存储占用')).toBeNull();
  await click(edit);
  await click(page.getByRole('checkbox', { name: '管理概况' }));
  await click(page.getByRole('button', { name: '保存' }));
  await page.findByText('资料库问题：暂不可用。');
  expect(page.getByRole('link', { name: /待识别.*7/ }).getAttribute('href')).toBe('/reviews?tab=identification');
  expect(page.getByRole('link', { name: /待审核.*3/ }).getAttribute('href')).toBe('/reviews?tab=metadata');
  expect(page.getByRole('link', { name: /异常任务.*2/ }).getAttribute('href')).toBe('/ops?tab=tasks');
  expect(page.getByRole('link', { name: /资料库问题.*暂不可用/ }).getAttribute('href')).toBe('/organize');
  const storage = await page.findByText('资料库物理存储占用');
  expect(storage.closest('details')?.open).toBe(false);
  await click(storage);
  const legend = within(storage.closest('details')!);
  expect(legend.getByRole('link', { name: names[1] }).getAttribute('href')).toBe('/library/11');
  const cards = within(page.getByRole('region', { name: '我的资料库' }));
  const target = { name: names[23] };
  expect(cards.queryByRole('link', target)).toBeNull();
  await click(cards.getByRole('button', { name: '展开全部' }));
  expect(cards.getByRole('link', target)).toBeTruthy();
  expect(page.getByRole('link', { name: /更多/ }).getAttribute('href')).toBe('/libraries');
  await click(cards.getByRole('link', { name: '查看全部' }));
  const list = within(page.getByRole('region', { name: '全部资料库' }));
  expect(list.getAllByRole('link')).toHaveLength(24);
  const search = list.getByRole('searchbox');
  fireEvent.change(search, { target: { value: '24' } });
  expect(list.getAllByRole('link')).toHaveLength(1);
  expect(list.getByRole('link', target).getAttribute('href')).toBe('/library/33');
  fireEvent.change(search, { target: { value: '不存在' } });
  expect(list.getByText('没有匹配的资料库')).toBeTruthy();
  await click(list.getByRole('button', { name: '清除搜索' }));
  expect(list.getAllByRole('link')).toHaveLength(24);
});

it.each(['admin', 'regular'])('空库首页按身份提供建库入口 %s', async role => {
  const page = await home([], role);
  expect(page.getByRole('heading', { name: '首页', level: 1 })).toBeTruthy();
  const cards = within(page.getByRole('region', { name: '我的资料库' }));
  expect(cards.getByText(/还没有资料库/)).toBeTruthy();
  expect(!!cards.queryByRole('button', { name: '添加新资料库' })).toBe(role === 'admin');
  expect(!!page.queryByText('先把第一个资料库接进来')).toBe(role === 'admin');
});

it('无库时读者得到联系管理员的提示', async () => {
  const page = await home([]);
  expect(await page.findByText(/联系管理员添加资料库/)).toBeTruthy();
  expect(page.queryByRole('button', { name: '添加新资料库' })).toBeNull();
});

it.each<[EmptyLibraryState, string]>([
  ['missing', '资料库不存在'],
  ['unscanned', '尚无扫描记录'],
  ['empty', '没有找到漫画'],
  ['incomplete', '上次扫描未完成'],
  ['scanning', '扫描尚未结束'],
])('资料库空状态 %s 给读者可用退路', async (state, text) => {
  const page = await home(['North'], 'regular', '/library/10', state);
  expect(await page.findByText(new RegExp(text))).toBeTruthy();
  expect(page.getByRole('link', { name: '浏览资料库' }).getAttribute('href')).toBe('/libraries');
  expect(page.queryByRole('button', { name: '开始扫描' })).toBeNull();
});

it('管理员能从尚未扫描的资料库直接启动扫描', async () => {
  const page = await home(['North'], 'admin', '/library/10', 'unscanned');
  await click(page.getByRole('button', { name: '开始扫描' }));
  expect(await screen.findByText('扫描任务已提交。')).toBeTruthy();
});

it('系列不存在时保留原因和资料库入口', async () => {
  const page = await home(['North'], 'regular', '/series/99');
  expect(await page.findByText(/系列不存在/)).toBeTruthy();
  expect(page.getByRole('link', { name: '浏览资料库' }).getAttribute('href')).toBe('/libraries');
});

it('从系列总数进入全部漫画，区分同名系列并能缩小到一个库', async () => {
  const page = await home(['北', '南']);
  const count = page.getByRole('link', { name: /漫画系列/ });
  expect(count.getAttribute('href')).toBe('/manga');
  expect(screen.getByRole('link', { name: '全部漫画' }).getAttribute('href')).toBe('/manga');
  await click(count);
  const cards = page.getAllByRole('article', { name: 'Prism' });
  expect(page.queryByText('资料库返回 2 个结果')).toBeNull();
  expect(cards.map(card => within(card).getByText(/北|南/).textContent)).toEqual(['北', '南']);
  await click(page.getByTitle('紧凑'));
  expect(within(page.getAllByRole('article')[1]).getByText('南')).toBeTruthy();
  fireEvent.change(page.getByRole('combobox', { name: '资料库' }), { target: { value: '11' } });
  expect(await page.findByText(messages['home.noMatches'])).toBeTruthy();
});

it('首页书籍总册数进入逐本目录，可选择阅读或查看系列', async () => {
  const page = await home(['北', '南']);
  await click(page.getByRole('link', { name: /书籍总册数/ }));
  const book = page.getByRole('link', { name: /晨光/ });
  expect(book.getAttribute('href')).toBe('/reader/101');
  expect(book.querySelector('img')?.getAttribute('src')).toBe('/api/covers/101');
  expect(page.getByRole('link', { name: 'Prism' }).getAttribute('href')).toBe('/series/51');
  const item = within(book.closest('article')!);
  expect(item.getByText('南')).toBeTruthy();
  expect(item.getByText('第二卷')).toBeTruthy();
});

it('切换展示对象保留库和关键词，移除系列条件、排序和页码', async () => {
  const page = await home(['北', '南'], 'regular', '/manga?libraryId=11&q=Prism&author=Moon&read=completed&dir=desc&page=4');
  const switcher = page.getByRole('link', { name: '按书' });
  expect(switcher.getAttribute('href')).toBe('/manga?view=books&libraryId=11&q=Prism');
  await click(switcher);
  expect((page.getByRole('searchbox')).getAttribute('value')).toBe('Prism');
  expect(page.getByRole('link', { name: '按系列' }).getAttribute('href')).toBe('/manga?libraryId=11&q=Prism');
  expect(page.getByRole('link', { name: /晨光/ })).toBeTruthy();
  fireEvent.change(page.getByRole('searchbox'), { target: { value: '不存在' } });
  expect(await page.findByText('无匹配的书籍')).toBeTruthy();
});

it('首页统计明细分别打开已开始和未读的书', async () => {
  const page = await home(['北', '南']);
  const started = page.getByRole('link', { name: /1 册.*已开始/ });
  expect(started.getAttribute('href')).toBe('/manga?view=books&metric=started');
  const unread = page.getByRole('link', { name: /未读.*2 册/ });
  await click(unread);
  page.getByRole('link', { name: /晨光/ });
  expect(page.getByText('未读')).toBeTruthy();
});

it('自定义首页可调整顺序、隐藏资料库并恢复默认，普通用户没有管理选项', async () => {
  const page = await home(['North']);
  const edit = page.getByRole('button', { name: '自定义首页' });
  await click(edit);
  expect(page.queryByRole('checkbox', { name: '管理概况' })).toBeNull();
  await click(page.getByRole('checkbox', { name: '我的资料库' }));
  await click(page.getByRole('button', { name: '上移 最近添加' }));
  await click(page.getByRole('button', { name: '保存' }));
  expect(page.queryByRole('region', { name: '我的资料库' })).toBeNull();
  expect(page.getAllByRole('heading', { name: /最近/ }).map(h => h.textContent)).toEqual(['最近添加', '最近更新']);
  await click(edit);
  await click(page.getByRole('button', { name: '恢复默认' }));
  page.getByRole('region', { name: '我的资料库' });
  expect(page.getAllByRole('heading', { name: /最近/ }).map(h => h.textContent)).toEqual(['最近更新', '最近添加']);
});

it('完整列表按库打开操作，进入另一库后确认弹窗标明新目标', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 200));
  const page = await home(['North', 'South'], 'admin', '/libraries');
  const list = within(page.getByRole('region', { name: '全部资料库' }));
  await click(list.getByRole('button', { name: 'South: 详情' }));
  const group = within(screen.getByRole('group', { name: '资料库操作 · South' }));
  await click(group.getByRole('button', { name: '全量重新扫描' }));
  expect((screen.getByRole('dialog')).textContent).toContain('South');
  await click(screen.getByRole('button', { name: '取消' }));
  await click(list.getByRole('link', { name: 'North' }));
  page.getByRole('heading', { name: 'North' });
  await click(page.getByRole('button', { name: 'North: 资料库更多选项' }));
  await click(screen.getByRole('button', { name: '全量重新扫描' }));
  expect((screen.getByRole('dialog')).textContent).toContain('North');
});

it('完整列表打开外部库对比抽屉时标明目标库', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 200));
  const page = await home(['North', 'South'], 'admin', '/libraries');
  const list = within(page.getByRole('region', { name: '全部资料库' }));
  await click(list.getByRole('button', { name: 'South: 详情' }));
  await click(screen.getByRole('button', { name: '外部库对比与传输' }));
  expect(screen.getByRole('heading', { name: '外部库对比与传输 · South' })).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('heading', { name: '外部库对比与传输 · South' })).toBeNull();
});

it.each(['/library/11', '/manga?libraryId=11', '/organize?library_id=11'])('管理员从 %s 的总角标展开两类待办，链接保留当前库', async path => {
  await home(['日漫', '轻小说'], 'admin', path);
  const group = screen.getByRole('button', { name: '管理与维护' });
  expect(within(group).getByText('10')).toBeTruthy();
  await click(group);
  for (const [label, count, tab] of [['系列识别', '7', 'identification'], ['元数据审核', '3', 'metadata']]) {
    const link = screen.getByRole('link', { name: new RegExp(label) });
    expect(link.getAttribute('href')).toBe('/reviews?tab=' + tab + '&library_id=11');
    expect(within(link).getByText(count)).toBeTruthy();
  }
});
