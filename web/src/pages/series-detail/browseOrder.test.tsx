/**
 * @vitest-environment jsdom
 *
 * 守系列详情页的「浏览排序」：普通读者也能在本地切换排序维度与正/倒序，不发额外请求、不改 URL、
 * 按系列存进浏览器 localStorage，并且绝不改变阅读器与继续阅读所依赖的服务端系列书序。
 */

import { DevicePreferences, devicePreferences } from '../../session/devicePreferences';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

import { AuthProvider, useAuth } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { useReaderSiblings } from '../book-reader/useReaderSiblings';
import { fetchStub } from '../../test/fetchStub';
import { bookView, seriesContext, volumeSummary } from '../../test/fixtures';
import SeriesDetailPage from './index';

function AuthAndLocationProbe() {
  const { loading, isAdmin } = useAuth();
  const location = useLocation();
  return (
    <>
      <span data-testid="auth-probe">{loading ? '加载中' : isAdmin ? '管理员' : '普通用户'}</span>
      <span data-testid="location-search">{location.search}</span>
    </>
  );
}

// 服务端书序：A(101) -> B(102) -> C(103) -> D(104)
// 名称自然序：第1话(104) -> 第2话(102) -> 第10话(101) -> 第12话(103)
// 修改时间序：103(01-01) -> 101(01-05) 与 104(01-05) 并列(并列回退服务端序: 101 在 104 前) -> 102(01-10)
const STANDALONE_BOOKS = [
  bookView(101, { name: '第10话.cbz', title: '第10话', file_modified_at: '2026-01-05T00:00:00Z' }),
  bookView(102, { name: '第2话.cbz', title: '第2话', file_modified_at: '2026-01-10T00:00:00Z' }),
  bookView(103, { name: '第12话.cbz', title: '第12话', file_modified_at: '2026-01-01T00:00:00Z' }),
  bookView(104, { name: '第1话.cbz', title: '第1话', file_modified_at: '2026-01-05T00:00:00Z' }),
];

const VOL1_A = bookView(201, { name: '01.cbz', title: '第1话', volume: '第1卷', file_modified_at: '2026-02-02T00:00:00Z' });
const VOL1_B = bookView(202, { name: '02.cbz', title: '第2话', volume: '第1卷', file_modified_at: '2026-02-01T00:00:00Z' });
const VOL2_A = bookView(203, { name: '03.cbz', title: '第3话', volume: '第2卷', file_modified_at: '2026-02-03T00:00:00Z' });
const VOL2_B = bookView(204, { name: '04.cbz', title: '第4话', volume: '第2卷', file_modified_at: '2026-02-04T00:00:00Z' });
const MULTI_STANDALONE_A = bookView(205, { name: 'sp1.cbz', title: '番外1', file_modified_at: '2026-02-05T00:00:00Z' });
const MULTI_STANDALONE_B = bookView(206, { name: 'sp2.cbz', title: '番外2', file_modified_at: '2026-02-06T00:00:00Z' });

const MULTI_VOLUME_CONTEXT = seriesContext(2, {
  books: [VOL1_A, VOL1_B, VOL2_A, VOL2_B, MULTI_STANDALONE_A, MULTI_STANDALONE_B],
  volumes: [
    volumeSummary('第1卷', [VOL1_A, VOL1_B]),
    volumeSummary('第2卷', [VOL2_A, VOL2_B]),
  ],
});

function mockSeriesApi(seriesId: number, context: ReturnType<typeof seriesContext>, role: 'regular' | 'admin' = 'regular') {
  return fetchStub()
    .on('GET', '/api/auth/status', {
      setup_required: false,
      authenticated: true,
      csrf_token: 'csrf',
      user: { id: 1, username: role, role, display_name: role, must_change_password: false },
    })
    .on('GET', '/api/metadata/providers', [])
    .on('GET', `/api/series/${seriesId}/context`, context)
    .on('GET', `/api/series/${seriesId}/franchise`, []);
}

