/** @vitest-environment jsdom */
import { queueOfflineProgress } from '../features/offline/offlineReader';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useNavigate } from 'react-router-dom';
import App from '../App';
import { AuthProvider, useAuth } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { fetchStub, jsonResponse, responseHandled } from '../test/fetchStub';
import { bookView, readingList, readingListItem, collectionView, collectionSeriesItem, seriesContext, seriesListItem, seriesPage } from '../test/fixtures';
class Source {
  static CLOSED = 2;
  static instances: Source[] = [];
  readyState = 0;
  closed = false;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  constructor() { Source.instances.push(this); }
  close() { this.closed = true; }
}
// 用例走过的懒加载路由，渲染前先把模块载好：等待期限只该覆盖会话与请求，不该替测试环境等 Vite
// 现场转换并执行整页模块——机器一忙，单这一步就耗光 waitFor 的期限。
beforeAll(async () => {
  await Promise.all([import('../pages/Dashboard'), import('../pages/OfflineShelf'), import('../pages/Stats'), import('../pages/ReviewCenter'), import('../pages/identification-pending'),
    import('../pages/SearchResults'), import('../pages/LibraryDirectory'), import('../components/layout/SearchModal'), import('../features/libraries/LibraryFormModal'), import('../pages/library'), import('../pages/series-detail'), import('../pages/BookReader'), import('../pages/franchise-graph'),
    import('../pages/Settings'), import('../pages/settings/SettingsLibraryPage'), import('../pages/collections'), import('../pages/collections/FavoriteShelf'), import('../pages/ReadingLists')]);
});
async function click(element: Element) {
  await act(async () => { fireEvent.click(element); });
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); Source.instances = []; });
function Go({ to }: { to: string }) {
  const navigate = useNavigate();
  return <button onClick={() => navigate(to)}>{`go ${to}`}</button>;
}
// commonReply 应答各页共用的接口：普通读者已登录，七个资料库，其余一律是空列表。
function commonReply(url: string): unknown {
  if (url === '/api/auth/status') return { authenticated: true, setup_required: false, user: { id: 1, username: 'reader', role: 'regular', must_change_password: false } };
  if (url === '/api/libraries') return Array.from({ length: 7 }, (_, index) => ({ id: index + 1, name: `My library ${index + 1}`, path: `/books/${index}` }));
  if (url.includes('/series') && !url.includes('/franchise')) return { data: [], total: 0, items: [] };
  if (url.includes('/settings')) return {};
  return [];
}
// renderApp 从 path 起渲染整个应用，页面上方摆几个跳到 targets 的按钮；requests 按到达顺序记下每个接口地址。
// 路由与 main.tsx 同形：数据路由的一条通配路由包住 App，路由契约在线上的接法下守。
async function renderApp(path: string, targets: string[], reply: (url: string) => unknown = commonReply, controls?: React.ReactNode) {
  vi.stubGlobal('EventSource', Source);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  const requests: string[] = [];
  const stub = fetchStub();
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    stub.on(method, /^\/api\//, req => {
      const url = req.url.pathname + req.url.search;
      requests.push(url);
      return reply(url);
    });
  }
  // 词条同步传入：异步加载语言包会把一次整棵重渲染塞进随后的等待。
  const router = createMemoryRouter([{ path: '*', element: <AuthProvider>{controls}{targets.map(to => <Go key={to} to={to} />)}<App /></AuthProvider> }], { initialEntries: [path] });
  await act(async () => { render(<LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}><ToastProvider><RouterProvider router={router} /></ToastProvider></LocaleProvider>); });
  return Object.defineProperty(requests, 'stub', { value: stub }) as string[] & { stub: typeof stub };
}
it('actual navigation routes share the session, refresh the library and release it in reader and graph', async () => {
  const requests = await renderApp('/library/1', ['/library/1', '/reader/1', '/series/1/franchise-graph']);
  await waitFor(() => expect(Source.instances).toHaveLength(1));
  await waitFor(() => expect(requests.some(url => url.includes('/api/series'))).toBe(true));
  const sidebarFilter = screen.getByPlaceholderText('搜索资料库...');
  fireEvent.change(sidebarFilter, { target: { value: 'My library 1' } });
  const before = requests.filter(url => url.includes('/api/series')).length;
  act(() => Source.instances[0].onmessage?.({ data: 'refresh:{}' }));
  await waitFor(() => expect(requests.filter(url => url.includes('/api/series')).length).toBeGreaterThan(before));
  expect(Source.instances).toHaveLength(1);
  expect((sidebarFilter as HTMLInputElement).value).toBe('My library 1');
  await click(screen.getByText('go /reader/1'));
  await waitFor(() => expect(Source.instances[0].closed).toBe(true));
  await click(screen.getByText('go /series/1/franchise-graph'));
  expect(Source.instances).toHaveLength(1);
  expect((sidebarFilter as HTMLInputElement).value).toBe('My library 1');
  await click(screen.getByText('go /library/1'));
  await waitFor(() => expect(Source.instances).toHaveLength(2));
});

