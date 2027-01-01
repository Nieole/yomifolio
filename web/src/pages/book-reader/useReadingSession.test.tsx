/**
 * @vitest-environment jsdom
 *
 * 守阅读会话对读者许下的几件事：打开一本书回到上次读到的那页，读者看到的页就是上报的页，断网与网络失败时的进度
 * 进离线队列、恢复连网后照原样回传，读到末尾接着打开下一本，取不到书时说出原因而不是转圈。破了的表现都不报错：
 * 换设备回来落在别处、离线读过的进度丢掉、读完一本停在原地、黑屏。
 */

import type { PropsWithChildren } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, type Location } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RefusalCode, StorageFailure } from '../../api/generated';
import { loadLocaleMessages, LocaleProvider, translateInLocale } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { getQueuedOfflineProgress, queueOfflineProgress } from '../../features/offline/offlineReader';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { stubCacheStorage } from '../../test/fakeCacheStorage';
import { fetchStub, jsonResponse, networkError, responseHandled, timeoutError, type FetchStub, type StubReply } from '../../test/fetchStub';
import { bookView, seriesContext, volumeSummary } from '../../test/fixtures';
import { PREFERENCE_KEYS } from '../../utils/browserPreferences';
import { useReaderPreferences } from './useReaderPreferences';
import { useReadingSession } from './useReadingSession';

const PAGE_IMAGE = /^\/api\/pages\/\d+\/\d+/;

// imageRequests 按到达顺序记下页图请求的地址。
let imageRequests: string[] = [];

// stubBook 应答打开第 id 本书要发的读：页清单、书信息、下一本与前后书、系列上下文；页图请求不经 fetchStub，
// 直接给一张假图。没给的前后书按「没有」回 404，系列上下文是一个空系列。
function stubBook(id: number, replies: { pages: StubReply; info: StubReply; next?: StubReply; prev?: StubReply }): FetchStub {
  const stub = fetchStub()
    .on('GET', /^\/api\/series\/\d+\/context$/, (req) => seriesContext(Number(req.path.split('/')[3])))
    .on('GET', `/api/pages/${id}`, replies.pages)
    .on('GET', `/api/book-info/${id}`, replies.info)
    .on('GET', `/api/book-next/${id}`, replies.next ?? new Response(JSON.stringify({ error: 'no next book' }), { status: 404 }))
    .on('GET', `/api/book-prev/${id}`, replies.prev ?? new Response(JSON.stringify({ error: 'no previous book' }), { status: 404 }));
  const apiFetch = stub.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (!PAGE_IMAGE.test(String(input))) return apiFetch(input, init);
    imageRequests.push(String(input));
    return Promise.resolve({ ok: true, status: 200, blob: async () => ({}) } as unknown as Response);
  });
  return stub;
}

function pages(count: number) {
  return Array.from({ length: count }, (_, index) => ({ number: index + 1 }));
}

// identity 是应用会话的身份：换了它就是换了账号，会话里的阅读器随之重挂。readerOpen 为 false 就是关了阅读器、会话还在。
let identity = '1:regular';
let readerOpen = true;

// readerLocation 是阅读器所在的地址：打开下一本就是换到它的地址。
let readerLocation: Location;
function LocationProbe() {
  readerLocation = useLocation();
  return null;
}

function Providers({ children }: PropsWithChildren) {
  return (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ApplicationSessionProvider identity={identity} isAdmin={false}>
        <MemoryRouter initialEntries={['/reader/42']}>
          {readerOpen ? children : null}
          <LocationProbe />
        </MemoryRouter>
      </ApplicationSessionProvider>
    </LocaleProvider>
  );
}

// renderSession 打开第 42 本书的阅读会话；偏好照设备上存的读。
function renderSession() {
  return renderHook(() => useReadingSession({ bookId: '42', preferences: useReaderPreferences() }), { wrapper: Providers });
}

