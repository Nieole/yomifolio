/**
 * @vitest-environment jsdom
 *
 * 本文件守卫取数生命周期原语的承诺：只有最近一次 load 的结果能落地；挂载或应用会话结束后，迟到的结果与
 * 副作用一律不执行；被取代、卸载、会话结束、超时都真的中止网络请求；超时交给调用方提示，被打断静默放弃；
 * 只有命中刷新作用域的水位推进才重取。
 */

import { useCallback, useEffect, useState, type PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { getApiErrorMessage, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../api/http';
import { ApplicationSessionProvider, useLibraryInvalidation, useLibraryRefresh } from '../session/ApplicationSessionProvider';
import { fetchStub, responseHandled, type FetchStub, type StubRequest } from '../test/fetchStub';
import { useLatestRequest } from './useLatestRequest';

const ITEM = /^\/api\/items\/\d+$/;

// held 记下每个挂起的 /api/items/{id}，由用例决定何时放行。
let held: Array<{ req: StubRequest; release: () => void }> = [];

function stubItems(): FetchStub {
  return fetchStub().on('GET', ITEM, (req) =>
    new Promise((resolve) => {
      const id = Number(req.path.split('/').pop());
      held.push({ req, release: () => resolve({ name: `item ${id}` }) });
    }));
}

/** 调用处照旧直接写 fetch：signal 与语言头原样交给它。 */
async function getItem(id: number, signal: AbortSignal): Promise<string> {
  const res = await fetch(`/api/items/${id}`, { signal, headers: localeHeaders() });
  await throwIfNotOk(res);
  return ((await res.json()) as { name: string }).name;
}

/** 放行某条在飞的请求，并等调用处处理完它的应答。 */
async function deliver(id: number) {
  const hits = held.filter((h) => h.req.path === `/api/items/${id}`);
  held = held.filter((h) => !hits.includes(h));
  await act(async () => {
    hits.forEach((h) => h.release());
    await Promise.all(hits.map((h) => responseHandled(h.req)));
  });
}

// 会话连接用的 EventSource 桩：这里只需要它能建起来。
class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

// 应用会话夹具：identity 换了就是会话结束；showConsumer 为 false 时卸载被测 hook，同会话里的观察者照旧在。
let identity = '1:regular';
let showConsumer = true;
let catalogWatermark = 0;

function Observer() {
  catalogWatermark = useLibraryRefresh();
  return null;
}

function SessionWrapper({ children }: PropsWithChildren) {
  return (
    <ApplicationSessionProvider identity={identity} isAdmin={false}>
      <Observer />
      {showConsumer ? children : null}
    </ApplicationSessionProvider>
  );
}

function renderInSession() {
  vi.stubGlobal('EventSource', Source);
  return renderHook(() => ({ request: useLatestRequest(), invalidate: useLibraryInvalidation() }), { wrapper: SessionWrapper });
}

afterEach(() => {
  held = [];
  identity = '1:regular';
  showConsumer = true;
  catalogWatermark = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useLatestRequest 最新者胜', () => {
  it('被新请求取代的旧请求真的被中止，静默放弃；只有最新一次的结果落地', async () => {
    const stub = stubItems();
    const landed: string[] = [];
    const failed: unknown[] = [];
    const { result } = renderHook(() => useLatestRequest());

    act(() => { void result.current.run((signal) => getItem(1, signal), { onSuccess: (v) => landed.push(v), onError: (e) => failed.push(e) }); });
    act(() => { void result.current.run((signal) => getItem(2, signal), { onSuccess: (v) => landed.push(v), onError: (e) => failed.push(e) }); });

    const [first, second] = stub.requests('GET', ITEM);
    expect(first.signal?.aborted).toBe(true);
    expect(second.signal?.aborted).toBe(false);

    await deliver(2);
    await deliver(1);
    expect(landed).toEqual(['item 2']);
    expect(failed).toEqual([]);
  });

  it('invalidate 作废并中止在飞的请求：选中项被清空、没有后继请求时也不落地', async () => {
    const stub = stubItems();
    const landed: string[] = [];
    const settled = vi.fn();
    const { result } = renderHook(() => useLatestRequest());

    act(() => { void result.current.run((signal) => getItem(1, signal), { onSuccess: (v) => landed.push(v), onError: settled, onSettled: settled }); });
    act(() => result.current.invalidate());

    const [req] = stub.requests('GET', ITEM);
    expect(req.signal?.aborted).toBe(true);
    await deliver(1);
    expect(landed).toEqual([]);
    expect(settled).not.toHaveBeenCalled();
  });
});

describe('useLatestRequest 有效期', () => {
  it('卸载时中止在飞的请求，且不当作失败', async () => {
    const stub = stubItems();
    const failed: unknown[] = [];
    const { result, rerender } = renderInSession();

    act(() => { void result.current.request.run((signal) => getItem(1, signal), { onError: (e) => failed.push(e) }); });
    showConsumer = false;
    rerender();

    const [req] = stub.requests('GET', ITEM);
    expect(req.signal?.aborted).toBe(true);
    await deliver(1);
    expect(failed).toEqual([]);
  });

  it('卸载后迟到的结果与副作用（toast、失效广播）一律不执行', async () => {
    stubItems();
    const toast = vi.fn();
    const { result, rerender } = renderInSession();
    const { request, invalidate } = result.current;
    const offline = Promise.withResolvers<void>();

    let running!: Promise<unknown>;
    act(() => {
      running = request.run(async (signal) => {
        const name = await getItem(1, signal);
        await offline.promise; // 响应已到，load 还在等一步不认 signal 的活（比如写离线存储）
        return name;
      }, { onSuccess: (name) => { toast(name); invalidate(); } });
    });
    await deliver(1);
    showConsumer = false;
    rerender();
    await act(async () => {
      offline.resolve();
      await running;
    });

    expect(toast).not.toHaveBeenCalled();
    expect(catalogWatermark).toBe(0);
  });

  it('卸载之后才发起的 run 与 follow 一出生就作废：请求即刻中止，handler 一个也不调', async () => {
    const stub = stubItems();
    const called = vi.fn();
    const { result, unmount } = renderHook(() => useLatestRequest());
    const request = result.current;
    unmount();

    // 写完接着读：await 之后才发起的读，组件可能已经卸载了。
    let ran: Array<Promise<string | undefined>> = [];
    act(() => {
      ran = [
        request.run((signal) => getItem(1, signal), { onSuccess: called, onError: called, onSettled: called }),
        request.follow((signal) => getItem(2, signal), { onSuccess: called, onError: called, onSettled: called }),
      ];
    });
    const requests = stub.requests('GET', ITEM);
    expect(requests.map((req) => req.signal?.aborted)).toEqual([true, true]);
    await deliver(1);
    await deliver(2);

    await expect(Promise.all(ran)).resolves.toEqual([undefined, undefined]);
    expect(called).not.toHaveBeenCalled();
  });

  it('会话结束（切换账号）时中止请求，迟到的结果与副作用一律不执行', async () => {
    stubItems();
    const toast = vi.fn();
    const { result, rerender } = renderInSession();
    const { request } = result.current;
    const offline = Promise.withResolvers<void>();
    let loadSignal: AbortSignal | undefined;

    let running!: Promise<unknown>;
    act(() => {
      running = request.run(async (signal) => {
        loadSignal = signal;
        const name = await getItem(1, signal);
        await offline.promise;
        return name;
      }, { onSuccess: toast, onError: toast, onSettled: toast });
    });
    await deliver(1);
    identity = '2:regular';
    rerender();
    expect(loadSignal?.aborted).toBe(true);
    await act(async () => {
      offline.resolve();
      await running;
    });

    expect(toast).not.toHaveBeenCalled();
  });
});

describe('useLatestRequest 作用域', () => {
  it('换了作用域，旧作用域在飞的请求中止；旧作用域再 run 一出生就作废，不取代当前作用域的请求', async () => {
    const stub = stubItems();
    const landed: string[] = [];
    const { result, rerender } = renderHook(({ scope }) => useLatestRequest({ scope }), { initialProps: { scope: 'A' } });
    const old = result.current;
    act(() => { void old.run((signal) => getItem(1, signal), { onSuccess: (v) => landed.push(v) }); });

    rerender({ scope: 'B' });
    const current = result.current;
    expect(current).not.toBe(old);
    act(() => { void current.run((signal) => getItem(2, signal), { onSuccess: (v) => landed.push(v) }); });
    // 旧作用域的闭包（比如写完之后的 reload）迟到地再跑一次。
    act(() => { void old.run((signal) => getItem(3, signal), { onSuccess: (v) => landed.push(v) }); });

    const [first, second, third] = stub.requests('GET', ITEM);
    expect(first.signal?.aborted).toBe(true);
    expect(second.signal?.aborted).toBe(false);
    expect(third.signal?.aborted).toBe(true);
    await deliver(1);
    await deliver(3);
    await deliver(2);
    expect(landed).toEqual(['item 2']);
  });

  it('isCurrent 在作用域换了或卸载之后为 false，写完之后据此决定还要不要刷新与提示', () => {
    const { result, rerender, unmount } = renderHook(({ scope }) => useLatestRequest({ scope }), { initialProps: { scope: 7 } });
    const first = result.current;
    expect(first.isCurrent()).toBe(true);

    rerender({ scope: 7 });
    expect(result.current).toBe(first);
    rerender({ scope: 8 });
    expect(first.isCurrent()).toBe(false);
    const second = result.current;
    expect(second.isCurrent()).toBe(true);

    unmount();
    expect(second.isCurrent()).toBe(false);
  });
});

describe('useLatestRequest 超时与打断', () => {
  it('超时中止请求并按失败交给 onError；被新输入打断的静默放弃', async () => {
    vi.useFakeTimers();
    const stub = stubItems();
    const failed: unknown[] = [];
    const settled = vi.fn();
    const { result } = renderHook(() => useLatestRequest());

    act(() => { void result.current.run((signal) => getItem(1, signal), { onError: (e) => failed.push(e), onSettled: settled }); });
    act(() => { void result.current.run((signal) => getItem(2, signal), { onError: (e) => failed.push(e), onSettled: settled }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS); });

    const [interrupted, timedOut] = stub.requests('GET', ITEM);
    expect(interrupted.signal?.aborted).toBe(true);
    expect(timedOut.signal?.aborted).toBe(true);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ name: 'TimeoutError' });
    expect(getApiErrorMessage(failed[0], '请求超时')).toBe('请求超时');
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('load 没接 signal、过了时限才以别的原因失败时，交给 onError 的是那个失败本身', async () => {
    vi.useFakeTimers();
    const failed: unknown[] = [];
    const { result } = renderHook(() => useLatestRequest());
    const write = Promise.withResolvers<never>();

    // 写请求不接原语的 signal：时限到了它照样在等服务端答复。
    act(() => { void result.current.run(() => write.promise, { onError: (e) => failed.push(e) }); });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      write.reject(new Error('library busy'));
    });

    expect(failed).toEqual([new Error('library busy')]);
  });

  it('在时限内完成的请求不会被超时打断', async () => {
    vi.useFakeTimers();
    stubItems();
    const failed: unknown[] = [];
    const { result } = renderHook(() => useLatestRequest());
    let loadSignal: AbortSignal | undefined;

    act(() => { void result.current.run((signal) => { loadSignal = signal; return getItem(1, signal); }, { onError: (e) => failed.push(e) }); });
    await act(async () => {
      held.forEach((h) => h.release());
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS * 2);
    });

    expect(loadSignal?.aborted).toBe(false);
    expect(failed).toEqual([]);
  });
});

