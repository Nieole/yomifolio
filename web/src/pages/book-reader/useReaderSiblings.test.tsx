/**
 * @vitest-environment jsdom
 *
 * 守 allInVolume 的两条：/context 抖一次就把「已取过」的标记写死的话，同一系列内再怎么换书都不会
 * 重取，allInVolume 恒空，顶栏的章节列表按钮永久消失且没有任何报错；跨系列换书时旧系列的书不当场
 * 丢掉的话，两个系列都有「第 1 卷」就交集非空，按钮亮着而点进去跳到另一个系列的书。
 * 换书或换系列时，上一本还在途的前后书与上下文请求被中止，迟到的结果不列到新书上。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { bookView, seriesContext, volumeSummary } from '../../test/fixtures';
import { useReaderSiblings } from './useReaderSiblings';

const SERIES_ID = 7;

const CONTEXT_PAYLOAD = seriesContext(SERIES_ID, {
  books: [
    bookView(1, { series_id: SERIES_ID, name: '第 1 话', volume: '1' }),
    bookView(2, { series_id: SERIES_ID, name: '第 2 话', volume: '1' }),
    bookView(3, { series_id: SERIES_ID, name: '第 3 话', volume: '2' }),
  ],
});

const NEIGHBOURS = /^\/api\/book-(prev|next)\/\d+$/;

// 前后书是另一条链路，这里一律按 404 回（阅读器把 404 当成「没有上一本/下一本」，不打日志）。
function stubApi(): FetchStub {
  return fetchStub().on('GET', NEIGHBOURS, jsonResponse({ error: 'not found' }, { status: 404 }));
}

let contextCalls = 0;

function mockApi(failFirstContext: boolean) {
  contextCalls = 0;
  stubApi().on('GET', `/api/series/${SERIES_ID}/context`, () => {
    contextCalls++;
    if (failFirstContext && contextCalls === 1) throw new TypeError('network blip');
    return CONTEXT_PAYLOAD;
  });
}

function renderSiblings(bookId: string) {
  const seriesIdRef = { current: SERIES_ID as number | null };
  return renderHook(
    ({ id }: { id: string }) => useReaderSiblings({ bookId: id, seriesIdRef, bookVolume: '1', loading: false }),
    { initialProps: { id: bookId } },
  );
}

const OTHER_SERIES_ID = 8;

// 另一个系列同样有「第 1 卷」——跨系列换书时最常见的形态。
const OTHER_CONTEXT_PAYLOAD = seriesContext(OTHER_SERIES_ID, {
  books: [bookView(91, { series_id: OTHER_SERIES_ID, name: '别的系列 第 1 话', volume: '1' })],
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('跨系列换书时的卷内章节列表', () => {
  it('新系列的上下文还没回来时，卷内章节列表不得列着旧系列的书', async () => {
    // 新系列的 /context 挂起，好把「请求发出去了、还没回来」这段窗口摊开。
    let releaseOther: (() => void) | null = null;
    stubApi()
      .on('GET', `/api/series/${SERIES_ID}/context`, CONTEXT_PAYLOAD)
      .on('GET', `/api/series/${OTHER_SERIES_ID}/context`, () => new Promise((resolve) => {
        releaseOther = () => resolve(OTHER_CONTEXT_PAYLOAD);
      }));

    const seriesIdRef = { current: SERIES_ID as number | null };
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useReaderSiblings({ bookId: id, seriesIdRef, bookVolume: '1', loading: false }),
      { initialProps: { id: '1' } },
    );
    await waitFor(() => expect(result.current.allInVolume).toHaveLength(2));

    // 换到另一个系列的书：seriesIdRef 由书籍数据那一侧命令式改写，随后本 hook 才发新请求。
    seriesIdRef.current = OTHER_SERIES_ID;
    rerender({ id: '91' });
    await waitFor(() => expect(releaseOther).not.toBeNull());

    // 留着旧系列的书就等于在说「这一卷里还有这几话」，而那几话属于另一个系列。
    expect(result.current.allInVolume).toHaveLength(0);
    expect(result.current.currentIndexInVolume).toBe(-1);

    await act(async () => {
      releaseOther!();
    });
    await waitFor(() => expect(result.current.allInVolume).toHaveLength(1));
    expect(result.current.currentIndexInVolume).toBe(0);
  });
});

describe('卷内章节列表', () => {
  it('列的是服务端这一卷的书，按服务端的书序，卷名只差首尾空格的书也在内', async () => {
    // 服务端把「 第二巻」与「第二巻」并成一卷，卷内 b 在 a 前；阅读器拿到的本书卷名是原值。
    const spaced = bookView(11, { series_id: SERIES_ID, name: 'b.cbz', title: '第1话', volume: ' 第二巻' });
    const plain = bookView(12, { series_id: SERIES_ID, name: 'a.cbz', title: '第2话', volume: '第二巻' });
    const other = bookView(21, { series_id: SERIES_ID, name: 'c.cbz', volume: '第十巻' });
    stubApi().on('GET', `/api/series/${SERIES_ID}/context`, seriesContext(SERIES_ID, {
      books: [spaced, plain, other],
      volumes: [volumeSummary('第二巻', [spaced, plain]), volumeSummary('第十巻', [other])],
    }));
    const seriesIdRef = { current: SERIES_ID as number | null };
    const { result } = renderHook(() => useReaderSiblings({ bookId: '12', seriesIdRef, bookVolume: '第二巻', loading: false }));

    await waitFor(() => expect(result.current.allInVolume).toHaveLength(2));
    expect(result.current.allInVolume.map((book) => [book.id, book.title])).toEqual([[11, '第1话'], [12, '第2话']]);
    expect(result.current.currentIndexInVolume).toBe(1);
  });
});

describe('useReaderSiblings 的系列上下文取数', () => {
  it('取失败之后，同一系列内换一本书要重取，章节列表回得来', async () => {
    mockApi(true);
    const { result, rerender } = renderSiblings('1');

    await waitFor(() => expect(contextCalls).toBe(1));
    expect(result.current.allInVolume).toHaveLength(0);

    rerender({ id: '2' });
    await waitFor(() => expect(contextCalls).toBe(2));
    await waitFor(() => expect(result.current.allInVolume).toHaveLength(2));
    expect(result.current.currentIndexInVolume).toBe(1);
  });

  it('取成功之后，同一系列内换书不再重复取上下文', async () => {
    mockApi(false);
    const { result, rerender } = renderSiblings('1');

    await waitFor(() => expect(result.current.allInVolume).toHaveLength(2));
    expect(contextCalls).toBe(1);

    rerender({ id: '2' });
    await waitFor(() => expect(result.current.currentIndexInVolume).toBe(1));
    expect(contextCalls).toBe(1);
  });
});

describe('上一本与下一本', () => {
  const book = (id: number, name: string) => ({ id, name, title: { String: '', Valid: false }, volume: '1' });

  it('取到前后书就列出它们', async () => {
    fetchStub()
      .on('GET', '/api/book-prev/2', book(1, '第 1 话'))
      .on('GET', '/api/book-next/2', book(3, '第 3 话'))
      .on('GET', `/api/series/${SERIES_ID}/context`, CONTEXT_PAYLOAD);
    const { result } = renderSiblings('2');

    await waitFor(() => expect(result.current.next?.id).toBe(3));
    expect(result.current.prev).toEqual({ id: 1, name: '第 1 话', title: '第 1 话', volume: '1' });
  });

  it('404 就是没有上一本或下一本，不当成故障记日志', async () => {
    mockApi(false);
    const { result } = renderSiblings('1');

    await waitFor(() => expect(result.current.allInVolume).toHaveLength(2));
    expect(result.current.prev).toBeNull();
    expect(result.current.next).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('其他失败同样不列前后书，但要记日志', async () => {
    fetchStub()
      .on('GET', '/api/book-prev/2', jsonResponse({ error: 'boom' }, { status: 500 }))
      .on('GET', '/api/book-next/2', () => { throw new TypeError('Failed to fetch'); })
      .on('GET', `/api/series/${SERIES_ID}/context`, CONTEXT_PAYLOAD);
    const { result } = renderSiblings('2');

    await waitFor(() => expect(console.error).toHaveBeenCalledTimes(2));
    expect(result.current.prev).toBeNull();
    expect(result.current.next).toBeNull();
  });
});

describe('换书时的在途请求', () => {
  const book = (id: number, name: string) => ({ id, name, title: { String: '', Valid: false }, volume: '1' });

  it('换书时中止上一本的前后书与上一个系列的上下文请求，迟到的前后书不列到新书上', async () => {
    const latePrev = Promise.withResolvers<unknown>();
    const stub = fetchStub()
      .on('GET', '/api/book-prev/2', () => latePrev.promise)
      .on('GET', '/api/book-next/2', () => new Promise(() => {}))
      .on('GET', `/api/series/${SERIES_ID}/context`, () => new Promise(() => {}))
      .on('GET', '/api/book-prev/91', jsonResponse({ error: 'not found' }, { status: 404 }))
      .on('GET', '/api/book-next/91', book(92, '别的系列 第 2 话'))
      .on('GET', `/api/series/${OTHER_SERIES_ID}/context`, OTHER_CONTEXT_PAYLOAD);
    const seriesIdRef = { current: SERIES_ID as number | null };
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useReaderSiblings({ bookId: id, seriesIdRef, bookVolume: '1', loading: false }),
      { initialProps: { id: '2' } },
    );

    seriesIdRef.current = OTHER_SERIES_ID;
    rerender({ id: '91' });
    await waitFor(() => expect(result.current.next?.id).toBe(92));

    const old = [
      ...stub.requests('GET', '/api/book-prev/2'),
      ...stub.requests('GET', '/api/book-next/2'),
      ...stub.requests('GET', `/api/series/${SERIES_ID}/context`),
    ];
    expect(old.map((req) => req.signal?.aborted)).toEqual([true, true, true]);
    await act(async () => {
      latePrev.resolve(book(1, '第 1 话'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(result.current.prev).toBeNull();
  });
});