// translateInLocale 只读已进缓存的词条表，没预热就会原样回吐 key。
beforeAll(async () => {
  await loadLocaleMessages('zh-CN');
});

beforeEach(() => {
  imageRequests = [];
  identity = '1:regular';
  readerOpen = true;
  vi.stubGlobal('EventSource', class { close() {} });
  localStorage.clear();
  localStorage.setItem(PREFERENCE_KEYS.readMode, JSON.stringify('paged'));
  localStorage.setItem(PREFERENCE_KEYS.preloadCount, JSON.stringify(0));
  let urlSeq = 0;
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() {
      urlSeq += 1;
      return `blob:mock/${urlSeq}`;
    }

    static revokeObjectURL() {}
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('恢复位置', () => {
  it('打开一本书，回到上次读到的那一页', async () => {
    stubBook(42, { pages: pages(4), info: bookView(42, { series_id: 7, title: '第三卷', volume: '第3卷', page_count: 4, last_read_page: 3 }) });

    const { result } = renderSession();

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.pageIndex).toBe(2);
    expect(result.current.pageCount).toBe(4);
    expect(result.current.title).toBe('第三卷');
    expect(result.current.volume).toBe('第3卷');
  });

  it('读完的书（没有页号的完成记录）从第一页开始', async () => {
    stubBook(42, { pages: pages(5), info: bookView(42, { page_count: 0, last_read_page: null, is_read: true }) });

    const { result } = renderSession();

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.pageIndex).toBe(0);
  });
});

// 进度在翻页停下 1 秒后才上报，等它要给足期限。
const REPORT_WAIT = { timeout: 5000 };

function reportedPages(stub: FetchStub, bookId = 42) {
  return stub.requests('POST', `/api/books/${bookId}/progress`).map((req) => (req.body as { page: number }).page);
}

// stubReading 在 stubBook 之上应答进度上报。
function stubReading(info: Parameters<typeof bookView>[1], count = 4, progress: StubReply = {}) {
  return stubBook(42, { pages: pages(count), info: bookView(42, { page_count: count, ...info }) })
    .on('POST', '/api/books/42/progress', progress);
}

describe('取页图', () => {
  it('当前页取回后就有页图，还没取的页没有；地址按当前取图参数', async () => {
    localStorage.setItem(PREFERENCE_KEYS.readerImageFormat, JSON.stringify('webp'));
    stubBook(42, { pages: pages(4), info: bookView(42, { last_read_page: 2 }) });
    const { result } = renderSession();

    await waitFor(() => expect(result.current.pageImage(1)).toMatch(/^blob:/));
    expect(result.current.pageImage(2)).toBeUndefined();
    expect(result.current.pageImageUrl(2)).toBe('/api/pages/42/3?format=webp&q=82');
  });

  // 页号由页清单里的位置定（后端契约 TestPageListNumbersArePositionsInReadingOrder），阅读器只认下标：清单里的
  // number 写成什么、按什么排，都不改变第几页去取哪张图。
  it('页清单的 number 不参与取图：下标 i 的页图按页号 i + 1 取，页清单照服务端给的顺序', async () => {
    stubBook(42, { pages: [{ number: 30 }, { number: 10 }, { number: 20 }], info: bookView(42, { last_read_page: 2 }) });
    const { result } = renderSession();

    await waitFor(() => expect(result.current.pageImage(1)).toMatch(/^blob:/));
    expect(result.current.pageCount).toBe(3);
    expect(imageRequests.map((url) => url.split('?')[0])).toEqual(['/api/pages/42/2']);
    expect(result.current.pageImageUrl(2).split('?')[0]).toBe('/api/pages/42/3');
    expect(result.current.pageImage(0)).toBeUndefined();
  });

  it('条漫只留渲染着的页与前后余量的页图', async () => {
    localStorage.setItem(PREFERENCE_KEYS.readMode, JSON.stringify('webtoon'));
    stubBook(42, { pages: pages(10), info: bookView(42, { last_read_page: 1 }) });
    const { result } = renderSession();
    await waitFor(() => expect(result.current.pageImage(0)).toMatch(/^blob:/));

    act(() => result.current.reportRenderedRange(5, 6));

    expect(result.current.pageImage(0)).toBeUndefined();
  });
});

