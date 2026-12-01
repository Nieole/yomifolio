/**
 * @vitest-environment jsdom
 *
 * 本文件守「取页失败时阅读器必须说话」：失败要终结加载态，提示要指名是哪个资料库读不到。
 * readerLoading 除 loading 外还叠了「页清单是否属于当前这本书」，失败路径上后者永远补不上，
 * 于是加载态恒真、两套主题都先判它再判 loadError，错误界面一次也渲染不到——用户看到的就是黑屏。
 * 现场是一块外置盘被拔掉，落在那个资料库上的书取页全部 500。另守快速切书：上一本在途的请求被中止，迟到的结果不落地。
 */

import { useState } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { StorageFailureResponse } from '../../api/generated';
import { fetchStub, jsonResponse, networkError, type StubReply } from '../../test/fetchStub';
import { loadLocaleMessages, translateInLocale } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { useReaderBookData } from './useReaderBookData';

const BOOK_ID = '3108127';

// 后端在盘掉了时下发的响应体（storage_diagnosis.go 的 StorageFailureResponse）。
const OFFLINE_BODY: StorageFailureResponse = {
  error: 'Library "dmzj" (G:\\dmzj) is unreachable; check that the storage is connected',
  reason: 'storage_offline',
  library_id: 4,
  library_name: 'dmzj',
  library_path: 'G:\\dmzj',
  path: 'G:\\dmzj\\Series\\vol01.zip',
};

function failure(status: number, body: unknown) {
  return jsonResponse(body, { status });
}

// stubBook 按三条读取各自应答；没给的那条不注册，请求到了就让测试失败。
function stubBook(replies: { pages?: StubReply; info?: StubReply; next?: StubReply }) {
  const stub = fetchStub();
  if (replies.pages !== undefined) stub.on('GET', /^\/api\/pages\/\d+$/, replies.pages);
  if (replies.info !== undefined) stub.on('GET', /^\/api\/book-info\/\d+$/, replies.info);
  if (replies.next !== undefined) stub.on('GET', /^\/api\/book-next\/\d+$/, replies.next);
  return stub;
}

const PAGES = [{ number: 1, url: '/api/books/page/1/1' }];
const INFO = { id: 3108127, name: 'vol01', series_id: 1, volume: '' };

// 直接用真实词条翻译，避免测试自己抄一份文案而与 locale 漂移。
const t = (key: string, params?: Record<string, string | number | boolean | null | undefined>) =>
  translateInLocale('zh-CN', key, params);

function renderReaderData(retainBookCaches: (ids: Array<string | null | undefined>) => void = () => {}) {
  const currentBookIdRef = { current: BOOK_ID as string | null };
  const tRef = { current: t };
  const cache: Record<string, Record<string, unknown>> = {};
  return renderHook(() => {
    const [pageIndex, setPageIndex] = useState(0);
    const data = useReaderBookData({
      bookId: BOOK_ID,
      currentBookIdRef,
      tRef,
      getBookCache: (id: string) => (cache[id] ??= {}) as never,
      setCachedPageImageUrls: () => {},
      cachedImageUrlsForBook: () => ({}),
      retainBookCaches,
      setCurrentPageIndex: setPageIndex,
      setSliderValue: () => {},
    });
    return { ...data, pageIndex };
  });
}

