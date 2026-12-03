/**
 * 取数生命周期的唯一原语（mm-adr-0020）：最新者胜、挂载与应用会话的双重有效期、真正中止、超时与打断的归类、
 * 按作用域订阅刷新水位。它不包装 fetch、不改响应形状、不缓存结果，调用处照旧直接写 fetch。
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { isAbortFailure, REQUEST_TIMEOUT_MS } from '../api/http';
import { useLibraryRefresh, useSessionActive } from '../session/ApplicationSessionProvider';
import { refreshScopeKey, type LibraryRefreshScopes } from '../session/refreshHits';

/**
 * Load 是一次取数：把 signal 原样交给 fetch，`fetch(url, { signal, headers: localeHeaders() })`。
 * signal 在被取代、invalidate、卸载、会话结束或超过 REQUEST_TIMEOUT_MS 时中止，不必再自挂 AbortSignal.timeout。
 * 写请求不要接这个 signal：已经发出的写不会因为界面换了目标就该半路断开。
 */
export type Load<T> = (signal: AbortSignal) => Promise<T>;

/**
 * LatestRequestHandlers 只在这次请求仍然有效时调用：它仍是最新一次，组件仍挂着，应用会话也没换。
 * 失效之后迟到的结果与失败一律不调用，所以 toast、离线写入、失效广播都写在这里，而不是 await 之后。
 */
export interface LatestRequestHandlers<T> {
  onSuccess?: (value: T) => void;
  /** 失败交给调用方提示。超时也走这里，error 是 name 为 TimeoutError 的 DOMException；被新输入打断的不走。 */
  onError?: (error: unknown) => void;
  /** 成功或失败之后调用；迟到的请求不调用，所以 loading 只由当前请求关掉。 */
  onSettled?: () => void;
}

export interface LatestRequest {
  /** run 发起最新一次取数，取代并中止在飞的全部请求。返回值在失败或失效时是 undefined。 */
  run: <T>(load: Load<T>, handlers?: LatestRequestHandlers<T>) => Promise<T | undefined>;
  /** follow 跟随当前这一次：会被之后的 run 取代，但不取代在飞的请求。 */
  follow: <T>(load: Load<T>, handlers?: LatestRequestHandlers<T>) => Promise<T | undefined>;
  /** invalidate 作废并中止在飞的全部请求，用在选中项被清空、没有后继请求的地方。 */
  invalidate: () => void;
  /**
   * isCurrent 报告这个 LatestRequest 所属的作用域是否仍然有效：组件仍挂着、scope 没换、应用会话也没换。
   * 不走 run 的写请求写完之后据此决定还要不要刷新、提示；失效广播照发，那是已经提交的事实。
   */
  isCurrent: () => boolean;
}

/**
 * LatestRequestOptions：scope 是这批请求所属的对象，比如系列 id。每个 scope 拿到各自的 LatestRequest：
 * scope 一换，旧的那个在飞的请求作废并中止，它之后的 run 与 follow 一出生就作废、不取代新 scope 的请求，
 * isCurrent 也变成 false。别的字段声明刷新订阅（RefreshSubscription）。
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
 */
export function useLatestRequest(options: LatestRequestOptions = {}): LatestRequest {
  const isSessionActive = useSessionActive();
  useRefreshSubscription(options);
  const generationRef = useRef(0);
  const mounted = useRef(true);
  const inFlight = useRef(new Set<AbortController>());
  // 这批请求属于哪个作用域。渲染时就换：换了 scope 之后、effect 跑到之前迟到的响应，也认得出是旧作用域的。
  const activeScope = useRef({ scope: options.scope });
  if (activeScope.current.scope !== options.scope) activeScope.current = { scope: options.scope };
  const owner = activeScope.current;

  const invalidate = useCallback(() => {
    generationRef.current += 1;
    inFlight.current.forEach((controller) => controller.abort());
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      invalidate();
    };
  }, [invalidate]);
  useEffect(() => {
    activeScope.current = owner;
    // 换了作用域：旧作用域在飞的请求作废并中止。
    return invalidate;
  }, [owner, invalidate]);

  const scopeLive = useCallback(() => mounted.current && activeScope.current === owner, [owner]);
  const isCurrent = useCallback(() => scopeLive() && isSessionActive(), [scopeLive, isSessionActive]);

  const settle = useCallback(
    async <T>(generation: number, load: Load<T>, handlers: LatestRequestHandlers<T>) => {
      // 取消原因不止一个，AbortSignal.any 又高于 mm-adr-0018 的兼容下限：一个 controller，谁都可以中止它。
      const controller = new AbortController();
      inFlight.current.add(controller);
      const timer = setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), REQUEST_TIMEOUT_MS);
      // 会话结束会卸载整棵会话子树，这里另查会话，是为了堵住会话已结束、卸载清理还没跑到的那一段。
      const current = () => generation === generationRef.current && isCurrent();
      // 卸载或会话结束之后才发起的（比如写完接着读）一出生就作废：load 照样调用，写请求不接 signal 所以照常发出。
      if (!current()) controller.abort();
      try {
        const value = await load(controller.signal);
        if (!current()) return undefined;
        handlers.onSuccess?.(value);
        return value;
      } catch (error) {
        if (!current()) return undefined;
        // 取代、invalidate、卸载都会先作废这一次，仍有效却因中止失败只能是超时：按超时报，不管浏览器报成哪种中止。
        handlers.onError?.(controller.signal.aborted && isAbortFailure(error) ? controller.signal.reason : error);
        return undefined;
      } finally {
        clearTimeout(timer);
        inFlight.current.delete(controller);
        if (current()) handlers.onSettled?.();
      }
    },
    [isCurrent],
  );

  // 旧作用域或卸载之后发起的 run 不取代谁：它按一个永远不会是当前的世代结算，一出生就作废。
  const run = useCallback(
    <T>(load: Load<T>, handlers: LatestRequestHandlers<T> = {}) => {
      if (!scopeLive()) return settle(STALE_GENERATION, load, handlers);
      invalidate();
      return settle(generationRef.current, load, handlers);
    },
    [invalidate, settle, scopeLive],
  );

  const follow = useCallback(
    <T>(load: Load<T>, handlers: LatestRequestHandlers<T> = {}) => settle(scopeLive() ? generationRef.current : STALE_GENERATION, load, handlers),
    [settle, scopeLive],
  );

  return useMemo(() => ({ run, follow, invalidate, isCurrent }), [run, follow, invalidate, isCurrent]);
}

// STALE_GENERATION 不会等于任何世代：世代号从 0 起只增不减。
const STALE_GENERATION = -1;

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
