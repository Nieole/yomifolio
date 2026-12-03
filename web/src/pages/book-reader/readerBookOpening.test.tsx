/**
 * @vitest-environment jsdom
 *
 * 守「打开一本书」：阅读器按书视图显示书名、回到上次读到的页；升级前下载到离线的书，Service Worker
 * 交回的是旧形状的 book-info（title、last_read_page 是 {String|Int64, Valid}），照样要能打开；
 * 一页都没有的书说「没有页」，不崩。偏好里还存着 Comimi 主题的读者，打开的也是这一套阅读器。
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import BookReader from '../BookReader';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { bookView, seriesContext } from '../../test/fixtures';

vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: false }) }));

// 离线那一层整层替掉：本文件测的是阅读器怎么读书信息与页清单，不需要 Cache Storage。
vi.mock('../../features/offline/offlineReader', () => ({
  supportsOfflineReaderCache: () => false,
  cacheBookForOffline: vi.fn(),
  deleteOfflineBook: vi.fn(),
  getOfflineBookStatus: async () => null,
  getQueuedOfflineProgress: () => null,
  queueOfflineProgress: () => {},
  syncQueuedOfflineProgress: async () => ({ synced: 0, failed: 0, remaining: 0 }),
}));

const PAGE_IMAGE = /^\/api\/pages\/42\/\d+/;

// LEGACY_BOOK_INFO 是升级前 /api/book-info 下发、离线下载时原样存进缓存的那份：整行数据库记录。
const LEGACY_BOOK_INFO = {
  id: 42,
  series_id: 7,
  library_id: 3,
  name: 'vol03.cbz',
  path: '',
  size: 1024,
  file_modified_at: '2026-09-01T00:00:00Z',
  volume: '第3卷',
  title: { String: '第三卷', Valid: true },
  summary: { String: '', Valid: false },
  number: { String: '', Valid: false },
  sort_number: { Float64: 3, Valid: true },
  page_count: 3,
  cover_path: { String: 'ab/cover.webp', Valid: true },
  cover_locked: false,
  last_read_page: { Int64: 2, Valid: true },
  last_read_at: { Time: '2026-09-02T00:00:00Z', Valid: true },
  is_read: false,
  file_hash: { String: '', Valid: false },
  quick_hash: { String: '', Valid: false },
  path_fingerprint: { String: '', Valid: false },
  path_fingerprint_no_ext: { String: '', Valid: false },
  filename_fingerprint: { String: '', Valid: false },
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
};

// LEGACY_PAGES 是同一次离线下载存下的页清单：每页还带着当年那条指向不存在路由的 url。
const LEGACY_PAGES = [1, 2, 3].map((number) => ({ number, url: `/api/books/page/42/${number}` }));

// stubReader 应答阅读器打开第 42 本时发的请求；页图请求不带语言头，不归 fetchStub 管，直接给一张图。
function stubReader(pages: unknown, bookInfo: unknown): FetchStub {
  const stub = fetchStub()
    .on('GET', '/api/pages/42', pages)
    .on('GET', '/api/book-info/42', bookInfo)
    .on('GET', '/api/series/7/context', seriesContext(7, { books: [bookView(42, { series_id: 7, name: 'vol03.cbz', volume: '第3卷' })] }))
    .on('GET', /^\/api\/book-(prev|next)\/42$/, jsonResponse({ code: 'no_next_book', error: '这已经是系列里的最后一本了。' }, { status: 404 }))
    .on('GET', '/api/books/42/bookmarks', [])
    .on('POST', /^\/api\/books\/42\/(progress|reading-time)$/, {});
  const apiFetch = stub.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (!PAGE_IMAGE.test(String(input))) return apiFetch(input, init);
    return Promise.resolve({ ok: true, status: 200, blob: async () => ({}) } as unknown as Response);
  });
  return stub;
}

beforeEach(() => {
  localStorage.clear();
  // 翻页模式：当前页是唯一一张带 alt 的图，判据落得到「打开在第几页」。
  localStorage.setItem('manga_read_mode', JSON.stringify('paged'));
  localStorage.setItem('manga_preload_count', JSON.stringify(0));
  let urlSeq = 0;
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() {
      urlSeq += 1;
      return `blob:mock/${urlSeq}`;
    }

    static revokeObjectURL() {}
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderReader() {
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/reader/42']}>
          <Routes>
            <Route path="/reader/:bookId" element={<BookReader />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

describe('打开一本书', () => {
  it('显示书名，回到上次读到的那一页', async () => {
    stubReader([{ number: 1 }, { number: 2 }, { number: 3 }], bookView(42, {
      series_id: 7, name: 'vol03.cbz', title: '第三卷', volume: '第3卷', page_count: 3, last_read_page: 2,
    }));

    renderReader();

    expect(await screen.findByAltText('Page 2')).toBeTruthy();
    expect(screen.getByText('第三卷')).toBeTruthy();
  });

  it('升级前离线下载的书，用旧形状的书信息与页清单照样能打开', async () => {
    stubReader(LEGACY_PAGES, LEGACY_BOOK_INFO);

    renderReader();

    expect(await screen.findByAltText('Page 2')).toBeTruthy();
    expect(screen.getByText('第三卷')).toBeTruthy();
  });

  it('之前选过 Comimi 主题的读者照常打开这一套阅读器，设置里没有主题切换', async () => {
    localStorage.setItem('manga_reader_theme', JSON.stringify('comimi'));
    localStorage.setItem('yomifolio_reader_theme', JSON.stringify('comimi'));
    stubReader([{ number: 1 }, { number: 2 }, { number: 3 }], bookView(42, {
      series_id: 7, name: 'vol03.cbz', title: '第三卷', volume: '第3卷', page_count: 3, last_read_page: 2,
    }));

    renderReader();

    expect(await screen.findByAltText('Page 2')).toBeTruthy();
    expect(screen.getByText('第三卷')).toBeTruthy();
    fireEvent.click(screen.getByTitle(zhCN['reader.settings']));
    expect(screen.getByText(zhCN['reader.layoutSection'])).toBeTruthy();
    expect(screen.queryByText(/theme/i)).toBeNull();
  });

  it('一页都没有的书说没有页，不崩', async () => {
    stubReader([], bookView(42, { series_id: 7, name: 'empty.cbz', page_count: 0 }));

    renderReader();

    expect(await screen.findByText(zhCN['reader.error.noPages'])).toBeTruthy();
  });
});
