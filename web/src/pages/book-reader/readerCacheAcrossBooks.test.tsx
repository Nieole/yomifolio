/**
 * @vitest-environment jsdom
 *
 * 守阅读器级页图缓存：切书是新的页面实例（mm-adr-0021），预取好的下一本不能随旧实例一起丢掉，
 * 否则读完一本翻到下一本要重新取页清单、书信息与页图，连续阅读被转圈打断。缓存又只保留当前与下一本，
 * 离开阅读器就整份清空——Object URL 不 revoke 不会被回收，切过几本就积下几百 MB 且不报错。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import BookReader from '../BookReader';
import { PREFERENCE_KEYS } from '../../utils/browserPreferences';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { bookView, seriesContext } from '../../test/fixtures';

vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: false }) }));

// 离线那一层整层替掉：本文件测的是页图缓存，不需要 Cache Storage。
vi.mock('../../features/offline/offlineReader', () => ({
  supportsOfflineReaderCache: () => false,
  cacheBookForOffline: vi.fn(),
  deleteOfflineBook: vi.fn(),
  getOfflineBookStatus: async () => null,
  getQueuedOfflineProgress: () => null,
  queueOfflineProgress: () => {},
  syncQueuedOfflineProgress: async () => ({ synced: 0, failed: 0, remaining: 0 }),
}));

// 系列 7 里四本书依次相接，每本两页。
const LAST_BOOK = 4;
const PAGE_IMAGE = /^\/api\/pages\/(\d+)\/(\d+)/;

// imageRequests 按到达顺序记下页图请求的路径（不含查询串）；页图请求不带语言头，不归 fetchStub 管。
let imageRequests: string[] = [];
// created 把每个 Object URL 对到它装的那张页图的路径；revoked 记下被撤销的 Object URL。
let created: Map<string, string>;
let revoked: Set<string>;

function stubLibrary(): FetchStub {
  const stub = fetchStub()
    .on('GET', /^\/api\/pages\/\d+$/, [{ number: 1 }, { number: 2 }])
    .on('GET', /^\/api\/book-info\/\d+$/, (req) => {
      const id = Number(req.path.split('/').at(-1));
      return bookView(id, { series_id: 7, title: `Book ${id}`, page_count: 2, last_read_page: 1 });
    })
    .on('GET', /^\/api\/book-(next|prev)\/\d+$/, (req) => {
      const [, direction, id] = /^\/api\/book-(next|prev)\/(\d+)$/.exec(req.path)!;
      const sibling = Number(id) + (direction === 'next' ? 1 : -1);
      if (sibling < 1 || sibling > LAST_BOOK) {
        return jsonResponse({ code: 'no_next_book', error: '没有了' }, { status: 404 });
      }
      return bookView(sibling, { series_id: 7, title: `Book ${sibling}` });
    })
    .on('GET', '/api/series/7/context', seriesContext(7, {
      books: [1, 2, 3, 4].map((id) => bookView(id, { series_id: 7, title: `Book ${id}` })),
    }))
    .on('GET', /^\/api\/books\/\d+\/bookmarks$/, [])
    .on('POST', /^\/api\/books\/\d+\/(progress|reading-time)$/, {});
  const apiFetch = stub.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!PAGE_IMAGE.test(url)) return apiFetch(input, init);
    const path = url.split('?')[0];
    imageRequests.push(path);
    return Promise.resolve({ ok: true, status: 200, blob: async () => ({ path }) } as unknown as Response);
  });
  return stub;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PREFERENCE_KEYS.readMode, JSON.stringify('paged'));
  // 读到第 1 页（共 2 页）时还剩 1 页，预取 3 页就会伸进下一本的前两页。
  localStorage.setItem(PREFERENCE_KEYS.preloadCount, JSON.stringify(3));
  imageRequests = [];
  created = new Map();
  revoked = new Set();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL(blob: { path: string }) {
      const objectUrl = `blob:mock/${created.size + 1}`;
      created.set(objectUrl, blob.path);
      return objectUrl;
    }

    static revokeObjectURL(objectUrl: string) {
      revoked.add(objectUrl);
    }
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ReaderInstance 照路由契约按书取 key：换一本书就是新的阅读器实例。
function ReaderInstance() {
  const { bookId } = useParams();
  return <BookReader key={bookId} />;
}

function renderReader(bookId: number) {
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/reader/${bookId}`]}>
          <Routes>
            <Route path="/reader/:bookId" element={<ReaderInstance />} />
            <Route path="/series/:seriesId" element={<Link to="/reader/2">open book 2</Link>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

// objectUrlsOf 列出装着某本书页图的 Object URL。
function objectUrlsOf(bookId: number) {
  return [...created].filter(([, path]) => path.startsWith(`/api/pages/${bookId}/`)).map(([objectUrl]) => objectUrl);
}

function liveObjectUrls() {
  return [...created.keys()].filter((objectUrl) => !revoked.has(objectUrl));
}

function shownPageSrc() {
  return screen.queryByAltText('Page 1')?.getAttribute('src') ?? null;
}

// waitForNextBookPrefetched 等到下一本的两页都已取回、装进 Object URL。
async function waitForNextBookPrefetched(bookId: number) {
  await waitFor(() => expect(objectUrlsOf(bookId + 1)).toHaveLength(2));
}

async function openNextBook(bookId: number) {
  fireEvent.click(await screen.findByTitle(`${zhCN['reader.siblings.next']}: Book ${bookId + 1}`));
  expect(await screen.findByText(`Book ${bookId + 1}`)).toBeTruthy();
}

describe('切到下一本时用上已预取的页', () => {
  it('新实例命中预取好的页清单、书信息与页图，不再重新取', async () => {
    const stub = stubLibrary();
    renderReader(1);
    await waitFor(() => expect(shownPageSrc()).toBe(objectUrlsOf(1)[0]));
    await waitForNextBookPrefetched(1);
    const prefetchedFirstPage = objectUrlsOf(2)[0];

    await openNextBook(1);

    await waitFor(() => expect(shownPageSrc()).toBe(prefetchedFirstPage));
    expect(stub.requests('GET', '/api/pages/2')).toHaveLength(1);
    expect(stub.requests('GET', '/api/book-info/2')).toHaveLength(1);
    expect(imageRequests.filter((path) => path.startsWith('/api/pages/2/'))).toEqual(['/api/pages/2/1', '/api/pages/2/2']);
  });
});

describe('离开阅读器', () => {
  it('撤销全部 Object URL，再进来重新取', async () => {
    const stub = stubLibrary();
    renderReader(1);
    await waitFor(() => expect(shownPageSrc()).toBe(objectUrlsOf(1)[0]));
    await waitForNextBookPrefetched(1);

    fireEvent.click(screen.getByRole('button', { name: zhCN['reader.back'] }));

    expect(await screen.findByText('open book 2')).toBeTruthy();
    await waitFor(() => expect(liveObjectUrls()).toEqual([]));
    fireEvent.click(screen.getByText('open book 2'));
    expect(await screen.findByText('Book 2')).toBeTruthy();
    await waitFor(() => expect(shownPageSrc()).not.toBeNull());
    expect(stub.requests('GET', '/api/pages/2')).toHaveLength(2);
    expect(imageRequests.filter((path) => path === '/api/pages/2/1')).toHaveLength(2);
  });
});

describe('连续切书', () => {
  it('只保留当前与下一本：切过两本后，前两本的页图都已撤销、页清单回来时要重新取', async () => {
    const stub = stubLibrary();
    renderReader(1);
    await waitForNextBookPrefetched(1);
    await openNextBook(1);
    await waitForNextBookPrefetched(2);
    await openNextBook(2);
    await waitForNextBookPrefetched(3);

    expect(liveObjectUrls().sort()).toEqual([...objectUrlsOf(3), ...objectUrlsOf(4)].sort());

    fireEvent.click(screen.getByTitle(`${zhCN['reader.siblings.prev']}: Book 2`));
    expect(await screen.findByText('Book 2')).toBeTruthy();
    await waitFor(() => expect(stub.requests('GET', '/api/pages/2')).toHaveLength(2));
  });
});