// 一个订阅「系列 + catalog」的取数消费者：挂载与换系列时自己取，刷新交给原语。
function useSeriesItem(seriesId: string) {
  const [name, setName] = useState<string | null>(null);
  const request = useLatestRequest({ refresh: { seriesId, area: 'catalog' }, onRefresh: () => { void load(); } });
  const load = useCallback(
    () => request.run((signal) => getItem(Number(seriesId), signal), { onSuccess: setName }),
    [request, seriesId],
  );
  useEffect(() => { void load(); }, [load]);
  return { name, invalidate: useLibraryInvalidation() };
}

function renderSeriesItem(seriesId: string) {
  vi.stubGlobal('EventSource', Source);
  return renderHook(({ id }: { id: string }) => useSeriesItem(id), { initialProps: { id: seriesId }, wrapper: SessionWrapper });
}

/** 让出一轮宏任务：一次本该发生的重取此时已经发出。 */
async function settle() {
  // eslint-disable-next-line no-restricted-syntax -- 断言「没有重取」时没有请求可等，等的就是发请求的那一轮宏任务。
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

describe('useLatestRequest 刷新订阅', () => {
  it('命中作用域的水位推进时重跑 load，不命中的不重跑', async () => {
    const stub = fetchStub().on('GET', ITEM, (req) => ({ name: `${req.path} #${stub.requests('GET', req.path).length}` }));
    const { result } = renderSeriesItem('7');
    await waitFor(() => expect(result.current.name).toBe('/api/items/7 #1'));

    act(() => result.current.invalidate({ seriesId: '8', areas: ['catalog'] }));
    act(() => result.current.invalidate({ areas: ['stats'] }));
    await settle();
    expect(stub.requests('GET', ITEM)).toHaveLength(1);

    act(() => result.current.invalidate({ seriesId: '7', areas: ['catalog'] }));
    await waitFor(() => expect(result.current.name).toBe('/api/items/7 #2'));
    act(() => result.current.invalidate());
    await waitFor(() => expect(result.current.name).toBe('/api/items/7 #3'));
  });

  it('声明多个作用域时任一命中就重跑，一次推进命中几个也只重跑一次', async () => {
    vi.stubGlobal('EventSource', Source);
    const stub = fetchStub().on('GET', ITEM, (req) => ({ name: `#${stub.requests('GET', req.path).length}` }));
    const { result } = renderHook(() => {
      const [name, setName] = useState<string | null>(null);
      const request = useLatestRequest({ refresh: [{ area: 'stats' }, { area: 'reviews' }], onRefresh: () => { void load(); } });
      const load = useCallback(() => request.run((signal) => getItem(1, signal), { onSuccess: setName }), [request]);
      useEffect(() => { void load(); }, [load]);
      return { name, invalidate: useLibraryInvalidation() };
    }, { wrapper: SessionWrapper });
    await waitFor(() => expect(result.current.name).toBe('#1'));

    act(() => result.current.invalidate({ areas: ['collections'] }));
    await settle();
    expect(stub.requests('GET', ITEM)).toHaveLength(1);

    act(() => result.current.invalidate({ areas: ['reviews'] }));
    await waitFor(() => expect(result.current.name).toBe('#2'));
    act(() => result.current.invalidate({ areas: ['stats'] }));
    await waitFor(() => expect(result.current.name).toBe('#3'));
    act(() => result.current.invalidate({ areas: ['stats', 'reviews'] }));
    await waitFor(() => expect(result.current.name).toBe('#4'));
    await settle();
    expect(stub.requests('GET', ITEM)).toHaveLength(4);
  });

  it('换了作用域本身不算刷新：换系列只取一次', async () => {
    const stub = fetchStub().on('GET', ITEM, (req) => ({ name: req.path }));
    const { result, rerender } = renderSeriesItem('7');
    await waitFor(() => expect(result.current.name).toBe('/api/items/7'));
    act(() => result.current.invalidate({ seriesId: '8', areas: ['catalog'] }));

    rerender({ id: '8' });
    await waitFor(() => expect(result.current.name).toBe('/api/items/8'));
    await settle();
    expect(stub.requests('GET', '/api/items/8')).toHaveLength(1);
  });
});
