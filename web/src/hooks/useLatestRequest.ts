/**
 * 请求生命周期的唯一原语（mm-adr-0020）：读的最新者胜、挂载与应用会话的双重有效期、真正中止、超时与打断的归类、
 * 按作用域订阅刷新水位；写的有效期、声明式失效与结局交接也归它。它只接 `(signal) => Promise<T>`，
 * 不包装 fetch、不改响应形状、不缓存结果。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAbortFailure, REQUEST_TIMEOUT_MS } from '../api/http';
import { useLibraryInvalidation, useLibraryRefresh, useSessionActive } from '../session/ApplicationSessionProvider';
import { refreshScopeKey, type LibraryChange, type LibraryRefreshScopes } from '../session/refreshHits';

/**
 * Load 是一次请求：把 signal 原样交给 fetch。run 与 follow 的 signal 在被取代、invalidate、卸载、换作用域、
 * 会话结束或超过 REQUEST_TIMEOUT_MS 时中止；write 的 signal 只在超时时中止。都不必再自挂 AbortSignal.timeout。
 */
export type Load<T> = (signal: AbortSignal) => Promise<T>;

/**
 * LatestRequestHandlers 是界面副作用的唯一通道，只在这次请求仍然有效时调用：组件仍挂着、scope 没换、应用会话
 * 也没换，读另要仍是最新一代。失效之后迟到的结果与失败一律不调用，所以写状态、toast、离线写入都写在这里；
 * await 拿到的结局只给之后的控制流用。
 */
export interface LatestRequestHandlers<T> {
  onSuccess?: (value: T) => void;
  /** 失败交给调用方提示。超时也走这里，error 是 name 为 TimeoutError 的 DOMException；被新输入打断的不走。 */
  onError?: (error: unknown) => void;
  /** 成功或失败之后调用；迟到的请求不调用，所以 loading 只由当前请求关掉。 */
  onSettled?: () => void;
}

/**
 * WriteHandlers 另外声明这次写影响的刷新范围。invalidates 是一份固定的库改动，或由答复算出（算出 null 就不广播）。
 * 写提交成功（load 兑现）后原语立即广播，先于 onSuccess，作用域失效了也照发：写已经提交，别处的投影该刷新。
 * 失败不广播，所以部分提交也要广播的写，load 把它兑现成答复而不是抛出。不是由写引起的失效（推送、传输结束）
 * 照旧直接调 useLibraryInvalidation。
 */
export interface WriteHandlers<T> extends LatestRequestHandlers<T> {
  invalidates?: LibraryChange | ((value: T) => LibraryChange | null);
}

/**
 * ReadOutcome 是一次 run 或 follow 的结局，只给 await 之后的控制流用。
 * - landed：落地。own 为 true 时落地的就是这一次，带值；own 为 false 时这一次被同实例后一次 run 取代，落地的是
 *   取代链的链尾，值不交接（链尾自己的 onSuccess 已经应用过它）。
 * - failed：这一次失败，或接手它的链尾失败，带错误；超时的错误是 name 为 TimeoutError 的 DOMException。
 * - void：作废。在落地之前被 invalidate、卸载、换作用域或会话结束，且没有后继的 run；follow 被 run 取代也是作废。
 */
export type ReadOutcome<T> = { status: 'landed'; own: true; value: T } | HandedOver;

/** FollowOutcome 是 follow 的结局：follow 从不交接，落地的总是它自己，带值。 */
export type FollowOutcome<T> = Exclude<ReadOutcome<T>, { own: false }>;

/** HandedOver 是被取代的 run 能拿到的结局：链尾的命运，不带值。 */
type HandedOver = { status: 'landed'; own: false } | { status: 'failed'; error: unknown } | { status: 'void' };

/**
 * WriteOutcome 是一次 write 自己的结局，从不交接：done 带答复，failed 带错误（超时同 ReadOutcome）；
 * void 指完成时作用域已经失效，不论写有没有提交，声明的失效照样已经广播。
 */