async function renderSeriesPage(initialEntry: string, role: 'regular' | 'admin' = 'regular', owner = '1') {
  const rendered = render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <AuthProvider>
            <AuthAndLocationProbe />
            <Routes>
              <Route path="/series/:seriesId" element={<DevicePreferences.Provider value={devicePreferences(owner)}><SeriesDetailPage /></DevicePreferences.Provider>} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
  await screen.findByText(role === 'admin' ? '管理员' : '普通用户');
  await screen.findByText('进入批量选择');
  return rendered;
}

function bookCardHrefs(): string[] {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="/reader/"]'))
    .map((link) => link.getAttribute('href'))
    .filter((href): href is string => Boolean(href));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

describe('系列详情页浏览排序', () => {
  it('普通读者可切换系列书序、名称自然序、修改时间与正倒序，且不发请求、不改 URL', async () => {
    const stub = mockSeriesApi(1, seriesContext(1, { books: STANDALONE_BOOKS }), 'regular');
    await renderSeriesPage('/series/1', 'regular');

    const initialRequests = stub.calls.length;
    const fieldSelect = screen.getByRole('combobox', { name: '浏览排序' }) as HTMLSelectElement;
    expect(fieldSelect.value).toBe('series_order');
    expect(bookCardHrefs()).toEqual(['/reader/101', '/reader/102', '/reader/103', '/reader/104']);

    // 一键切到倒序
    fireEvent.click(screen.getByRole('button', { name: '切换为倒序' }));
    expect(bookCardHrefs()).toEqual(['/reader/104', '/reader/103', '/reader/102', '/reader/101']);

    // 切回正序再按名称自然序（第2话 排在 第10话 之前）
    fireEvent.click(screen.getByRole('button', { name: '切换为正序' }));
    fireEvent.change(fieldSelect, { target: { value: 'name' } });
    expect(bookCardHrefs()).toEqual(['/reader/104', '/reader/102', '/reader/101', '/reader/103']);

    // 名称倒序
    fireEvent.click(screen.getByRole('button', { name: '切换为倒序' }));
    expect(bookCardHrefs()).toEqual(['/reader/103', '/reader/101', '/reader/102', '/reader/104']);

    // 修改时间倒序（102 最新，101 与 104 并列回退服务端序 101 -> 104，103 最旧）
    fireEvent.change(fieldSelect, { target: { value: 'modified_at' } });
    expect(bookCardHrefs()).toEqual(['/reader/102', '/reader/101', '/reader/104', '/reader/103']);

    // 修改时间正序（103 最旧，101 与 104 并列回退服务端序 101 -> 104，102 最新）
    fireEvent.click(screen.getByRole('button', { name: '切换为正序' }));
    expect(bookCardHrefs()).toEqual(['/reader/103', '/reader/101', '/reader/104', '/reader/102']);

    // 整个过程零额外网络请求，URL 查询参数为空
    expect(stub.calls.length).toBe(initialRequests);
    expect(screen.getByTestId('location-search').textContent).toBe('');
  });

  it('多卷总览切换为倒序时同步反转分卷顺序、卷内书序与独立区顺序', async () => {
    window.localStorage.setItem('series_open_volumes_2', JSON.stringify(['第1卷', '第2卷']));
    const stub = mockSeriesApi(2, MULTI_VOLUME_CONTEXT, 'regular');
    await renderSeriesPage('/series/2', 'regular');

    const initialRequests = stub.calls.length;
    const volumeHeadings = () =>
      screen
        .getAllByRole('heading', { level: 4 })
        .map((h) => h.textContent)
        .filter((text): text is string => Boolean(text?.endsWith('卷')));

    expect(volumeHeadings()).toEqual(['第1卷', '第2卷']);
    expect(bookCardHrefs()).toEqual([
      '/reader/201', '/reader/202',
      '/reader/203', '/reader/204',
      '/reader/205', '/reader/206',
    ]);

    // 切换为倒序：分卷倒序（第2卷 -> 第1卷），各卷内书倒序，独立区书也倒序
    fireEvent.click(screen.getByRole('button', { name: '切换为倒序' }));
    expect(volumeHeadings()).toEqual(['第2卷', '第1卷']);
    expect(bookCardHrefs()).toEqual([
      '/reader/204', '/reader/203',
      '/reader/202', '/reader/201',
      '/reader/206', '/reader/205',
    ]);

    // 切到分卷网格视图时，分卷卡片顺序同样保持倒序
    const viewButtons = screen
      .getAllByRole('button')
      .filter((btn) => btn.querySelector('svg.lucide-grid-2x2, svg.lucide-grid'));
    fireEvent.click(viewButtons[0]);
    expect(volumeHeadings()).toEqual(['第2卷', '第1卷']);

    expect(stub.calls.length).toBe(initialRequests);
    expect(screen.getByTestId('location-search').textContent).toBe('');
  });

  it('单卷详情视图切换浏览排序时仅重排当前分卷内的书，且不改写 URL 查询串', async () => {
    const stub = mockSeriesApi(2, MULTI_VOLUME_CONTEXT, 'regular');
    await renderSeriesPage('/series/2?volume=%E7%AC%AC1%E5%8D%B7', 'regular');

    const initialRequests = stub.calls.length;
    expect(bookCardHrefs()).toEqual(['/reader/201', '/reader/202']);

    // 按修改时间正序：VOL1_B (02-01) 在 VOL1_A (02-02) 之前
    const fieldSelect = screen.getByRole('combobox', { name: '浏览排序' }) as HTMLSelectElement;
    fireEvent.change(fieldSelect, { target: { value: 'modified_at' } });
    expect(bookCardHrefs()).toEqual(['/reader/202', '/reader/201']);

    // 切换倒序：VOL1_A 在 VOL1_B 之前
    fireEvent.click(screen.getByRole('button', { name: '切换为倒序' }));
    expect(bookCardHrefs()).toEqual(['/reader/201', '/reader/202']);

    // 不发额外请求，且保留 ?volume=... 不追加其它参数
    expect(stub.calls.length).toBe(initialRequests);
    expect(screen.getByTestId('location-search').textContent).toBe('?volume=%E7%AC%AC1%E5%8D%B7');
  });

  it('浏览排序按系列持久化至 localStorage，重新进入同一系列自动恢复，不同系列互不影响', async () => {
    mockSeriesApi(1, seriesContext(1, { books: STANDALONE_BOOKS }), 'regular')
      .on('GET', '/api/series/2/context', MULTI_VOLUME_CONTEXT)
      .on('GET', '/api/series/2/franchise', []);

    await renderSeriesPage('/series/1', 'regular');
    const fieldSelect = screen.getByRole('combobox', { name: '浏览排序' }) as HTMLSelectElement;
    fireEvent.change(fieldSelect, { target: { value: 'modified_at' } });
    fireEvent.click(screen.getByRole('button', { name: '切换为倒序' }));
    expect(bookCardHrefs()).toEqual(['/reader/102', '/reader/101', '/reader/104', '/reader/103']);

    // 重新挂载同一系列：自动恢复「修改时间 + 倒序」
    cleanup();
    await renderSeriesPage('/series/1', 'regular');
    expect((screen.getByRole('combobox', { name: '浏览排序' }) as HTMLSelectElement).value).toBe('modified_at');
    expect(screen.getByRole('button', { name: '切换为正序' })).toBeTruthy();
    expect(bookCardHrefs()).toEqual(['/reader/102', '/reader/101', '/reader/104', '/reader/103']);

    // 进入另一系列：不受系列 1 影响，仍为默认「系列书序 + 正序」
    cleanup();
    window.localStorage.setItem('series_open_volumes_2', JSON.stringify(['第1卷', '第2卷']));
    await renderSeriesPage('/series/2', 'regular');
    expect((screen.getByRole('combobox', { name: '浏览排序' }) as HTMLSelectElement).value).toBe('series_order');
    expect(screen.getByRole('button', { name: '切换为倒序' })).toBeTruthy();
    expect(bookCardHrefs()).toEqual([
      '/reader/201', '/reader/202',
      '/reader/203', '/reader/204',
      '/reader/205', '/reader/206',
    ]);
  });

  it('localStorage 读写抛出异常或数据损坏时优雅降级，页面照常可切换浏览排序', async () => {
    window.localStorage.setItem('series_browse_order_1', '{not-valid-json');
    mockSeriesApi(1, seriesContext(1, { books: STANDALONE_BOOKS }), 'regular');
    await renderSeriesPage('/series/1', 'regular');

    expect((screen.getByRole('combobox', { name: '浏览排序' }) as HTMLSelectElement).value).toBe('series_order');
    expect(bookCardHrefs()).toEqual(['/reader/101', '/reader/102', '/reader/103', '/reader/104']);

    // 模拟隐私模式 / 存储配额异常：读取和写入都抛错，但界面不崩溃且内存切换生效
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota exceeded', 'QuotaExceededError');
    });

    cleanup();
    await renderSeriesPage('/series/1', 'regular');
    fireEvent.click(screen.getByRole('button', { name: '切换为倒序' }));
    expect(bookCardHrefs()).toEqual(['/reader/104', '/reader/103', '/reader/102', '/reader/101']);
  });

  it('切换浏览排序不影响系列继续阅读入口与阅读器同卷目录/上一本顺序', async () => {
    const contextWithContinue = seriesContext(2, {
      books: [VOL1_A, VOL1_B, VOL2_A, VOL2_B, MULTI_STANDALONE_A, MULTI_STANDALONE_B],
      volumes: [
        volumeSummary('第1卷', [VOL1_A, VOL1_B]),
        volumeSummary('第2卷', [VOL2_A, VOL2_B]),
      ],
      continue: {
        next_unread_book_id: 201,
        last_read_book_id: null,
        last_read_page: null,
        last_read_at: null,
        total_books: 6,
        read_books: 0,
        total_pages: 60,
        read_pages: 0,
      },
    });
    window.localStorage.setItem('series_open_volumes_2', JSON.stringify(['第1卷', '第2卷']));
    mockSeriesApi(2, contextWithContinue, 'regular').on('GET', '/api/book-prev/202', VOL1_A);

    await renderSeriesPage('/series/2', 'regular');
    const fieldSelect = screen.getByRole('combobox', { name: '浏览排序' }) as HTMLSelectElement;
    fireEvent.change(fieldSelect, { target: { value: 'modified_at' } });
    fireEvent.click(screen.getByRole('button', { name: '切换为倒序' }));

    // 页面卡片已按「修改时间倒序」反转，但 Hero 区的开始阅读入口仍指向服务端系列书序首本 /reader/201
    expect(screen.getByRole('link', { name: /开始阅读/ }).getAttribute('href')).toBe('/reader/201');

    // 进入阅读器后，useReaderSiblings 消费的同卷目录与上一本仍严格沿用服务端系列书序（201 -> 202）
    function ReaderSiblingsProbe() {
      const { prev, allInVolume } = useReaderSiblings({ bookId: '202', seriesId: 2, loading: false });
      return (
        <div>
          <span data-testid="reader-prev">{prev?.id ?? 'none'}</span>
          <span data-testid="reader-volume">{allInVolume.map((b) => b.id).join(',')}</span>
        </div>
      );
    }

    cleanup();
    render(
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
        <MemoryRouter initialEntries={['/reader/202']}>
          <AuthProvider>
            <ReaderSiblingsProbe />
          </AuthProvider>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await screen.findByText('201,202');
    expect(screen.getByTestId('reader-prev').textContent).toBe('201');
    expect(screen.getByTestId('reader-volume').textContent).toBe('201,202');
  });
});