describe('翻页回报', { timeout: 20000 }, () => {
  it('停在哪一页就上报哪一页：打开时上报恢复到的页，翻页后上报新的一页', async () => {
    const stub = stubReading({ last_read_page: 2 });
    const { result } = renderSession();
    await waitFor(() => expect(reportedPages(stub)).toEqual([2]), REPORT_WAIT);

    act(() => result.current.next());

    expect(result.current.pageIndex).toBe(2);
    await waitFor(() => expect(reportedPages(stub)).toEqual([2, 3]), REPORT_WAIT);
  });

  it('连续翻页只上报停下来的那一页', async () => {
    const stub = stubReading({ last_read_page: 1 });
    const { result } = renderSession();
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.next();
      result.current.next();
    });
    act(() => result.current.last());

    await waitFor(() => expect(reportedPages(stub)).toEqual([4]), REPORT_WAIT);
  });

  it('双页翻页时上报跨页里靠后的那一页', async () => {
    localStorage.setItem(PREFERENCE_KEYS.doublePage, JSON.stringify(true));
    const stub = stubReading({ last_read_page: 3 });
    renderSession();

    await waitFor(() => expect(reportedPages(stub)).toEqual([4]), REPORT_WAIT);
  });

  it('条漫回报看到的那一页，上报的就是它', async () => {
    localStorage.setItem(PREFERENCE_KEYS.readMode, JSON.stringify('webtoon'));
    const stub = stubReading({ last_read_page: 1 });
    const { result } = renderSession();
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.reportVisiblePage(2));

    await waitFor(() => expect(reportedPages(stub)).toEqual([3]), REPORT_WAIT);
  });

  it('跳到书签的页号，落在那一页并上报它', async () => {
    const stub = stubReading({ last_read_page: 1 });
    const { result } = renderSession();
    await waitFor(() => expect(result.current.loading).toBe(false));

    let landed = -1;
    act(() => { landed = result.current.jumpToPage(3); });

    expect(landed).toBe(2);
    await waitFor(() => expect(reportedPages(stub)).toEqual([3]), REPORT_WAIT);
  });
});