export type WriteOutcome<T> = { status: 'done'; value: T } | { status: 'failed'; error: unknown } | { status: 'void' };

/** VOID 是作废的结局，读和写共用。 */
export const VOID = { status: 'void' } as const;

export interface LatestRequest {
  /**
   * run 发起最新一次读，取代并中止这个实例上在飞的全部读，不碰写。被后一次 run 取代的那次不调 handler，等待者
   * 拿到整条取代链最终的命运：链尾落地（不带值）、失败（带错误）或作废。不变量：同一实例上的多次 run 是同一个
   * 投影的重取，分页与变体也算，所以「刷新了没有」只问链尾；加载另一个投影要另开实例。
   */
  run: <T>(load: Load<T>, handlers?: LatestRequestHandlers<T>) => Promise<ReadOutcome<T>>;
  /**
   * follow 加入当前这一代的读，不取代任何请求；会被之后的 run 取代，取代时一律作废、不交接，因为它加载的不是
   * 同一个投影。用在轮询、相邻书、下一本书 id、任务恢复这类读，不用来发写。
   */
  follow: <T>(load: Load<T>, handlers?: LatestRequestHandlers<T>) => Promise<FollowOutcome<T>>;
  /**
   * write 发一次写。它和 run、follow 同实例同作用域，但不取代任何请求，也不被 run 或 invalidate 作废；load 只拿到
   * 超时 signal，卸载、换作用域、会话结束都不中止已发出的写。handler 只在作用域仍有效时调用，返回这次写自己的
   * WriteOutcome；声明的失效见 WriteHandlers。作用域失效之后才发起的写照样发出，一出生就作废。
   */
  write: <T>(load: Load<T>, handlers?: WriteHandlers<T>) => Promise<WriteOutcome<T>>;
  /** invalidate 作废并中止在飞的全部读，用在选中项被清空、没有后继请求的地方；写不受影响。 */
  invalidate: () => void;
  /** isCurrent 报告这个 LatestRequest 所属的作用域是否仍然有效：组件仍挂着、scope 没换、应用会话也没换。 */
  isCurrent: () => boolean;
}

/**
 * LatestRequestOptions：scope 是这批请求所属的作用域，比如页面内选中的对象。每个 scope 值拿到各自的
 * LatestRequest：scope 一换，旧作用域在飞的读作废并中止，在飞的写照常提交但不调 handler；旧闭包之后发起的
 * run、follow 与 write 一出生就作废，不取代新 scope 的请求。要手动结束一个作用域（比如清掉一次会话），把纪元编进
 * scope 值、结束时加一；几个实例传同一个 scope 值，就共享同一个作用域。别的字段声明刷新订阅（RefreshSubscription）。
 */
export interface LatestRequestOptions extends Partial<RefreshSubscription> {
  scope?: string | number;
}

/**
 * RefreshSubscription 声明这个消费者关心的刷新作用域，可以是一个或几个。任一作用域命中的水位推进时原语调用
 * onRefresh，一次推进命中几个也只调用一次，通常就是用 run 静默重取一遍；不命中的推进不调用。作用域本身换了
 * （比如换了系列）不算刷新，那次取数由消费者自己发。
 */
export interface RefreshSubscription {
  refresh: LibraryRefreshScopes;
  onRefresh: () => void;
}

/**
 * useLatestRequest 返回一个稳定的 LatestRequest（scope 换了才换一个），可以直接放进 effect 依赖。
 * 有效期检查永远开启，没有关闭选项。
 *
 *     const request = useLatestRequest({ refresh: { seriesId, area: 'catalog' }, onRefresh: () => { void load(); } });
 *     const load = useCallback(() => request.run(async (signal) => {
 *       const res = await fetch(`/api/series/${seriesId}/context`, { signal, headers: localeHeaders() });
 *       await throwIfNotOk(res);
 *       return (await res.json()) as SeriesContextResponse;
 *     }, { onSuccess: setContext, onError: (err) => showToast(getApiErrorMessage(err, t('…')), 'error') }), [request, seriesId]);
 *     useEffect(() => { void load(); }, [load]);
 *
 *     const saved = await request.write((signal) => saveSeries(seriesId, draft, signal), {
 *       invalidates: { areas: ['catalog'] },
 *       onSuccess: () => setIsEditing(false),
 *       onError: (err) => showToast(getApiErrorMessage(err, t('…')), 'error'),
 *     });
 *     if (saved.status === 'done' && (await load()).status === 'failed') showToast(t('…refreshFailed'), 'error');
 */