it('跨卷搜索卷名、标题与话数，找不到时给出反馈', async () => {
  mockSeriesApi(2, MULTI_VOLUME_CONTEXT);
  await renderSeriesPage('/series/2?volume=第1卷');
  const input = screen.getByLabelText('搜索书名、卷名或话数');
  fireEvent.change(input, { target: { value: '第2卷' } });
  expect(bookCardHrefs()).toEqual(['/reader/203', '/reader/204']);
  fireEvent.change(input, { target: { value: '番外1' } });
  expect(bookCardHrefs()).toEqual(['/reader/205']);
  fireEvent.change(input, { target: { value: '3' } });
  expect(bookCardHrefs()).toEqual(['/reader/203']);
  fireEvent.change(input, { target: { value: '404' } });
  expect(screen.getByText('没有匹配的书')).toBeTruthy();
});

async function renderDescendingSeries(length: number) {
  const context = seriesContext(1, {
    books: Array.from({ length }, (_, i) => bookView(i + 1, { is_read: i < 2 })),
  });
  context.continue.last_read_book_id = 2;
  context.continue.next_unread_book_id = 3;
  mockSeriesApi(1, context);
  await renderSeriesPage('/series/1');
  fireEvent.click(screen.getByLabelText('切换为倒序'));
}

it('倒序千话目录按展示顺序分段', async () => {
  await renderDescendingSeries(1000);
  const range = screen.getByLabelText('跳至分段');
  expect(bookCardHrefs()[1]).toBe('/reader/1000');
  fireEvent.change(range, { target: { value: '1' } });
  expect(bookCardHrefs()[1]).toBe('/reader/950');
});