describe('相邻书与下一本', () => {
  const book = (id: number, fields: Parameters<typeof bookView>[1] = {}) => bookView(id, { series_id: 7, volume: '1', ...fields });

  it('列出上一本与下一本，卷内列表是服务端那一卷的书、按服务端的书序', async () => {
    // 服务端把「 第二巻」与「第二巻」并成一卷，卷内 41 在 42 前；本书卷名是原值。
    const spaced = book(41, { name: 'b.cbz', title: '第1话', volume: ' 第二巻' });
    const plain = book(42, { name: 'a.cbz', title: '第2话', volume: '第二巻' });
    const other = book(43, { name: 'c.cbz', volume: '第十巻' });
    const stub = stubBook(42, { pages: pages(2), info: plain, prev: spaced, next: other })
      .on('GET', '/api/series/7/context', seriesContext(7, {
        books: [spaced, plain, other],
        volumes: [volumeSummary('第二巻', [spaced, plain]), volumeSummary('第十巻', [other])],
      }));

    const { result } = renderSession();

    await waitFor(() => expect(result.current.destinations.allInVolume).toHaveLength(2));
    expect(result.current.destinations.allInVolume.map((entry) => [entry.id, entry.title])).toEqual([[41, '第1话'], [42, '第2话']]);
    await waitFor(() => expect(result.current.destinations.next?.id).toBe(43));
    expect(result.current.destinations.prev).toEqual({ id: 41, name: 'b.cbz', title: '第1话', volume: ' 第二巻' });
    expect(result.current.destinations.seriesId).toBe(7);
    // 下一本既给按钮显示，也是续读与预取的那一本：只问一次。
    expect(stub.requests('GET', '/api/book-next/42')).toHaveLength(1);
  });

  it('404 就是没有上一本或下一本，不当成故障记日志', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stub = stubBook(42, { pages: pages(2), info: book(42) });
    const { result } = renderSession();

    // 上一本与下一本的读在书落地后一起发出：等到上一本那条发出，两条就都在途了。
    await waitFor(() => expect(stub.requests('GET', '/api/book-prev/42')).toHaveLength(1));
    await Promise.all(stub.requests('GET', /^\/api\/book-(prev|next)\/42$/).map(responseHandled));
    expect(result.current.destinations.prev).toBeNull();
    expect(result.current.destinations.next).toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });

  it('别的失败同样不列前后书，但要记日志', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubBook(42, { pages: pages(2), info: book(42), prev: jsonResponse({ error: 'boom' }, { status: 500 }), next: networkError() });
    const { result } = renderSession();

    await waitFor(() => expect(logged.mock.calls.map(([message]) => message)).toEqual(expect.arrayContaining([
      'Failed to load previous book', 'Failed to load next book',
    ])));
    expect(result.current.destinations.prev).toBeNull();
    expect(result.current.destinations.next).toBeNull();
  });

  it('读到末尾再往后翻，打开下一本', async () => {
    stubBook(42, { pages: pages(2), info: book(42, { last_read_page: 2 }), next: book(43) });
    const { result } = renderSession();
    await waitFor(() => expect(result.current.destinations.next?.id).toBe(43));

    act(() => result.current.next());

    expect(readerLocation.pathname).toBe('/reader/43');
  });

  it('没有下一本时停在末页', async () => {
    const stub = stubBook(42, { pages: pages(2), info: book(42, { last_read_page: 2 }) });
    const { result } = renderSession();
    await waitFor(() => expect(stub.requests('GET', '/api/book-next/42')).not.toHaveLength(0));
    await Promise.all(stub.requests('GET', '/api/book-next/42').map(responseHandled));

    act(() => result.current.next());

    expect(result.current.pageIndex).toBe(1);
    expect(readerLocation.pathname).toBe('/reader/42');
  });

  it('打开章节列表里的另一本', async () => {
    stubBook(42, { pages: pages(2), info: book(42) });
    const { result } = renderSession();
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.destinations.open(41));

    expect(readerLocation.pathname).toBe('/reader/41');
  });
});