// 路由参数变化即新的页面实例（mm-adr-0021）：页面里不为路由参数写防御，这几例替它们守住。
// 判据是页面局部状态——在旧对象上打开的选择模式或帮助面板，到了新对象上必须是初始的样子。
describe('a route parameter change starts a new page instance', () => {
  it('series detail: selection mode opened on one series is gone on the next', async () => {
    await renderApp('/series/1', ['/series/2'], url => {
      const context = /^\/api\/series\/(\d+)\/context$/.exec(url);
      if (!context) return commonReply(url);
      const id = Number(context[1]);
      return seriesContext(id, { series: { name: `Series ${id}` }, books: [bookView(id * 100, { series_id: id })] });
    });
    await click(await screen.findByText('进入批量选择'));
    expect(screen.getByText('退出批量选择')).toBeTruthy();
    await click(screen.getByText('go /series/2'));
    expect(await screen.findByText('Series 2')).toBeTruthy();
    expect(screen.getByText('进入批量选择')).toBeTruthy();
    expect(screen.queryByText('退出批量选择')).toBeNull();
  });

  it('library: selection mode opened in one library is gone in the next', async () => {
    await renderApp('/library/1', ['/library/2'], url => {
      const search = /^\/api\/series\/search\?.*libraryId=(\d+)/.exec(url);
      if (!search) return commonReply(url);
      const id = Number(search[1]);
      return seriesPage([seriesListItem(id * 100, { library_id: id, name: `Shelf of library ${id}` })]);
    });
    await click(await screen.findByText('批量操作'));
    expect(screen.getByText('取消选择')).toBeTruthy();
    await click(screen.getByText('go /library/2'));
    expect(await screen.findByText('Shelf of library 2')).toBeTruthy();
    expect(screen.getByText('批量操作')).toBeTruthy();
    expect(screen.queryByText('取消选择')).toBeNull();
  });

  it('reader: the help panel opened on one book is gone on the next', async () => {
    await renderReading('/reader/1');
    expect(await screen.findByText('Book 1')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'h' });
    expect(screen.getByText('快捷操作')).toBeTruthy();
    await click(screen.getByText('go /reader/2'));
    expect(await screen.findByText('Book 2')).toBeTruthy();
    expect(screen.queryByText('快捷操作')).toBeNull();
  });
});

// 设置页的离页确认要数据路由：经真实的侧栏链接离开，在线上的接法下才知道拦得住。
it('settings: a sidebar link out of settings asks first while a draft is unsaved', async () => {
  const config = {
    server: { host: '0.0.0.0', port: 8080, allowed_origins: [] }, database: { path: '/data/manga.db' },
    library: { paths: [], storage_profile: 'balanced', io_policy: {}, storage_policies: [] }, cache: { dir: '/data/cache', page_disk_cache_enabled: false },
    logging: { level: 'info' }, scanner: { workers: 4, scan_profile: 'fast_scan', thumbnail_format: 'webp', waifu2x_path: '', realcugan_path: '', archive_pool_size: 8, max_ai_concurrency: 1 },
    tasks: {}, llm: { provider: 'ollama', api_mode: 'responses', base_url: '', request_path: '', endpoint: '', model: '', api_key: '', timeout: 120 },
    protocols: { opds: { enabled: false }, mihon: { enabled: false } },
    koreader: { enabled: false, base_path: '/koreader', allow_registration: false, match_mode: 'binary_hash', path_ignore_extension: false },
    mcp: { public_url: 'https://library.example.com', allow_lan_http: false },
  };
  await renderApp('/settings/library', [], url => {
    if (url === '/api/auth/status') return { authenticated: true, setup_required: false, user: { id: 1, username: 'owner', role: 'admin', must_change_password: false } };
    if (url === '/api/system/config') return { config, validation: { valid: true, issues: [] }, capabilities: {} };
    return commonReply(url);
  });
  fireEvent.change(await screen.findByDisplayValue('0.0.0.0'), { target: { value: '127.0.0.1' } });

  await click(screen.getByRole('link', { name: '阅读清单' }));
  const dialog = screen.getByRole('dialog', { name: '离开设置' });
  await click(within(dialog).getByRole('button', { name: '取消' }));
  expect(screen.queryByRole('dialog', { name: '离开设置' })).toBeNull();
  expect(screen.getByDisplayValue('127.0.0.1')).toBeTruthy();

  await click(screen.getByRole('link', { name: '阅读清单' }));
  await click(within(screen.getByRole('dialog', { name: '离开设置' })).getByRole('button', { name: '仍然离开' }));
  expect(screen.getByRole('heading', { name: '阅读清单' })).toBeTruthy();
  expect(screen.queryByDisplayValue('127.0.0.1')).toBeNull();
});

it('主动重进同一个库清除条件，分享链接仍可直接指定条件', async () => {
  await renderApp('/library/1?q=old&page=2', ['/library/1', '/library/1?q=shared'], url => {
    if (!url.startsWith('/api/series/search?')) return commonReply(url);
    const keyword = new URL(url, 'http://localhost').searchParams.get('q');
    return seriesPage([seriesListItem(1, { name: keyword ? 'Only ' + keyword : 'Everything' })]);
  });
  await screen.findByText('Only old');
  await click(screen.getByText('go /library/1'));
  await screen.findByText('Everything');
  await click(screen.getByText('go /library/1?q=shared'));
  await screen.findByText('Only shared');
});

it.each([
  ['/collections', '合集2'],
  ['/reading-lists', '清单2'],
])('从 %s 的非首项打开系列，返回后重取同一组成员', async (path, group) => {
  let title = '第一版';
  await renderApp(path, [], url => {
    if (url === '/api/collection-views') return [collectionView(1), collectionView(2, { series_count: 1 })];
    if (url === '/api/collections/2/series') return [collectionSeriesItem(7, { series_name: title })];
    if (url === '/api/reading-lists/') return [readingList(1), readingList(2)];
    if (url === '/api/reading-lists/2/items') return [readingListItem(5, 7, { reading_list_id: 2, series_name: title })];
    if (url === '/api/series/7/context') return seriesContext(7, { series: { name: '详情' } });
    return commonReply(url);
  });
  await click(await screen.findByText(group));
  await click(await screen.findByText(title));
  await screen.findByText('详情');
  title = '新版';
  await click(screen.getByRole('button', { name: '返回' }));
  await screen.findByText(title);
});

it('库名标识当前页，面包屑能回到完整资料库列表', async () => {
  await renderApp('/library/1', []);
  screen.getByRole('heading', { level: 1, name: 'My library 1' });
  const trail = within(screen.getByRole('navigation', { name: '面包屑' }));
  expect(trail.getByRole('link', { name: '首页' }).getAttribute('href')).toBe('/');
  await click(trail.getByRole('link', { name: '资料库' }));
  await screen.findByText('全部资料库');
});

