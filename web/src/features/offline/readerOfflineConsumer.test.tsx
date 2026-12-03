/**
 * @vitest-environment jsdom
 *
 * 守阅读器里的「缓存本书」：下载在读者离开这本书之后照样下完，回到这本书时看得见它已在本机；下载失败说出原因，
 * 删除把它从本机拿掉。破了的表现是读者以为下好了、断网时却打不开，或删了的书还挂着「已缓存」。
 * 只替掉浏览器存储与网络，离线代码整段真跑。
 */

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stubCacheStorage, type FakeCache } from '../../test/fakeCacheStorage';
import { listOfflineBooks, reconcileOfflineOwner } from './offlineReader';
import { useReaderOffline } from './useReaderOffline';

let cache: FakeCache;
// requested 按到达顺序记下离线下载发出的地址。
let requested: string[];

beforeEach(() => {
  localStorage.clear();
  cache = stubCacheStorage();
  requested = [];
  reconcileOfflineOwner(1);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

// stubDownloads 应答离线下载的每个请求；held 给了就先等它放行。
function stubDownloads(reply: () => Response = () => new Response('page'), held?: Promise<void>) {
  vi.stubGlobal('fetch', async (input: Request) => {
    requested.push(new URL(input.url).pathname + new URL(input.url).search);
    await held;
    return reply();
  });
}

function reader(bookId = '42') {
  return renderHook(() => useReaderOffline({
    bookId,
    bookTitle: `Book ${bookId}`,
    pageCount: 2,
    pageImageUrl: (index) => `/api/pages/${bookId}/${index + 1}?format=webp&q=80`,
    imageFilter: 'none',
    autoCrop: false,
    readerImageFormat: 'webp',
    readerImageQuality: 80,
    t: (key) => key,
  }));
}

it('下载按读者选的取图参数取每一页，下完显示已缓存', async () => {
  let release!: () => void;
  stubDownloads(undefined, new Promise<void>((resolve) => { release = resolve; }));
  const { result } = reader();
  await act(async () => { result.current.cacheBookOffline(); });
  expect(result.current.offlineCaching).toBe(true);

  await act(async () => { release(); });

  await waitFor(() => expect(result.current.offlineStatus).toMatchObject({ bookId: '42', title: 'Book 42', cachedPages: 2, pageCount: 2 }));
  expect(result.current.offlineCaching).toBe(false);
  expect(requested.filter((url) => url.startsWith('/api/pages/42/'))).toEqual(['/api/pages/42/1?format=webp&q=80', '/api/pages/42/2?format=webp&q=80']);
});

it('离开这本书之后下载照样下完，再打开它时看得见已在本机', async () => {
  let release!: () => void;
  stubDownloads(undefined, new Promise<void>((resolve) => { release = resolve; }));
  const left = reader();
  await act(async () => { left.result.current.cacheBookOffline(); });
  left.unmount();

  await act(async () => { release(); });
  await waitFor(async () => expect(await listOfflineBooks()).toEqual([
    expect.objectContaining({ bookId: '42', cachedPages: 2, pageCount: 2 }),
  ]));

  const reopened = reader();
  await waitFor(() => expect(reopened.result.current.offlineStatus?.cachedPages).toBe(2));
  expect(reopened.result.current.offlineCaching).toBe(false);
});

it('下载途中切到下一本再切回来，看得见正在缓存与已下到的页数，下完显示已缓存', async () => {
  // 第 2 页先扣着：切回来时这本书只下到第 1 页。
  const second = Promise.withResolvers<void>();
  vi.stubGlobal('fetch', async (input: Request) => {
    if (new URL(input.url).pathname === '/api/pages/42/2') await second.promise;
    return new Response('page');
  });
  const first = reader('42');
  await act(async () => { first.result.current.cacheBookOffline(); });
  await waitFor(() => expect(first.result.current.offlineCachedPages).toBe(1));

  first.unmount();
  const next = reader('43');
  expect(next.result.current.offlineCaching).toBe(false);
  next.unmount();
  const back = reader('42');

  expect(back.result.current.offlineCaching).toBe(true);
  expect(back.result.current.offlineCachedPages).toBe(1);
  await act(async () => { second.resolve(); });
  await waitFor(() => expect(back.result.current.offlineStatus).toMatchObject({ bookId: '42', cachedPages: 2, pageCount: 2 }));
  expect(back.result.current.offlineCaching).toBe(false);
});

it('下载失败时说出原因，并结束下载态', async () => {
  stubDownloads(() => new Response('unavailable', { status: 503 }));
  const { result } = reader();

  await act(async () => { result.current.cacheBookOffline(); });

  await waitFor(() => expect(result.current.offlineCacheError).toContain('503'));
  expect(result.current.offlineCaching).toBe(false);
});

it('删除把这本书从本机拿掉', async () => {
  stubDownloads();
  const { result } = reader();
  await act(async () => { result.current.cacheBookOffline(); });
  await waitFor(() => expect(result.current.offlineStatus).not.toBeNull());

  await act(async () => { result.current.deleteBookOffline(); });

  await waitFor(() => expect(result.current.offlineDeleting).toBe(false));
  expect(result.current.offlineStatus).toBeNull();
  expect(await listOfflineBooks()).toEqual([]);
  expect([...cache.entries.keys()].filter((url) => url.includes('/api/pages/42'))).toEqual([]);
});