describe('进度上报与离线排队', { timeout: 20000 }, () => {
  beforeEach(() => {
    stubCacheStorage();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function offline() {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  }

  // 读到的时刻是阅读事实的一部分：本地零点前读到的那页，不论在线上报、断网排队还是网络失败后排队，都记在那一刻。
  it.each(['online', 'offline', 'network-failure'] as const)('零点前读到的那一页经 %s 记下的仍是那一刻', async (transport) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-26T23:59:59.999+08:00'));
    if (transport === 'offline') offline();
    if (transport === 'network-failure') vi.spyOn(console, 'error').mockImplementation(() => {});
    const stub = stubReading({ last_read_page: 2 }, 4, transport === 'network-failure' ? networkError() : {});
    const { result } = renderSession();

    if (transport === 'online') {
      await waitFor(() => expect(result.current.progress.status).toBe('synced'), REPORT_WAIT);
    } else {
      await waitFor(() => expect(result.current.progress.status).toBe('offline-queued'), REPORT_WAIT);
      expect(result.current.progress.queuedPage).toBe(2);
      expect(getQueuedOfflineProgress('42')).toMatchObject({ page: 2, title: bookView(42).name, updatedAt: '2026-10-26T15:59:59.999Z' });
    }
    if (transport === 'offline') expect(stub.requests('POST', /./)).toEqual([]);
    else expect(stub.requests('POST', '/api/books/42/progress').map((req) => req.body)).toEqual([{ page: 2, updated_at: '2026-10-26T15:59:59.999Z' }]);
  });

  it('超时也是拿不到响应，进离线队列', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubReading({ last_read_page: 2 }, 4, timeoutError());
    const { result } = renderSession();

    await waitFor(() => expect(result.current.progress.status).toBe('offline-queued'), REPORT_WAIT);
    expect(getQueuedOfflineProgress('42')?.page).toBe(2);
  });

  it('后端答了错误的上报不进离线队列', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stub = stubReading({ last_read_page: 2 }, 4, jsonResponse({ error: 'boom' }, { status: 500 }));
    const { result } = renderSession();

    await waitFor(() => expect(reportedPages(stub)).toEqual([2]), REPORT_WAIT);
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(result.current.progress.status).toBe('idle');
    expect(getQueuedOfflineProgress('42')).toBeNull();
  });

  it('同一页后来又读到，是另一条阅读事实', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-26T10:00:00+08:00'));
    const stub = stubReading({ last_read_page: 2 });
    const { result } = renderSession();
    await waitFor(() => expect(reportedPages(stub)).toEqual([2]), REPORT_WAIT);

    vi.setSystemTime(new Date('2026-10-26T10:00:05+08:00'));
    act(() => result.current.next());
    act(() => result.current.prev());

    await waitFor(() => expect(reportedPages(stub)).toEqual([2, 2]), REPORT_WAIT);
    expect(stub.requests('POST', '/api/books/42/progress').map((req) => req.body)).toEqual([
      { page: 2, updated_at: '2026-10-26T02:00:00.000Z' },
      { page: 2, updated_at: '2026-10-26T02:00:05.000Z' },
    ]);
  });

  // 局域网里走纯 HTTP 不是安全上下文：浏览器给 getRandomValues，不给 randomUUID，事实标识照样要合规。
  it('断网时读到的进度，恢复连网后连同读到的时刻与事实标识回传', async () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    offline();
    const stub = stubReading({ last_read_page: 2 })
      .on('POST', '/api/books/bulk-progress/sync', { results: [{ book_id: 42, status: 'updated' }] });
    const { result } = renderSession();
    await waitFor(() => expect(result.current.progress.queuedPage).toBe(2), REPORT_WAIT);
    const fact = getQueuedOfflineProgress('42');

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });

    await waitFor(() => expect(result.current.progress.queuedPage).toBeNull());
    expect(result.current.progress.online).toBe(true);
    expect(stub.requests('POST', '/api/books/bulk-progress/sync').map((req) => req.body)).toEqual([{ items: [
      { book_id: 42, page: 2, updated_at: fact?.updatedAt, fact_id: expect.stringMatching(/^[\x20-\x7e]{1,128}$/) },
    ] }]);
    expect(getQueuedOfflineProgress('42')).toBeNull();
  });

  // failLateReport 让第一次上报挂住，leave 之后才以断网失败；之后的上报照常成功。
  async function failLateReport(leave: (view: ReturnType<typeof renderSession>) => void) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const late = Promise.withResolvers<Response>();
    let reports = 0;
    const stub = stubReading({ last_read_page: 2 }, 4, () => (reports++ === 0 ? late.promise : {}));
    const view = renderSession();
    await waitFor(() => expect(reportedPages(stub)).toEqual([2]), REPORT_WAIT);
    leave(view);
    await act(async () => late.reject(new TypeError('Failed to fetch')));
  }

  it('关了阅读器之后才失败的上报照样进离线队列', async () => {
    await failLateReport((view) => {
      readerOpen = false;
      view.rerender();
    });

    expect(getQueuedOfflineProgress('42')?.page).toBe(2);
  });

  it('换了账号之后才失败的上报不记到下一个账号的离线队列里', async () => {
    await failLateReport((view) => {
      identity = '2:regular';
      view.rerender();
    });

    expect(getQueuedOfflineProgress('42')).toBeNull();
  });
});