it('倒序千话目录清除筛选后定位末段的第一个未读及上次阅读', async () => {
  await renderDescendingSeries(1003);
  fireEvent.change(screen.getByLabelText('搜索书名、卷名或话数'), { target: { value: '999' } });
  fireEvent.click(screen.getByText('第一个未读'));
  expect(document.activeElement?.getAttribute('href')).toBe('/reader/3');
  fireEvent.click(screen.getByText('上次阅读'));
  expect(document.activeElement?.getAttribute('href')).toBe('/reader/2');
});

it('无历史和全部读完时说明原因', async () => {
  const context = seriesContext(2, {
    books: [VOL1_A, VOL2_A].map(book => ({ ...book, is_read: true })),
  });
  context.continue.read_books = 2;
  mockSeriesApi(2, context);
  await renderSeriesPage('/series/2');
  fireEvent.click(screen.getByText('上次阅读'));
  expect(screen.getByText('暂无阅读记录')).toBeTruthy();
  fireEvent.click(screen.getByText('第一个未读'));
  expect(screen.getByText('本系列已全部读完')).toBeTruthy();
});

it('only the first device owner inherits legacy open volumes and keeps grid and order', async () => {
  localStorage.setItem('series_open_volumes_2', JSON.stringify(['第1卷']));
  mockSeriesApi(2, MULTI_VOLUME_CONTEXT);
  const a = await renderSeriesPage('/series/2');
  expect(bookCardHrefs()).toContain('/reader/201');
  fireEvent.click(screen.getByLabelText('切换为倒序'));
  fireEvent.click(screen.getByRole('button', { name: '大图' }));
  const gridLinks = bookCardHrefs();
  a.unmount();
  const b = await renderSeriesPage('/series/2', 'regular', '2');
  screen.getByLabelText('切换为倒序');
  expect(bookCardHrefs()).not.toContain('/reader/201');
  fireEvent.click(screen.getByText('第1卷'));
  expect(bookCardHrefs()).toContain('/reader/201');
  expect(screen.queryByLabelText('返回系列目录')).toBeNull();
  b.unmount();
  await renderSeriesPage('/series/2');
  screen.getByLabelText('切换为正序');
  expect(bookCardHrefs()).toEqual(gridLinks);
  fireEvent.click(screen.getByText('第1卷'));
  await screen.findByLabelText('返回系列目录');
});