it('切换浏览密度保留搜索与阅读进度，点作者可以筛选', async () => {
  await renderApp('/library/1?q=Moon', [], url => {
    if (!url.startsWith('/api/series/search?')) return commonReply(url);
    const filter = new URL(url, 'http://localhost').searchParams;
    return seriesPage([seriesListItem(1, {
      name: filter.get('author') === 'Lin' && filter.get('libraryId') === '0' && !filter.has('q') ? 'Moon by Lin' : 'Moon',
      author_names: ['Lin'], book_count: 3, total_pages: 100, read_pages: 40, publisher: 'Green Press',
    })]);
  });
  await screen.findByText('Moon');
  expect(screen.getByText('40%')).toBeTruthy();
  expect(screen.getByText('Lin')).toBeTruthy();
  await click(screen.getByTitle('紧凑'));
  expect(screen.queryByText('Lin')).toBeNull();
  expect(screen.getByText('Moon')).toBeTruthy();
  await click(screen.getByTitle('列表'));
  expect(screen.getByText('Green Press')).toBeTruthy();
  expect(screen.getByText('40%')).toBeTruthy();
  expect(screen.getByDisplayValue('Moon')).toBeTruthy();
  await click(screen.getByText('Lin'));
  await screen.findByText('Moon by Lin');
});

async function renderReading(path: string) {
  // jsdom 没有 Object URL；页图换成一张空图，不走接口桩。
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:page'; } static revokeObjectURL() {} });
  await renderApp(path, ['/reader/2'], url => {
    if (url === '/api/stats/streak') return { current: 1, longest: 1 };
    if (url.startsWith('/api/stats/period')) return { pages: 0, read_seconds: 0, active_days: 0, books_completed: 0, books_touched: 0, top_series: [] };
    if (url.startsWith('/api/stats/reading-time')) return { total_seconds: 600, top: [
      { series_id: 7, series_name: '书的系列', book_id: 2, book_title: '', book_name: 'Book 2', total_seconds: 600 },
    ] };
    const info = /^\/api\/book-info\/(\d+)$/.exec(url);
    if (info) return bookView(Number(info[1]), { series_id: 7, title: `Book ${info[1]}`, page_count: 1 });
    if (/^\/api\/pages\/\d+$/.test(url)) return [{ number: 1 }];
    if (url === '/api/book-next/1') return bookView(2, { series_id: 7, title: 'Book 2' });
    if (/^\/api\/book-(prev|next)\/\d+$/.test(url)) return jsonResponse({ code: 'no_next_book', error: '这已经是系列里的最后一本了。' }, { status: 404 });
    if (url === '/api/series/7/context') return seriesContext(7, { series: { name: '书的系列' }, books: [bookView(1, { series_id: 7 }), bookView(2, { series_id: 7 })] });
    if (/^\/api\/books\/\d+\/(progress|reading-time)$/.test(url)) return {};
    return commonReply(url);
  });
  const api = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => (/^\/api\/pages\/\d+\/\d+/.test(String(input))
    ? Promise.resolve(new Response(new Blob()))
    : api(input, init)));
}

it('直达阅读器切书后返回所属系列', async () => {
  await renderReading('/reader/1');
  await click(await screen.findByTitle('下一本: Book 2'));
  expect(await screen.findByText('Book 2')).toBeTruthy();
  await click(screen.getByRole('button', { name: '返回' }));
  expect(await screen.findByText('书的系列')).toBeTruthy();
});

it('阅读器可独立查看当前书的系列', async () => {
  await renderReading('/reader/1');
  await click(await screen.findByTitle('查看系列'));
  expect(await screen.findByText('书的系列')).toBeTruthy();
});

it('断网后阅读器返回离线书架，不提供在线系列入口', async () => {
  await renderReading('/reader/1');
  expect(await screen.findByText('Book 1')).toBeTruthy();
  fireEvent(window, new Event('offline'));
  expect(screen.queryByTitle('查看系列')).toBeNull();
  await click(screen.getByRole('button', { name: '返回' }));
  expect(screen.getByRole('heading', { name: '离线书架' })).toBeTruthy();
});

it.each([{ ctrlKey: true }, { metaKey: true }])('slash focuses the library field alone and composition takes priority over %o + K', async modifier => {
  await renderApp('/library/1', []);
  const input = await screen.findByPlaceholderText(zhCN['library.search.placeholder']);
  fireEvent.keyDown(document.body, { key: '/' });
  expect(document.activeElement === input).toBe(true);
  expect(screen.queryAllByRole('dialog')).toHaveLength(0);
  fireEvent.keyDown(input, { key: 'k', ctrlKey: true, isComposing: true });
  fireEvent.keyDown(document.body, { key: '?', keyCode: 229 });
  expect(screen.queryAllByRole('dialog')).toHaveLength(0);
  // 首次打开时连同懒加载的搜索弹窗一起提交，再检查对话框。
  await act(async () => { fireEvent.keyDown(input, { key: 'k', ...modifier }); });
  expect(screen.getByRole('dialog')).toBeTruthy();
  const search = screen.getByPlaceholderText(zhCN['searchModal.placeholder']);
  expect(fireEvent.keyDown(search, { key: 'Escape' })).toBe(false);
});

it('Home and End page through the library, while g stays on the current page until navigation', async () => {
  await renderApp('/library/1', [], url => {
    if (!url.startsWith('/api/series/search?')) return commonReply(url);
    const page = Number(new URLSearchParams(url.split('?')[1]).get('page'));
    return seriesPage([seriesListItem(page, { name: 'Shelf ' + page })], { total: 61 });
  });
  await screen.findByText('Shelf 1');
  fireEvent.keyDown(document.body, { key: 'End' });
  await screen.findByText('Shelf 3');
  fireEvent.keyDown(document.body, { key: 'g' });
  fireEvent.keyDown(document.body, { key: 's' });
  expect(screen.getByText('第 3 / 3 页')).toBeTruthy();
  fireEvent.keyDown(document.body, { key: 'Home' });
  await screen.findByText('Shelf 1');
  fireEvent.keyDown(document.body, { key: 'g' });
  await act(async () => { fireEvent.keyDown(document.body, { key: 'l' }); });
  screen.getByRole('heading', { name: '阅读清单' });
});