// 后端在盘掉了、文件没了、归档打不开时下发的拒绝：code 加上指名资料库与文件的详情（storage_diagnosis.go）。
function storageRefusal(status: number, code: RefusalCode, detail: Partial<StorageFailure>) {
  return jsonResponse({ code, error: '服务端说明', library_id: 4, library_name: 'dmzj', library_path: 'G:\\dmzj', path: 'G:\\dmzj\\S\\v01.zip', ...detail }, { status });
}

describe('打不开书', () => {
  it.each([
    {
      name: '存储离线时指名是哪个资料库',
      replies: { pages: storageRefusal(503, 'storage_offline', {}), info: bookView(42) },
      expected: () => translateInLocale('zh-CN', 'storage.error.offline', { name: 'dmzj', path: 'G:\\dmzj' }),
    },
    {
      name: '单本文件缺失说的是那个文件',
      replies: { pages: storageRefusal(404, 'file_missing', { path: 'E:\\b\\S\\v01.zip' }), info: bookView(42) },
      expected: () => translateInLocale('zh-CN', 'storage.error.fileMissing', { path: 'E:\\b\\S\\v01.zip' }),
    },
    {
      name: '归档损坏是第三种说法',
      replies: { pages: storageRefusal(422, 'archive_unreadable', { path: 'E:\\m\\S\\v01.cbz' }), info: bookView(42) },
      expected: () => translateInLocale('zh-CN', 'storage.error.archiveUnreadable', { path: 'E:\\m\\S\\v01.cbz' }),
    },
    {
      name: '书信息那条腿失败也一样',
      replies: { pages: pages(1), info: storageRefusal(503, 'storage_offline', {}) },
      expected: () => translateInLocale('zh-CN', 'storage.error.offline', { name: 'dmzj', path: 'G:\\dmzj' }),
    },
    {
      name: '不是存储失败时照后端的 error 说',
      replies: { pages: jsonResponse({ error: '服务端说明' }, { status: 500 }), info: bookView(42) },
      expected: () => '服务端说明',
    },
    {
      name: '后端没给 error 就用本地化的「加载失败」',
      replies: { pages: new Response('Internal Server Error', { status: 500 }), info: bookView(42) },
      expected: () => zhCN['reader.error.loadFailed'],
    },
    {
      name: '断网也用本地化的「加载失败」',
      replies: { pages: networkError(), info: bookView(42) },
      expected: () => zhCN['reader.error.loadFailed'],
    },
    {
      name: '一页都没有的书说没有页',
      replies: { pages: [], info: bookView(42, { page_count: 0 }) },
      expected: () => zhCN['reader.error.noPages'],
    },
  ])('$name，并结束加载态', async ({ replies, expected }) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubBook(42, replies);

    const { result } = renderSession();

    // 加载态必须结束：阅读器先判加载再判错误，挂着加载态就只画转圈，错误界面一次也渲染不到。
    await waitFor(() => expect(result.current.error).toBe(expected()));
    expect(result.current.loading).toBe(false);
  });
});

it('断网刷新时从待同步页继续，不用下载时的旧页覆盖进度', async () => {
  queueOfflineProgress('42', 4);
  const stub = stubBook(42, { pages: pages(5), info: bookView(42, { last_read_page: 1 }) });
  const { result } = renderHook(() => useReadingSession({
    bookId: '42', preferences: useReaderPreferences(), unreachable: true,
  }), { wrapper: Providers });
  await waitFor(() => expect(result.current.pageCount).toBe(5));
  expect(result.current.pageIndex).toBe(3);
  expect(stub.requests('POST', /./)).toEqual([]);
});