export function useLatestRequest(options: LatestRequestOptions = {}): LatestRequest {
  const isSessionActive = useSessionActive();
  const invalidateLibrary = useLibraryInvalidation();
  useRefreshSubscription(options);
  const [generations] = useState(() => ({ current: openGeneration() }));
  const mounted = useRef(true);
  const inFlight = useRef(new Set<AbortController>());
  // 这批请求属于哪个作用域。渲染时就换：换了 scope 之后、effect 跑到之前迟到的响应，也认得出是旧作用域的。
  const activeScope = useRef({ scope: options.scope });
  if (activeScope.current.scope !== options.scope) activeScope.current = { scope: options.scope };
  const owner = activeScope.current;

  // end 结束当前这一代并中止在飞的读：打开它的 run 的等待者接上 successor 的命运，没有后继就作废。
  const end = useCallback((successor?: Generation) => {
    const ended = generations.current;
    generations.current = successor ?? openGeneration();
    ended.settle(successor ? successor.fate : VOID);
    inFlight.current.forEach((controller) => controller.abort());
  }, [generations]);
  const invalidate = useCallback(() => end(), [end]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      invalidate();
    };
  }, [invalidate]);
  useEffect(() => {
    activeScope.current = owner;
    // 换了作用域：旧作用域在飞的读作废并中止。
    return invalidate;
  }, [owner, invalidate]);

  const scopeLive = useCallback(() => mounted.current && activeScope.current === owner, [owner]);
  const isCurrent = useCallback(() => scopeLive() && isSessionActive(), [scopeLive, isSessionActive]);

  // settle 结算一次读：仍有效时调 handler 并返回它自己的结局，已失效时返回 null。opener 是打开这一代的那次 run，
  // 只有它定下这一代的命运。
  const settle = useCallback(
    async <T>(generation: Generation, opener: boolean, load: Load<T>, handlers: LatestRequestHandlers<T>): Promise<FollowOutcome<T> | null> => {
      // 取消原因不止一个，AbortSignal.any 又高于 mm-adr-0018 的兼容下限：一个 controller，谁都可以中止它。
      const controller = new AbortController();
      inFlight.current.add(controller);
      const timer = setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), REQUEST_TIMEOUT_MS);
      // 会话结束会卸载整棵会话子树，这里另查会话，是为了堵住会话已结束、卸载清理还没跑到的那一段。
      const current = () => generation === generations.current && isCurrent();
      // 卸载或会话结束之后才发起的（比如写完接着读）一出生就作废：load 照样调用，拿到的 signal 已中止。
      if (!current()) controller.abort();
      try {
        const value = await load(controller.signal);
        if (!current()) return null;
        // 先定命运再调 handler：handler 里接着发的 run 不能把这一代改判成交接。
        if (opener) generation.settle(LANDED_HANDED_OVER);
        handlers.onSuccess?.(value);
        return { status: 'landed', own: true, value };
      } catch (error) {
        if (!current()) return null;
        // 取代、invalidate、卸载都会先作废这一次，仍有效却因中止失败只能是超时：按超时报，不管浏览器报成哪种中止。
        const failure: unknown = controller.signal.aborted && isAbortFailure(error) ? controller.signal.reason : error;
        if (opener) generation.settle({ status: 'failed', error: failure });
        handlers.onError?.(failure);
        return { status: 'failed', error: failure };
      } finally {
        clearTimeout(timer);
        inFlight.current.delete(controller);
        if (current()) handlers.onSettled?.();
      }
    },
    [generations, isCurrent],
  );

  // 被取代的 run 等这一代的命运；旧作用域或卸载之后发起的 run 不取代谁，结算在 STALE 上，一出生就作废。
  const run = useCallback(
    async <T>(load: Load<T>, handlers: LatestRequestHandlers<T> = {}): Promise<ReadOutcome<T>> => {
      if (!scopeLive()) return (await settle(STALE, false, load, handlers)) ?? VOID;
      const generation = openGeneration();
      end(generation);
      return (await settle(generation, true, load, handlers)) ?? (isCurrent() ? generation.fate : VOID);
    },
    [end, settle, scopeLive, isCurrent],
  );

  const follow = useCallback(
    async <T>(load: Load<T>, handlers: LatestRequestHandlers<T> = {}): Promise<FollowOutcome<T>> =>
      (await settle(scopeLive() ? generations.current : STALE, false, load, handlers)) ?? VOID,
    [generations, settle, scopeLive],
  );

  const write = useCallback(
    async <T>(load: Load<T>, handlers: WriteHandlers<T> = {}): Promise<WriteOutcome<T>> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), REQUEST_TIMEOUT_MS);
      try {
        const value = await load(controller.signal);
        const change = typeof handlers.invalidates === 'function' ? handlers.invalidates(value) : handlers.invalidates;
        if (change) invalidateLibrary(change);
        if (!isCurrent()) return VOID;
        handlers.onSuccess?.(value);
        return { status: 'done', value };
      } catch (error) {
        if (!isCurrent()) return VOID;
        // 只有超时会中止写的 signal。
        const failure: unknown = controller.signal.aborted && isAbortFailure(error) ? controller.signal.reason : error;
        handlers.onError?.(failure);
        return { status: 'failed', error: failure };
      } finally {
        clearTimeout(timer);
        if (isCurrent()) handlers.onSettled?.();
      }
    },
    [invalidateLibrary, isCurrent],
  );

  return useMemo(() => ({ run, follow, write, invalidate, isCurrent }), [run, follow, write, invalidate, isCurrent]);
}