it('reader help lists only available shortcuts and Escape respects the top dialog before selection', async () => {
  await renderApp('/library/1', [], url => url.startsWith('/api/series/search?') ? seriesPage([seriesListItem(1)]) : commonReply(url));
  await screen.findByText('批量操作');
  fireEvent.keyDown(document.body, { key: 'e' });
  fireEvent.keyDown(document.body, { key: '?' });
  const help = screen.getByRole('dialog', { name: '键盘快捷键' });
  expect(within(help).queryByText('跳到设置')).toBeNull();
  expect(within(help).getByText('End')).toBeTruthy();
  fireEvent.keyDown(help, { key: 'Escape' });
  fireEvent(help, new Event('cancel', { cancelable: true }));
  expect(screen.getByText('取消选择')).toBeTruthy();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.getByText('批量操作')).toBeTruthy();
});

it('slash uses the directory search rather than the sidebar and falls back to global search on collections', async () => {
  await renderApp('/libraries', ['/collections']);
  const input = screen.getByRole('searchbox');
  fireEvent.keyDown(document.body, { key: '/' });
  expect(document.activeElement === input).toBe(true);
  await click(screen.getByText('go /collections'));
  await waitFor(() => expect(input.isConnected).toBe(false));
  await act(async () => { fireEvent.keyDown(document.body, { key: '/' }); });
  screen.getByRole('dialog');
});

it('admin pending reviews support jumping to the last page and back', async () => {
  await renderApp('/reviews?tab=identification', [], url => {
    if (url === '/api/auth/status') return { authenticated: true, setup_required: false, user: { id: 1, username: 'owner', role: 'admin', must_change_password: false } };
    if (!url.startsWith('/api/identification/pending')) return commonReply(url);
    const query = new URLSearchParams(url.split('?')[1]);
    const offset = Number(query.get('offset'));
    const items = Array.from({ length: Math.min(21 - offset, Number(query.get('limit'))) }, (_, index) => ({
      series_id: offset + index + 1, title: 'Pending ' + (offset + index + 1), library_name: 'North',
      directory_name: 'North', book_count: 1, cover_book_id: 0, identification: { status: 'awaiting_owner', escalations: [] },
    }));
    return { items, total: 21, categories: [], next_offset: offset ? undefined : 20 };
  });
  await screen.findByText('Pending 1');
  fireEvent.keyDown(document.body, { key: 'End' });
  await screen.findByText('Pending 21');
  fireEvent.keyDown(document.body, { key: 'Home' });
  await screen.findByText('Pending 1');
});

it('on a narrow screen bracket opens the drawer, Escape closes it before selection', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  await renderApp('/library/1', [], url => url.startsWith('/api/series/search?') ? seriesPage([seriesListItem(1)]) : commonReply(url));
  await screen.findByText('批量操作');
  fireEvent.keyDown(document.body, { key: 'e' });
  const menu = screen.getByTitle(zhCN['layout.openMenu']);
  fireEvent.keyDown(document.body, { key: '[' });
  expect(menu.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(menu.getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByText('取消选择')).toBeTruthy();
});

it('月榜按身份打开同名系列，返回仍是所选年月，页数只展示', async () => {
  const year = String(new Date().getFullYear() - 1);
  await renderApp('/stats', [], url => {
    if (url === '/api/stats/streak') return { current: 0, longest: 1 };
    if (url.startsWith('/api/stats/reading-time')) return { total_seconds: 0, top: [] };
    if (url.startsWith('/api/stats/period')) {
      const selected = url === `/api/stats/period?year=${year}&month=3`;
      return { pages: selected ? 33 : 0, read_seconds: 0, active_days: selected ? 1 : 0, books_completed: 0, books_touched: selected ? 2 : 0,
        top_series: selected ? [{ series_id: 7, series_name: '同名', pages: 22 }, { series_id: 9, series_name: '同名', pages: 11 }] : [] };
    }
    if (url === '/api/series/9/context') return seriesContext(9, { series: { name: '同名' }, books: [bookView(99, { series_id: 9 })] });
    return commonReply(url);
  });
  const [years, months] = screen.getAllByRole('combobox');
  fireEvent.change(years, { target: { value: year } });
  await act(async () => { fireEvent.change(months, { target: { value: '3' } }); });
  const links = screen.getAllByRole('link', { name: /同名/ });
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/series/7', '/series/9']);
  expect(screen.getByText('11 页').closest('a, button')).toBeNull();
  await click(links[1]);
  await click(screen.getByRole('button', { name: '返回' }));
  expect(await screen.findByText('11 页')).toBeTruthy();
  expect(screen.getAllByRole('combobox').map(el => (el as HTMLSelectElement).value)).toEqual([year, '3']);
});

it('累计时长榜区分系列和书，书名缺标题时仍可进入阅读器并返回', async () => {
  await renderReading('/stats');
  const book = screen.getByRole('link', { name: '阅读 Book 2' });
  expect(screen.getByRole('link', { name: '书的系列' }).getAttribute('href')).toBe('/series/7');
  await click(book);
  expect(await screen.findByText('Book 2')).toBeTruthy();
  await click(screen.getByRole('button', { name: '返回' }));
  expect(await screen.findByText('每本累计阅读时长排行')).toBeTruthy();
});

it('详情作者和标签链接保留特殊字符并打开全部漫画', async () => {
  await renderApp('/series/7', [], url => {
    if (url === '/api/series/7/context') return seriesContext(7, {
      authors: [{ id: 1, name: 'A & B', role: 'story' }],
      tags: [{ id: 2, name: 'C++ #1' }],
    });
    if (url.startsWith('/api/series/search?')) {
      const query = new URL(url, 'http://localhost').searchParams;
      return seriesPage(query.get('libraryId') === '0' && query.get('tag') === 'C++ #1'
        ? [seriesListItem(8, { name: '同标签系列' })] : []);
    }
    return commonReply(url);
  });
  await click(await screen.findByText('详细信息'));
  const tag = await screen.findByText('C++ #1');
  const links = screen.getAllByRole('link', { name: 'A & B' });
  for (const link of links) expect(link.getAttribute('href')).toBe('/manga?author=A+%26+B');
  await click(tag);
  await screen.findByText('同标签系列');
});

