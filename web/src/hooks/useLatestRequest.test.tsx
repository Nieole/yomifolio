/**
 * @vitest-environment jsdom
 *
 * 本文件守卫请求生命周期原语的承诺：只有最近一次 load 的结果能落地，被取代的 run 拿到取代链最终的命运而不拿值；
 * 挂载、作用域或应用会话结束后，迟到的结果与副作用一律不执行；被取代、卸载、会话结束、超时都真的中止读请求，
 * 写只被超时中止，声明的失效提交即广播；超时交给调用方提示，被打断静默放弃；只有命中刷新作用域的水位推进才重取。
 * 破了的话，旧响应盖掉新视图、迟到的 toast 弹到别的页上，或「已保存但刷新失败」这类判断被吞掉。
 */

import { useCallback, useEffect, useState, type PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { getApiErrorMessage, REQUEST_TIMEOUT_MS, sendJSON } from '../api/http';
import { ApplicationSessionProvider, useLibraryInvalidation, useLibraryRefresh } from '../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse, responseHandled, type FetchStub, type StubRequest } from '../test/fetchStub';
import { useLatestRequest, type ReadOutcome } from './useLatestRequest';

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

/** 调用处经 sendJSON 发出，把原语给的 signal 原样交给它。 */
async function getItem(id: number, signal: AbortSignal): Promise<string> {
  return (await sendJSON<{ name: string }>('GET', `/api/items/${id}`, { signal })).name;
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
  savesHeld = [];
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

  it('被取代的 run 等到取代链的链尾落地，拿到落地但不拿值；值只给链尾自己', async () => {
    stubItems();
    const landed: string[] = [];
    const { result } = renderHook(() => useLatestRequest());
    const onSuccess = (v: string) => landed.push(v);

    let ran: Array<Promise<ReadOutcome<string>>> = [];
    act(() => {
      ran = [1, 2, 3].map((id) => result.current.run((signal) => getItem(id, signal), { onSuccess }));
    });
    let firstSettled = false;
    void ran[0].then(() => { firstSettled = true; });
    await deliver(1);
    await deliver(2);
    expect(firstSettled).toBe(false);

    await deliver(3);
    await expect(Promise.all(ran)).resolves.toEqual([
      { status: 'landed', own: false },
      { status: 'landed', own: false },
      { status: 'landed', own: true, value: 'item 3' },
    ]);
    expect(landed).toEqual(['item 3']);
  });

  it('链尾失败时，被取代的 run 拿到链尾的错误；链尾没有后继就被作废时，拿到作废', async () => {
    const stub = stubItems().on('GET', '/api/items/9', () => jsonResponse({ code: 'internal' }, { status: 500 }));
    const { result } = renderHook(() => useLatestRequest());

    let superseded!: Promise<ReadOutcome<string>>;
    let tail!: Promise<ReadOutcome<string>>;
    act(() => {
      superseded = result.current.run((signal) => getItem(1, signal));
      tail = result.current.run((signal) => getItem(9, signal));
    });
    await act(async () => { await Promise.all(stub.requests('GET', '/api/items/9').map(responseHandled)); });
    const failure = await tail;
    expect(failure).toMatchObject({ status: 'failed', error: { status: 500 } });
    await expect(superseded).resolves.toEqual(failure);

    let abandoned!: Promise<ReadOutcome<string>>;
    act(() => {
      abandoned = result.current.run((signal) => getItem(2, signal));
      void result.current.run((signal) => getItem(3, signal));
    });
    act(() => result.current.invalidate());
    await expect(abandoned).resolves.toEqual({ status: 'void' });
  });

  it('follow 被 run 取代时一律作废，不交接', async () => {
    stubItems();
    const called = vi.fn();
    const { result } = renderHook(() => useLatestRequest());

    let followed!: Promise<ReadOutcome<string>>;
    let ran!: Promise<ReadOutcome<string>>;
    act(() => { followed = result.current.follow((signal) => getItem(1, signal), { onSuccess: called, onError: called }); });
    act(() => { ran = result.current.run((signal) => getItem(2, signal)); });
    await deliver(2);
    await deliver(1);

    await expect(ran).resolves.toEqual({ status: 'landed', own: true, value: 'item 2' });
    await expect(followed).resolves.toEqual({ status: 'void' });
    expect(called).not.toHaveBeenCalled();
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
    let ran: Array<Promise<ReadOutcome<string>>> = [];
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

    await expect(Promise.all(ran)).resolves.toEqual([{ status: 'void' }, { status: 'void' }]);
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

  it('isCurrent 在作用域换了或卸载之后为 false', () => {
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

  it('元组作 scope 时逐项比较：每次渲染新建、逐项相同的元组是同一个作用域，任一项变了才换', () => {
    const { result, rerender } = renderHook(({ library, status }) => useLatestRequest({ scope: [library, status] }), {
      initialProps: { library: '1', status: 'pending' },
    });
    const first = result.current;

    rerender({ library: '1', status: 'pending' });
    expect(result.current).toBe(first);
    expect(first.isCurrent()).toBe(true);

    rerender({ library: '1', status: 'applied' });
    expect(first.isCurrent()).toBe(false);
    expect(result.current.isCurrent()).toBe(true);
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

const SAVE = /^\/api\/items\/\d+\/save$/;

// savesHeld 记下每个挂起的 POST /api/items/{id}/save，由用例决定按成功还是失败应答。
let savesHeld: Array<{ req: StubRequest; ok: () => void; fail: () => void }> = [];

function stubSaves(stub: FetchStub = fetchStub()): FetchStub {
  return stub.on('POST', SAVE, (req) =>
    new Promise((resolve) => {
      const id = Number(req.path.split('/')[3]);
      savesHeld.push({
        req,
        ok: () => resolve({ saved: id }),
        fail: () => resolve(new Response(JSON.stringify({ code: 'internal' }), { status: 500, headers: { 'Content-Type': 'application/json' } })),
      });
    }));
}

/** 写请求同样经 sendJSON 发出：原语给的 signal 只管超时。 */
async function saveItem(id: number, signal: AbortSignal): Promise<number> {
  return (await sendJSON<{ saved: number }>('POST', `/api/items/${id}/save`, { signal })).saved;
}

/** 让挂起的保存按 reply 应答，并等这次写的结局。 */
async function answerSave<T>(id: number, reply: 'ok' | 'fail', writing: Promise<T>): Promise<T> {
  const hit = savesHeld.find((h) => h.req.path === `/api/items/${id}/save`);
  if (!hit) throw new Error(`no pending save for item ${id}`);
  savesHeld = savesHeld.filter((h) => h !== hit);
  let outcome!: T;
  await act(async () => {
    hit[reply]();
    outcome = await writing;
  });
  return outcome;
}

describe('useLatestRequest 写', () => {
  it('写不被 run 取代、不被卸载中止；卸载后的写提交了也只返回作废，handler 一个不调', async () => {
    const stub = stubSaves(stubItems());
    const called = vi.fn();
    const { result, rerender } = renderInSession();

    let writing!: Promise<unknown>;
    act(() => { writing = result.current.request.write((signal) => saveItem(1, signal), { onSuccess: called, onError: called, onSettled: called }); });
    act(() => { void result.current.request.run((signal) => getItem(2, signal)); });
    const [save] = stub.requests('POST', SAVE);
    expect(save.signal?.aborted).toBe(false);

    showConsumer = false;
    rerender();
    expect(save.signal?.aborted).toBe(false);
    await expect(answerSave(1, 'ok', writing)).resolves.toEqual({ status: 'void' });
    expect(called).not.toHaveBeenCalled();
  });

  it('作用域仍有效时，写的结局既交给 handler 也原样返回：完成带答复，失败带错误', async () => {
    stubSaves();
    const seen: unknown[] = [];
    const { result } = renderInSession();
    const handlers = { onSuccess: (v: number) => seen.push(['success', v]), onError: (e: unknown) => seen.push(['error', e]), onSettled: () => seen.push('settled') };

    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      first = result.current.request.write((signal) => saveItem(1, signal), handlers);
      second = result.current.request.write((signal) => saveItem(2, signal), handlers);
    });

    await expect(answerSave(1, 'ok', first)).resolves.toEqual({ status: 'done', value: 1 });
    const failed = await answerSave(2, 'fail', second);
    expect(failed).toMatchObject({ status: 'failed', error: { status: 500 } });
    expect(seen).toEqual([['success', 1], 'settled', ['error', (failed as { error: unknown }).error], 'settled']);
  });

  it('提交成功即按声明广播失效，作用域失效之后照发；由答复算出「无」时不广播，失败不广播', async () => {
    stubSaves();
    const { result, rerender } = renderInSession();
    const { request } = result.current;

    let fixed!: Promise<unknown>;
    let computed!: Promise<unknown>;
    let nothing!: Promise<unknown>;
    let failed!: Promise<unknown>;
    act(() => {
      fixed = request.write((signal) => saveItem(1, signal), { invalidates: { areas: ['catalog'] } });
      computed = request.write((signal) => saveItem(2, signal), { invalidates: (saved) => (saved === 2 ? { seriesId: '2' } : null) });
      nothing = request.write((signal) => saveItem(3, signal), { invalidates: () => null });
      failed = request.write((signal) => saveItem(4, signal), { invalidates: { areas: ['catalog'] } });
    });

    await answerSave(1, 'ok', fixed);
    const afterFixed = catalogWatermark;
    expect(afterFixed).toBeGreaterThan(0);
    showConsumer = false;
    rerender();
    await expect(answerSave(2, 'ok', computed)).resolves.toEqual({ status: 'void' });
    const afterComputed = catalogWatermark;
    expect(afterComputed).toBeGreaterThan(afterFixed);
    await answerSave(3, 'ok', nothing);
    await answerSave(4, 'fail', failed);
    expect(catalogWatermark).toBe(afterComputed);
  });

  it('会话结束不中止已发出的写，之后不调 handler，结局作废', async () => {
    const stub = stubSaves();
    const called = vi.fn();
    const { result, rerender } = renderInSession();

    let writing!: Promise<unknown>;
    act(() => { writing = result.current.request.write((signal) => saveItem(1, signal), { onSuccess: called, onError: called, onSettled: called }); });
    identity = '2:regular';
    rerender();

    expect(stub.requests('POST', SAVE)[0].signal?.aborted).toBe(false);
    await expect(answerSave(1, 'fail', writing)).resolves.toEqual({ status: 'void' });
    expect(called).not.toHaveBeenCalled();
  });

  it('写的 load 只拿到超时 signal：过了时限中止，按超时失败交给 onError', async () => {
    vi.useFakeTimers();
    const stub = stubSaves();
    const failed: unknown[] = [];
    const { result } = renderHook(() => useLatestRequest());

    let writing!: Promise<unknown>;
    act(() => { writing = result.current.write((signal) => saveItem(1, signal), { onError: (e) => failed.push(e) }); });
    act(() => result.current.invalidate());
    expect(stub.requests('POST', SAVE)[0].signal?.aborted).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS); });

    expect(stub.requests('POST', SAVE)[0].signal?.aborted).toBe(true);
    await expect(writing).resolves.toMatchObject({ status: 'failed', error: { name: 'TimeoutError' } });
    expect(failed).toEqual([expect.objectContaining({ name: 'TimeoutError' })]);
  });

  it('把纪元编进 scope 值就能手动结束作用域：在飞的读中止，在飞的写照常提交但结局作废', async () => {
    const stub = stubSaves(stubItems());
    const called = vi.fn();
    const { result, rerender } = renderHook(({ epoch }) => useLatestRequest({ scope: `session:${epoch}` }), { initialProps: { epoch: 0 } });
    const ended = result.current;

    let reading!: Promise<unknown>;
    let writing!: Promise<unknown>;
    act(() => {
      reading = ended.run((signal) => getItem(1, signal), { onSuccess: called, onError: called });
      writing = ended.write((signal) => saveItem(2, signal), { onSuccess: called, onError: called });
    });
    rerender({ epoch: 1 });

    expect(stub.requests('GET', ITEM)[0].signal?.aborted).toBe(true);
    expect(stub.requests('POST', SAVE)[0].signal?.aborted).toBe(false);
    await deliver(1);
    await expect(reading).resolves.toEqual({ status: 'void' });
    await expect(answerSave(2, 'ok', writing)).resolves.toEqual({ status: 'void' });
    expect(called).not.toHaveBeenCalled();
    expect(result.current.isCurrent()).toBe(true);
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