/**
 * Generation 是一代读：由一次 run 打开（或由 invalidate 留下一代空的给 follow 加入），被下一次 run 或 invalidate
 * 结束。fate 是打开它的那次 run 的最终命运：它自己落地或失败；被下一次 run 取代就接上下一代的 fate；没有后继就作废。
 * settle 只有第一次生效。
 */
interface Generation {
  fate: Promise<HandedOver>;
  settle: (fate: HandedOver | Promise<HandedOver>) => void;
}

function openGeneration(): Generation {
  let settle!: Generation['settle'];
  // Promise.withResolvers 高于 mm-adr-0018 的兼容下限。
  const fate = new Promise<HandedOver>((resolve) => { settle = resolve; });
  return { fate, settle };
}

// STALE 不会是任何实例的当前一代，结算在它上面的读一出生就作废。
const STALE: Generation = { fate: Promise.resolve(VOID), settle: () => {} };

// LANDED_HANDED_OVER 是链尾落地时交给被取代的等待者的结局：值由链尾自己的 onSuccess 应用，不交接。
const LANDED_HANDED_OVER = { status: 'landed', own: false } as const;

function useRefreshSubscription(subscription: Partial<RefreshSubscription>) {
  const scope = subscription.refresh;
  const watermark = useLibraryRefresh(scope);
  const scopeKey = scope ? refreshScopeKey(scope) : '';
  const onRefresh = useRef(subscription.onRefresh);
  onRefresh.current = subscription.onRefresh;
  const seen = useRef({ scopeKey, watermark });
  useEffect(() => {
    const previous = seen.current;
    seen.current = { scopeKey, watermark };
    // 读的水位键换了，前后两个水位不可比，数字变了也不是刷新。
    if (!scopeKey || previous.scopeKey !== scopeKey || previous.watermark === watermark) return;
    onRefresh.current?.();
  }, [scopeKey, watermark]);
}