it('drops the search return when the same reader changes role', async () => {
  function SessionControls() {
    const { refreshAccount, isAdmin } = useAuth();
    const navigate = useNavigate();
    return <>
      <button onClick={() => void refreshAccount()}>{isAdmin ? 'Admin' : 'Refresh account'}</button>
      <button onClick={() => navigate(-1)}>Previous entry</button>
    </>;
  }
  let role = 'regular';
  await renderApp('/libraries', [], url => {
    if (url === '/api/auth/status') return { authenticated: true, setup_required: false, user: { id: 1, username: 'reader', role, must_change_password: false } };
    if (url.startsWith('/api/search?')) return { hits: [{ id: 's_1', fields: { type: 'series', title: 'Private hit' } }], has_more: false, next_cursor: '' };
    if (url === '/api/series/1/context') return seriesContext(1, { series: { name: 'Private series' } });
    return commonReply(url);
  }, <SessionControls />);
  screen.getByRole('searchbox');
  await act(async () => { fireEvent.keyDown(window, { key: 'k', ctrlKey: true }); });
  fireEvent.change(await screen.findByPlaceholderText(zhCN['searchModal.placeholder']), { target: { value: 'private' } });
  await click(await screen.findByText('Private hit'));
  await screen.findByText('Private series');
  role = 'admin';
  await click(screen.getByText('Refresh account'));
  await screen.findByText('Admin');
  await click(screen.getByText('Previous entry'));
  screen.getByRole('searchbox');
  expect(screen.queryByDisplayValue('private')).toBeNull();
});

it('opens full results in the quick scope and links author names without splitting them', async () => {
  await renderApp('/libraries', [], url => {
    if (!url.startsWith('/api/search?')) return commonReply(url);
    const params = new URL(url, 'http://localhost').searchParams;
    const type = params.get('target');
    const title = type === 'author' ? 'Lin, A & B' : 'Lin series';
    return { hits: [{ id: type === 'author' ? 'a_5' : 's_4', fields: { type, title, library_id: 2 } }], has_more: false, next_cursor: '' };
  });
  screen.getByRole('searchbox');
  await act(async () => { fireEvent.keyDown(window, { key: 'k', ctrlKey: true }); });
  fireEvent.change(await screen.findByPlaceholderText(zhCN['searchModal.placeholder']), { target: { value: 'Lin' } });
  await click(screen.getByRole('button', { name: '仅系列' }));
  await click(screen.getByRole('button', { name: '查看完整结果' }));
  expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('Lin');
  expect(screen.getByRole('link', { name: /Lin series.*My library 2/ })).toHaveProperty('pathname', '/series/4');
  expect(screen.getByRole('button', { name: '系列', pressed: true })).toBeTruthy();
  await click(screen.getByRole('button', { name: '作者' }));
  expect((screen.getByRole('link', { name: /Lin, A & B/ })).getAttribute('href')).toBe('/manga?author=Lin%2C+A+%26+B');
});

it('统计明细按所选月份列出读完的书，零页标记仍有活动，返回保留月份', async () => {
  const year = new Date().getFullYear();
  await renderApp('/stats', [], url => {
    if (url === '/api/stats/streak') return { current: 0, longest: 1 };
    if (url.startsWith('/api/stats/reading-time')) return { total_seconds: 0, top: [] };
    const query = new URLSearchParams(url.split('?')[1]);
    const selected = query.get('year') === String(year) && query.get('month') === '3';
    if (url.startsWith('/api/stats/period')) {
      const count = selected ? 1 : 0;
      return { pages: 0, read_seconds: 0, active_days: count, books_completed: count, books_touched: count, top_series: [] };
    }
    if (url.startsWith('/api/books/search')) {
      const items = selected && query.get('metric') === 'completed' && query.get('libraryId') === '0'
        ? [{ id: 8, name: 'Manual', title: '', series_id: 7, series_name: 'Prism', library_name: 'North', library_id: 1, volume: '' }] : [];
      return { items, total: items.length };
    }
    return commonReply(url);
  });
  const [, months] = screen.getAllByRole('combobox');
  await act(async () => { fireEvent.change(months, { target: { value: '3' } }); });
  const link = screen.getByRole('link', { name: /读完本数.*1/ });
  expect(screen.queryByText(zhCN['stats.review.empty'])).toBeNull();
  expect(screen.getByRole('link', { name: /涉及本数/ }).getAttribute('href')).toContain('metric=touched');
  await click(link);
  expect((screen.getByRole('link', { name: 'Manual' })).getAttribute('href')).toBe('/reader/8');
  await click(screen.getByRole('button', { name: '返回' }));
  screen.getByRole('link', { name: /读完本数.*1/ });
  expect((screen.getAllByRole('combobox')[1] as HTMLSelectElement).value).toBe('3');
});