// translateInLocale 只读已进缓存的词条表，没预热就会原样回吐 key。
beforeAll(async () => {
  await loadLocaleMessages('zh-CN');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useReaderBookData 的失败路径', () => {
  it('存储离线时结束加载态，而不是把用户留在黑屏上', async () => {
    stubBook({ pages: failure(503, OFFLINE_BODY), info: INFO });

    const { result } = renderReaderData();

    await waitFor(() => expect(result.current.loadError).not.toBeNull());
    // 这一条才是黑屏本身：loading 结束了不算数，readerLoading 还挂着主题就只画转圈。
    expect(result.current.readerLoading).toBe(false);
    expect(result.current.loading).toBe(false);
  });

  it('提示要说出是哪个资料库读不到，而不是一句「加载失败」', async () => {
    stubBook({ pages: failure(503, OFFLINE_BODY), info: INFO });

    const { result } = renderReaderData();

    await waitFor(() => expect(result.current.loadError).not.toBeNull());
    expect(result.current.loadError).toBe(t('storage.error.offline', { name: 'dmzj', path: 'G:\\dmzj' }));
    expect(result.current.loadError).toContain('dmzj');
    expect(result.current.loadError).not.toBe(zhCN['reader.error.loadFailed']);
  });

  it('单本文件缺失与存储离线给出的是不同的话', async () => {
    const missing: StorageFailureResponse = {
      error: 'Book file is missing on disk: E:\\bilicomic\\S\\v01.zip',
      reason: 'file_missing',
      library_id: 1,
      library_name: 'bilicomic',
      library_path: 'E:\\bilicomic',
      path: 'E:\\bilicomic\\S\\v01.zip',
    };
    stubBook({ pages: failure(404, missing), info: { id: 1, name: 'v01', series_id: 1, volume: '' } });

    const { result } = renderReaderData();

    await waitFor(() => expect(result.current.loadError).not.toBeNull());
    expect(result.current.readerLoading).toBe(false);
    expect(result.current.loadError).toBe(t('storage.error.fileMissing', { path: 'E:\\bilicomic\\S\\v01.zip' }));
    expect(result.current.loadError).not.toBe(t('storage.error.offline', { name: 'bilicomic', path: 'E:\\bilicomic' }));
  });

  it('归档损坏是第三种说法', async () => {
    const broken: StorageFailureResponse = {
      error: 'Book archive cannot be read (corrupt, encrypted or empty): E:\\m\\S\\v01.cbz',
      reason: 'archive_unreadable',
      library_id: 2,
      library_name: 'manga',
      library_path: 'E:\\m',
      path: 'E:\\m\\S\\v01.cbz',
    };
    stubBook({ pages: failure(422, broken), info: { id: 1, name: 'v01', series_id: 1, volume: '' } });

    const { result } = renderReaderData();

    await waitFor(() => expect(result.current.loadError).not.toBeNull());
    expect(result.current.loadError).toBe(t('storage.error.archiveUnreadable', { path: 'E:\\m\\S\\v01.cbz' }));
  });

  it('书信息那条腿失败也一样要结束加载态', async () => {
    // /api/pages 与 /api/book-info 在同一个 Promise.all 里，任一条 reject 都会走 catch。
    stubBook({ pages: PAGES, info: failure(503, OFFLINE_BODY) });

    const { result } = renderReaderData();

    await waitFor(() => expect(result.current.loadError).not.toBeNull());
    expect(result.current.readerLoading).toBe(false);
  });

  it('取页成功时不退化：加载态正常结束、没有错误', async () => {
    stubBook({
      pages: [{ number: 2, url: '/api/books/page/1/2' }, { number: 1, url: '/api/books/page/1/1' }],
      info: { id: 1, name: 'vol01', series_id: 1, volume: '01' },
      next: { id: null },
    });

    const { result } = renderReaderData();

    await waitFor(() => expect(result.current.readerLoading).toBe(false));
    expect(result.current.loadError).toBeNull();
    expect(result.current.activePages.map((page) => page.number)).toEqual([1, 2]);
  });

  it.each([
    { name: '后端给了 error 就照它说', pages: failure(500, { error: '服务端说明' }), expected: '服务端说明' },
    { name: '后端没给 error 就用本地化的「加载失败」', pages: failure(500, 'Internal Server Error'), expected: zhCN['reader.error.loadFailed'] },
    { name: '断网也用本地化的「加载失败」', pages: networkError(), expected: zhCN['reader.error.loadFailed'] },
  ])('不是存储失败时：$name', async ({ pages, expected }) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubBook({ pages, info: INFO });

    const { result } = renderReaderData();

    await waitFor(() => expect(result.current.loadError).not.toBeNull());
    expect(result.current.loadError).toBe(expected);
  });

  it('没有下一本（404）时不报错', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubBook({ pages: PAGES, info: INFO, next: failure(404, { error: 'no next book' }) });
    // 下一本取完（不论有没有）就按「当前书 + 下一本」保留缓存，这是它落定的信号。
    const retain = vi.fn();

    const { result } = renderReaderData(retain);

    await waitFor(() => expect(retain).toHaveBeenCalledWith([BOOK_ID, null]));
    expect(result.current.readerLoading).toBe(false);
    expect(result.current.loadError).toBeNull();
    expect(result.current.nextBookId).toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe('reader consumes the flat subject-bound book response', () => {
  it.each([
    { name: 'a newer backward position', page: 3, valid: true, completed: false, expectedIndex: 2 },
    { name: 'an unknown-page completion without a page sentinel', page: 0, valid: false, completed: true, expectedIndex: 0 },
  ])('opens $name and keeps the navigation target', async ({ page, valid, completed, expectedIndex }) => {
    const stub = stubBook({
      pages: [1, 2, 3, 4, 5].map((number) => ({ number, url: `/api/books/page/${BOOK_ID}/${number}` })),
      next: { id: 3108128, name: 'next', series_id: 7, last_read_page: { Int64: 0, Valid: false }, is_read: false },
      info: {
        id: Number(BOOK_ID), name: 'volume', title: { String: 'Selected reader book', Valid: true },
        volume: '02', series_id: 7, page_count: valid ? 5 : 0,
        last_read_page: { Int64: page, Valid: valid }, is_read: completed,
      },
    });

    const { result } = renderReaderData();
    await waitFor(() => expect(result.current.nextBookId).toBe(3108128));
    expect(result.current.readerLoading).toBe(false);
    expect(result.current.pageIndex).toBe(expectedIndex);
    expect(result.current.bookTitle).toBe('Selected reader book');
    expect(result.current.bookVolume).toBe('02');
    expect(result.current.seriesIdRef.current).toBe(7);
    expect(stub.calls.map((req) => req.path)).toEqual([`/api/pages/${BOOK_ID}`, `/api/book-info/${BOOK_ID}`, `/api/book-next/${BOOK_ID}`]);
  });
});

describe('快速切书', () => {
  function renderSwitchable(first: string) {
    const currentBookIdRef = { current: first as string | null };
    const tRef = { current: t };
    const cache: Record<string, Record<string, unknown>> = {};
    const view = renderHook(({ id }: { id: string }) => useReaderBookData({
      bookId: id,
      currentBookIdRef,
      tRef,
      getBookCache: (bookId: string) => (cache[bookId] ??= {}) as never,
      setCachedPageImageUrls: () => {},
      cachedImageUrlsForBook: () => ({}),
      retainBookCaches: () => {},
      setCurrentPageIndex: () => {},
      setSliderValue: () => {},
    }), { initialProps: { id: first } });
    return {
      ...view,
      cache,
      switchTo: (id: string) => { currentBookIdRef.current = id; view.rerender({ id }); },
    };
  }

  it('换书时中止上一本还在途的读取，它迟到的页清单不画到新书上', async () => {
    const latePages = Promise.withResolvers<unknown>();
    const stub = fetchStub()
      .on('GET', '/api/pages/1', () => latePages.promise)
      .on('GET', '/api/book-info/1', () => new Promise(() => {}))
      .on('GET', '/api/pages/2', [{ number: 1, url: '/api/books/page/2/1' }, { number: 2, url: '/api/books/page/2/2' }])
      .on('GET', '/api/book-info/2', { id: 2, name: 'vol02', series_id: 1, volume: '02' })
      .on('GET', '/api/book-next/2', jsonResponse({ error: 'no next book' }, { status: 404 }));
    const view = renderSwitchable('1');

    view.switchTo('2');
    await waitFor(() => expect(view.result.current.readerLoading).toBe(false));

    const old = [...stub.requests('GET', '/api/pages/1'), ...stub.requests('GET', '/api/book-info/1')];
    expect(old.map((req) => req.signal?.aborted)).toEqual([true, true]);
    await act(async () => {
      latePages.resolve([{ number: 1, url: '/api/books/page/1/1' }]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(view.result.current.activePages).toHaveLength(2);
    expect(view.result.current.bookVolume).toBe('02');
  });

  it('换书打断的「下一本」请求不把上一本记成没有下一本', async () => {
    const stub = fetchStub()
      .on('GET', '/api/pages/1', [{ number: 1, url: '/api/books/page/1/1' }])
      .on('GET', '/api/book-info/1', { id: 1, name: 'vol01', series_id: 1, volume: '01' })
      .on('GET', '/api/book-next/1', () => new Promise(() => {}))
      .on('GET', '/api/pages/2', [{ number: 1, url: '/api/books/page/2/1' }])
      .on('GET', '/api/book-info/2', { id: 2, name: 'vol02', series_id: 1, volume: '02' })
      .on('GET', '/api/book-next/2', jsonResponse({ error: 'no next book' }, { status: 404 }));
    const view = renderSwitchable('1');
    await waitFor(() => expect(stub.requests('GET', '/api/book-next/1')).toHaveLength(1));

    view.switchTo('2');
    await waitFor(() => expect(view.result.current.readerLoading).toBe(false));
    await waitFor(() => expect(view.cache['2'].nextBookId).toBeNull());

    expect(stub.requests('GET', '/api/book-next/1')[0].signal?.aborted).toBe(true);
    expect(view.cache['1'].nextBookId).toBeUndefined();
  });
});