it('library search accepts slash as soon as the field appears', async () => {
  const focused = new Promise<boolean>(resolve => {
    const observer = new MutationObserver(() => {
      const field = screen.queryByPlaceholderText(zhCN['library.search.placeholder']);
      if (!field) return;
      observer.disconnect();
      const event = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      resolve(document.activeElement === field && event.defaultPrevented);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await renderApp('/library/1', []);
  await expect(focused).resolves.toBe(true);
});

it('文件夹按库记忆模式，主动重进从根开始，筛选链接打开系列', async () => {
  await renderApp('/library/1', ['/library/1', '/library/1?q=shared'], url => {
    if (url.startsWith('/api/series/search?')) return seriesPage([seriesListItem(1, { name: 'Prism' })]);
    if (!url.startsWith('/api/books/folder?')) return commonReply(url);
    const directory = !new URL(url, 'http://localhost').searchParams.get('folder');
    return { total: 1, items: [{ name: directory ? 'Forest' : '01.cbz', directory, book_id: 17, series_id: 1 }] };
  });
  await screen.findByText('Prism');
  await click(screen.getByText('按文件夹'));
  await click(await screen.findByText('Forest'));
  expect((await screen.findByText('01.cbz')).closest('a')?.getAttribute('href')).toBe('/reader/17');
  await click(screen.getByText('go /library/1'));
  await screen.findByText('Forest');
  await waitFor(() => expect(screen.queryByText('01.cbz')).toBeNull());
  await click(screen.getByText('go /library/1?q=shared'));
  await screen.findByText('Prism');
});

it('手机底栏从漫画切到收藏，读者的我的菜单只提供个人操作', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  await renderApp('/library/1', [], url => url.includes('personalFavorites=true') ? seriesPage([]) : commonReply(url));
  screen.getByRole('navigation', { name: '主导航' });
  const bar = () => within(screen.getByRole('navigation', { name: '主导航' }));
  expect(bar().getByRole('link', { name: '首页' }).getAttribute('href')).toBe('/');
  await click(bar().getByRole('button', { name: '漫画', current: 'page' }));
  const manga = within(screen.getByRole('dialog'));
  expect(manga.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/manga', '/libraries', '/collections']);
  await click(manga.getByRole('link', { name: '资料库' }));
  screen.getByRole('region', { name: '全部资料库' });
  await click(bar().getByRole('button', { name: '收藏' }));
  const saved = within(screen.getByRole('dialog'));
  expect(saved.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/favorites', '/reading-lists']);
  await click(saved.getByRole('link', { name: '我的收藏' }));
  expect((await screen.findByText('去浏览漫画')).closest('a')?.getAttribute('href')).toBe('/manga');
  await bar().findByRole('button', { name: '收藏', current: 'page' });
  await click(bar().getByRole('button', { name: '我的' }));
  const me = within(screen.getByRole('dialog'));
  expect(me.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/history', '/offline', '/stats', '/preferences']);
  expect(me.getByRole('button', { name: zhCN['auth.changePassword'] })).toBeTruthy();
});

it('手机管理员从我的展开管理入口', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  await renderApp('/libraries', [], url => url === '/api/auth/status'
    ? { authenticated: true, setup_required: false, user: { id: 1, username: 'owner', role: 'admin', must_change_password: false } }
    : commonReply(url));
  await click(screen.getByRole('button', { name: '我的' }));
  const me = within(screen.getByRole('dialog'));
  expect(me.queryByRole('link', { name: '系统设置' })).toBeNull();
  await click(me.getByRole('button', { name: '管理与维护' }));
  expect(me.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/history', '/offline', '/stats', '/organize', '/reviews', '/maintenance', '/ops', '/settings', '/preferences']);
});

it('断网时从首页进入本机书架，不挂在线导航，重连确认身份后回传进度', async () => {
  localStorage.setItem('manga-manager:offline-owner', '1');
  queueOfflineProgress('42', 3, '离线作品');
  let reachable = false;
  const requests = await renderApp('/', [], url => {
    if (!reachable) throw new TypeError('Failed to fetch');
    if (url === '/api/books/bulk-progress/sync') return { results: [{ book_id: 42, status: 'updated' }] };
    return commonReply(url);
  });
  await click(screen.getByRole('link', { name: '离线书架' }));
  expect(await screen.findByText('离线作品')).toBeTruthy();
  expect(screen.queryByRole('link', { name: '打开阅读器' })).toBeNull();
  expect(requests).toEqual(['/api/auth/status']);
  reachable = true;
  await click(screen.getByRole('button', { name: '重新连接' }));
  await waitFor(() => expect(requests).toContain('/api/books/bulk-progress/sync'));
  await waitFor(() => expect(screen.queryByText('离线作品')).toBeNull());
});

it('读者从系列定位到分页中的散书，阅读与查看所属系列各有入口', async () => {
  const requests = await renderApp('/series/8', [], url => {
    if (url === '/api/series/8/context') return seriesContext(8, {
      series: { library_id: 2 }, books: [bookView(17, { series_id: 8 })],
    });
    if (!url.startsWith('/api/books/folder?')) return commonReply(url);
    const query = new URL(url, 'http://localhost').searchParams;
    if (query.get('libraryId') !== '2' || query.get('locateSeries') !== '8') return { total: 0, items: [] };
    return { total: 61, page: 2, focus_book_id: 17, items: [{ name: 'Z.cbz', directory: false, book_id: 17, series_id: 8 }] };
  });
  await click(screen.getByRole('link', { name: '在文件夹中定位' }));
  const book = screen.getByRole('link', { name: 'Z.cbz' });
  expect(book.getAttribute('href')).toBe('/reader/17');
  await waitFor(() => expect(document.activeElement).toBe(book));
  expect(screen.getByText('上一页').closest('a')?.getAttribute('href')).toBe('/library/2?view=folders');
  await click(screen.getByRole('link', { name: '查看所属系列 Z.cbz' }));
  await screen.findByText('所在资料库');
  expect(requests.some(url => url.endsWith('/open-dir'))).toBe(false);
});

it('library preferences reorder directory and sidebar together and keep an unpinned library accessible', async () => {
  const a = { id: 1, name: 'Forest', pinned: false };
  const b = { id: 2, name: 'Valley', pinned: false };
  let list = [a, b];
  const saves = [[{ ...b, pinned: true }, a], [b, a], [a, b]];
  await renderApp('/libraries', [], url => {
    if (url === '/api/libraries') return list;
    if (url === '/api/preferences/libraries') {
      list = saves.shift()!;
      return { order: list.map(item => item.id), pinned_count: list[0].pinned ? 1 : 0 };
    }
    return commonReply(url);
  });
  const order = () => screen.getAllByRole('link', { name: /Forest|Valley/ }).map(link => link.getAttribute('href'));
  await click(screen.getByRole('button', { name: '置顶 Valley' }));
  expect(order()).toEqual(['/library/2', '/library/1', '/library/2', '/library/1']);
  await click(screen.getByRole('button', { name: '取消置顶 Valley' }));
  expect(screen.getByRole('button', { name: '上移 Forest' }).getAttribute('aria-disabled')).toBe('false');
  await click(screen.getByRole('button', { name: '上移 Forest' }));
  expect(order()).toEqual(['/library/1', '/library/2', '/library/1', '/library/2']);
});

it('个人收藏失败保留心形状态，成功后详情页同时展示爱心和精选', async () => {
  let saved = false;
  let refuse = true;
  await renderApp('/library/1', ['/series/7'], url => {
    const fields = { name: '春', is_favorite: true, personal_favorite: saved };
    if (url.startsWith('/api/series/search?')) return seriesPage([seriesListItem(7, fields)]);
    if (url === '/api/series/7/context') return seriesContext(7, { series: fields });
    if (url === '/api/series/7/personal-favorite') {
      if (refuse) return jsonResponse({ code: 'internal' }, { status: 500 });
      saved = true;
      return { favorite: true };
    }
    return commonReply(url);
  });
  await click(await screen.findByTitle('加入我的收藏'));
  await screen.findByText('更新个人收藏失败');
  refuse = false;
  await click(screen.getByTitle('加入我的收藏'));
  await screen.findByTitle('取消个人收藏');
  await click(screen.getByText('go /series/7'));
  await screen.findByText('全站精选');
  expect(screen.getByTitle('取消个人收藏').getAttribute('aria-pressed')).toBe('true');
});

it('我的收藏换账号后丢弃旧账号迟到的结果', async () => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
  function Switch() {
    const { refreshAccount } = useAuth();
    return <button onClick={() => void refreshAccount()}>切换用户</button>;
  }
  let id = 1;
  let finish!: (page: ReturnType<typeof seriesPage>) => void;
  const late = new Promise(resolve => { finish = resolve; });
  const { stub } = await renderApp('/libraries', [], url => {
    if (url === '/api/auth/status') return { authenticated: true, setup_required: false, user: { id, username: 'reader' + id, role: 'regular', must_change_password: false } };
    if (url.includes('personalFavorites=true')) return id === 1 ? late : seriesPage([seriesListItem(2, { name: '乙的收藏', personal_favorite: true })]);
    return commonReply(url);
  }, <Switch />);
  await click(screen.getByRole('link', { name: '我的收藏' }));
  screen.getByRole('heading', { name: '我的收藏' });
  const old = stub.calls.find(req => req.query.has('personalFavorites'))!;
  expect(old).toBeDefined();
  id = 2;
  await click(screen.getByText('切换用户'));
  expect(screen.queryByRole('heading', { name: '我的收藏' })).toBeNull();
  await click(screen.getByRole('link', { name: '我的收藏' }));
  await screen.findByText('乙的收藏');
  await act(async () => { finish(seriesPage([seriesListItem(1, { name: '甲的收藏', personal_favorite: true })])); await responseHandled(old); });
  expect(screen.queryByText('甲的收藏')).toBeNull();
  expect(screen.getByText('乙的收藏')).toBeTruthy();
});

it.each(['/favorites', '/collections', '/library/1?view=folders'])('Home and End page %s', async path => {
  await renderApp(path, [], url => {
    const last = url.includes('page=2');
    const name = last ? 'Final item' : 'First item';
    if (url.startsWith('/api/books/folder')) return { items: [{ book_id: 1, name, series_id: 2, directory: false }], total: 61 };
    if (url.startsWith('/api/series/search'))
      return seriesPage([seriesListItem(1, { name })], { page: last ? 2 : 1, total: 31, has_more: !last });
    return commonReply(url);
  });
  if (path === '/collections') await click(screen.getByText('精选'));
  await screen.findByText('First item');
  fireEvent.keyDown(window, { key: 'End' });
  await screen.findByText('Final item');
  if (!path.includes('folders')) expect(screen.getByTitle('Final item')).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Home' });
  await screen.findByText('First item');
});

it.each(['/library/1?view=folders&page=-1', '/manga?view=books&size=foo&dir=bad', '/manga?view=books&metric=completed&year=0'])(
  'rejects invalid catalogue link %s',
  async path => {
    const requests = await renderApp(path, [], url =>
      url.startsWith('/api/books/') ? { total: 0, items: [] } : commonReply(url),
    );
    screen.getByText(zhCN['navigation.unknown']);
    expect(requests.filter(url => /^\/api\/books\/(folder|search)/.test(url))).toEqual([]);
  },
);

it.each(['root', 'bookmark'])('opens a UTF-8 folder with a colon from the %s', async source => {
  const name = '漫:典藏';
  const root = '/library/1?view=folders';
  const path = source === 'root' ? root : root + '&folder=' + encodeURIComponent(name);
  const folders: string[] = [];
  await renderApp(path, [], url => {
    if (!url.startsWith('/api/books/folder')) return commonReply(url);
    const folder = new URL(url, location.origin).searchParams.get('folder') ?? '';
    folders.push(folder);
    const item = folder === name ? { name: '01.cbz', directory: false, book_id: 7, series_id: 2 } : { name, directory: true };
    return { folder, items: [item], total: 1 };
  });
  if (source === 'root') await click(screen.getByText(name));
  expect(folders).toEqual(source === 'root' ? ['', name] : [name]);
  expect(screen.getByRole('link', { name: '01.cbz' }).getAttribute('href')).toBe('/reader/7');
});

it.each(['C:/private', '\n:private', '\r:private', 'A/../B', '../escape', 'A\\B', '/root'])(
  'rejects unsafe folder %j before requesting it',
  async folder => {
    const requests = await renderApp('/library/1?view=folders&folder=' + encodeURIComponent(folder), []);
    screen.getByText(zhCN['navigation.unknown']);
    expect(requests.filter(url => url.startsWith('/api/books/folder'))).toEqual([]);
  },
);

it.each(['unscanned', 'empty'] as const)('folder root distinguishes %s', async state => {
  await renderApp('/library/1?view=folders', [], url =>
    url.startsWith('/api/books/folder') ? { total: 0, items: [], empty_library: state } : commonReply(url),
  );
  screen.getByText(zhCN[`navigation.${state}`]);
  screen.getByText(zhCN['navigation.contact']);
});

it('folder displays the server explanation and offers recovery', async () => {
  await renderApp('/library/1?view=folders&folder=old', [], url =>
    url.startsWith('/api/books/folder')
      ? jsonResponse({ code: 'book_not_found', error: '这个目录已失效' }, { status: 404 })
      : commonReply(url),
  );
  screen.getByText('这个目录已失效');
  screen.getByText(zhCN['folder.root']);
});

it.each(['/', '/libraries'])('restores library search on Back at %s and shares the sidebar result', async path => {
  function Back() {
    const navigate = useNavigate();
    return <button onClick={() => navigate(-1)}>Previous</button>;
  }
  let supplied = false;
  await renderApp(
    path,
    [path],
    url => {
      if (url === '/api/libraries') {
        if (supplied) return jsonResponse({ code: 'internal' }, { status: 500 });
        supplied = true;
      }
      if (url === '/api/preferences/home') return { modules: ['libraries'] };
      return commonReply(url);
    },
    <Back />,
  );
  const page = within(screen.getByRole('main'));
  const input = page.getByRole('searchbox');
  if (path === '/') await click(page.getByText('展开全部'));
  fireEvent.change(input, { target: { value: 'library 7' } });
  await click(
    within(page.getByRole('region', { name: path === '/' ? '我的资料库' : '全部资料库' })).getByRole('link', {
      name: 'My library 7',
    }),
  );
  await click(screen.getByText('Previous'));
  expect(page.getByRole<HTMLInputElement>('searchbox').value).toBe('library 7');
  await click(page.getByText('清除搜索'));
  within(page.getByRole('region', { name: path === '/' ? '我的资料库' : '全部资料库' })).getByRole('link', {
    name: 'My library 7',
  });
  await click(screen.getByText('go ' + path));
  expect(page.getByRole<HTMLInputElement>('searchbox').value).toBe('');
});

it.each(['/library/1', '/series/1'])('Esc closes account before selection at %s', async path => {
  await renderApp(path, [], url =>
    url === '/api/series/1/context'
      ? seriesContext(1, { books: [bookView(1)] })
      : url.startsWith('/api/series/search?')
        ? seriesPage([seriesListItem(1)])
        : commonReply(url),
  );
  const series = path.startsWith('/series');
  await click(screen.getByText(series ? '进入批量选择' : '批量操作'));
  await click(screen.getByRole('button', { name: '账户' }));
  screen.getByText('个人偏好');
  fireEvent.keyDown(document.body, { key: 'Escape', isComposing: true });
  screen.getByText('个人偏好');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByText('个人偏好')).toBeNull();
  screen.getByText(series ? '退出批量选择' : '取消选择');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  screen.getByText(series ? '进入批量选择' : '批量操作');
});

it('a removed volume explains the missing target and returns to the whole directory', async () => {
  await renderApp('/series/1?volume=Removed', [], url =>
    url === '/api/series/1/context' ? seriesContext(1, { books: [bookView(1, { name: 'Survivor' })] }) : commonReply(url),
  );
  screen.getByText('找不到这个分卷，可能已被移除。');
  await click(screen.getByRole('button', { name: '返回系列目录' }));
  screen.getByText('Survivor');
});

it.each(['list', 'manual', 'smart'])('collections %s shows failure until a successful retry', async kind => {
  let fail = true;
  const failure = () => jsonResponse({ code: 'internal', error: '读取失败，请重试' }, { status: 500 });
  await renderApp('/collections', [], url => {
    if (url === '/api/collection-views')
      return kind === 'list' && fail
        ? failure()
        : [collectionView(7, kind === 'smart' ? { kind: 'smart', view_id: 'smart:7' } : {})];
    if (url.includes('/7/series'))
      return fail
        ? failure()
        : kind === 'manual'
          ? [collectionSeriesItem(8, { series_name: 'Returned' })]
          : { items: [seriesListItem(8, { name: 'Returned' })], total: 1, limit: 30 };
    return commonReply(url);
  });
  if (kind !== 'list') await click(screen.getByText('合集7'));
  screen.getByText('读取失败，请重试');
  for (const text of ['还没有合集', '合集暂无系列', '暂无符合书架规则的系列']) expect(screen.queryByText(text)).toBeNull();
  fail = false;
  await click(screen.getByText('重试'));
  screen.getByText(kind === 'list' ? '合集7' : 'Returned');
});

it.each(['/favorites', '/library/1'])('shows server errors at %s', async path => {
  await renderApp(path, [], url =>
    url.includes('personalFavorites=true') || url.includes('/smart-filters/')
      ? jsonResponse({ code: 'internal', error: '服务器未能读取此清单' }, { status: 500 })
      : commonReply(url),
  );
  if (path.startsWith('/library')) await click(screen.getByText(/^智能书架/));
  screen.getByText('服务器未能读取此清单');
});

it.each(['append', 'smart', 'manual'])('retains members and retries the failed %s request', async mode => {
  const urls: string[] = [];
  const smart = mode !== 'manual';
  await renderApp('/collections', [], url => {
    if (url === '/api/collection-views') return [collectionView(7, smart ? { kind: 'smart', view_id: 'smart:7' } : {})];
    if (!url.includes('/7/series')) return commonReply(url);
    urls.push(url);
    if (urls.length === 2) return jsonResponse({ code: 'internal', error: '无法载入新成员' }, { status: 500 });
    const name = urls.length === 1 ? 'First' : 'Recovered';
    return smart ? { items: [seriesListItem(urls.length, { name })], total: 2, limit: 1 }
      : [collectionSeriesItem(8, { series_name: name })];
  });
  await click(screen.getByText('合集7'));
  screen.getByText('First');
  if (mode === 'append') await click(screen.getByText('加载更多'));
  else await act(async () => { Source.instances[0].onmessage?.({ data: 'refresh:{}' }); });
  expect(urls).toHaveLength(2);
  screen.getByText('First');
  screen.getByText('无法载入新成员');
  await click(screen.getByText('重试'));
  expect(urls[2]).toBe(urls[1]);
  screen.getByText('Recovered');
  expect(Boolean(screen.queryByText('First'))).toBe(mode === 'append');
  expect(screen.queryByText('无法载入新成员')).toBeNull();
});
