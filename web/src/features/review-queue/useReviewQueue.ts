/**
 * 审阅队列：两个审阅收件箱共用的条目、活动项与标记，无限滚动的游标与哨兵，标完跳下一条，按批执行标记，单条写就地替换。
 * 每个收件箱只给一个 adapter；最新者胜、有效期与写的失效声明都经取数原语。
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getApiErrorMessage } from '../../api/http';
import { useToast } from '../../components/ToastProvider';
import { sameScope, useLatestRequest, type Load, type RequestScope, type WriteHandlers, type WriteOutcome } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import type { LibraryChange } from '../../session/refreshHits';
import { REVIEWS_REFRESH } from '../../session/refreshScopes';
import { batchSeverity, emptyBatchResult, mergeBatchResults, type BatchResult } from './batchResult';

/** ReviewMark 是对一条待处理条目的标记：执行时同意或拒绝。 */
export type ReviewMark = 'apply' | 'reject';

type Marks = Readonly<Record<number, ReviewMark>>;

const NO_MARKS: Marks = {};

/** ReviewPage 是一页条目与筛选下的总数。 */
export interface ReviewPage<T> {
  items: readonly T[];
  total: number;
}

/** ReviewQueueAdapter 是一个收件箱给队列的全部输入。 */
export interface ReviewQueueAdapter<T extends { id: number }> {
  /** fetchPage 取从 offset 起的一页；筛选与页长由 adapter 自己带上，signal 原样交给请求。 */
  fetchPage: (offset: number, signal: AbortSignal) => Promise<ReviewPage<T>>;
  /** submit 提交一批同一标记的条目并给出汇总。 */
  submit: BatchSubmit;
  /** isPending 判断条目是否还待处理；只有待处理的能标记，标完跳下一条也只落在待处理的上。 */
  isPending: (item: T) => boolean;
}

/** BatchSubmit 说明标记怎样分批提交。 */
export interface BatchSubmit {
  /** size 是一批最多几条。 */
  size: number;
  /** send 提交一批同一标记的条目，答复按 6 桶归好的结局；整批失败就抛错，这一批的每条都算失败。 */
  send: (action: ReviewMark, ids: number[], signal: AbortSignal) => Promise<BatchResult>;
  /** appliedChange 是一批里有条目应用了（含部分应用）时声明的失效。 */
  appliedChange: LibraryChange;
}

/** ItemWriteHandlers 是单条写的 handler：原语的那几个，加上怎样从答复得出这一条的权威版本。 */
export interface ItemWriteHandlers<T, R> extends WriteHandlers<R> {
  /** replace 由已加载的那一条与答复得出权威条目；答复就是整条时直接返回答复。 */
  replace: (current: T, reply: R) => T;
}

export interface ReviewQueueOptions {
  /** scope 是当前筛选：换了就是另一份列表，旧列表在飞的请求作废，标记清空，重取第一页。比较规则同取数原语的 scope。 */
  scope: RequestScope;
  /** text 是这个收件箱的失败文案，服务端没给原因时用。 */
  text: { loadFailed: string; actionFailed: string };
}

/** ReviewQueue 是页面从队列拿到的全部东西。 */
export interface ReviewQueue<T> {
  /** items 是已加载的条目，按 id 去重；total 是筛选下的总数。 */
  items: readonly T[];
  total: number;
  hasMore: boolean;
  /** loading 是第一页在加载；loadingMore 是滚动加载下一页。 */
  loading: boolean;
  loadingMore: boolean;
  /** reload 回到第一页重取，标记留着。 */
  reload: () => void;
  /** scrollRootRef 挂在列表的滚动容器上，sentinelRef 挂在列表末尾的哨兵上：哨兵进入视口就加载下一页。 */
  scrollRootRef: (node: Element | null) => void;
  sentinelRef: (node: Element | null) => void;
  /** active 是右栏显示的那一条：第一页落地时是第一条，之后由 select 与标完跳下一条移动。 */
  active: T | null;
  select: (id: number) => void;
  markOf: (id: number) => ReviewMark | undefined;
  /** marked 是同意与拒绝各标了几条。 */
  marked: { apply: number; reject: number };
  /** mark 给待处理的条目打上标记，已是这个标记就取消；打上之后活动项跳到下一条待处理、没标记的。 */
  mark: (item: T, action: ReviewMark) => void;
  clearMarks: () => void;
  /** executing 是标记正在执行。 */
  executing: boolean;
  /** execute 执行全部标记，规则见实现处；没有标记或已在执行时答 false，否则执行完答 true。 */
  execute: () => Promise<boolean>;
  /**
   * writeItem 发一次只动条目 id 的写，比如单条裁决、保存草稿。成功后先用 replace 得出的权威条目替换已加载的那一条，
   * 条数、位置与活动项不变，再调 onSuccess。它和翻页同一个作用域：筛选换了之后才答复的写不碰新列表、不调 handler。
   */
  writeItem: <R>(id: number, load: Load<R>, handlers: ItemWriteHandlers<T, R>) => Promise<WriteOutcome<R>>;
}

/** useReviewQueue 持有一个收件箱的队列。adapter 每次渲染都可以换，队列总用最新的那个。 */
export function useReviewQueue<T extends { id: number }>(adapter: ReviewQueueAdapter<T>, options: ReviewQueueOptions): ReviewQueue<T> {
  const { showToast } = useToast();
  const { t } = useI18n();
  const latest = useRef({ adapter, text: options.text });
  latest.current = { adapter, text: options.text };

  const [items, setItems] = useState<readonly T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [scrollRoot, scrollRootRef] = useState<Element | null>(null);
  const [sentinel, sentinelRef] = useState<Element | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [executing, setExecuting] = useState(false);
  const running = useRef(false);
  const hasMore = items.length < total;
  const active = activeId == null ? null : items.find((item) => item.id === activeId) ?? null;

  // 标记属于筛选：换了筛选就清空，换回来也不复活。在渲染时清，这一次渲染就已经不带旧标记。
  const { scope } = options;
  const [markState, setMarkState] = useState<{ scope: RequestScope; marks: Marks }>({ scope, marks: NO_MARKS });
  const marksInScope = sameScope(markState.scope, scope);
  if (!marksInScope) setMarkState({ scope, marks: NO_MARKS });
  const marks = marksInScope ? markState.marks : NO_MARKS;

  // 游标影子：屏幕上那份列表的条数与还有没有下一页，也是下一次翻页的 offset。必须在布局阶段同步：提交与 passive
  // effect 之间隔着一个任务，浏览器可能在这个缝里派发哨兵的回调，读到上一页的游标就会重取已加载的那一页，取回的
  // 条目被去重整份丢掉，条数不变、哨兵也不会再触发，无限滚动停在原地。
  const cursor = useRef({ loaded: 0, hasMore: true });
  useLayoutEffect(() => {
    cursor.current = { loaded: items.length, hasMore };
  }, [hasMore, items.length]);
  // busy 是有一页在加载：滚动加载不叠加，重置照发并取代它。
  const busy = useRef(false);

  // 审核区的刷新回到第一页。执行标记期间不重取：执行完本来就回到第一页，中途重取只会让列表在提交间闪回加载态。
  const request = useLatestRequest({ scope, refresh: REVIEWS_REFRESH, onRefresh: () => { if (!running.current) void load(true); } });

  // load 重置时取第一页，否则接着已加载的取下一页；答复它自己那一页的条目，被取代或作废时为空。
  const load = useCallback(async (reset: boolean): Promise<readonly T[]> => {
    if (!reset && (busy.current || !cursor.current.hasMore)) return [];
    busy.current = true;
    if (reset) setLoading(true);
    else setLoadingMore(true);
    const offset = reset ? 0 : cursor.current.loaded;
    const outcome = await request.run((signal) => latest.current.adapter.fetchPage(offset, signal), {
      onSuccess: (page) => {
        setItems((current) => (reset ? page.items : [...current, ...page.items.filter((item) => !current.some((existing) => existing.id === item.id))]));
        setTotal(page.total);
        setActiveId((current) => {
          if (!reset && current != null) return current;
          if (current != null && page.items.some((item) => item.id === current)) return current;
          return page.items[0]?.id ?? null;
        });
      },
      onError: (err) => {
        showToast(getApiErrorMessage(err, latest.current.text.loadFailed), 'error');
        if (reset) {
          setItems([]);
          setTotal(0);
        }
      },
      onSettled: () => {
        busy.current = false;
        setLoading(false);
        setLoadingMore(false);
      },
    });
    return outcome.status === 'landed' && outcome.own ? outcome.value.items : [];
  }, [request, showToast]);

  useEffect(() => {
    void load(true);
  }, [load]);

  // 每加载一页就换一个观察器：哨兵仍在视口里时，新观察器的初始通知接着加载下一页。也在布局阶段挂：哨兵一进 DOM
  // 就有人盯着。
  useLayoutEffect(() => {
    if (!sentinel) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void load(false);
    }, { root: scrollRoot, rootMargin: '160px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [items.length, load, scrollRoot, sentinel]);

  // focusNext 把活动项移到 id 之后第一条待处理、没标记的条目；已加载的里没有，就加载下一页接着找。
  const focusNext = (id: number, nextMarks: Marks) => {
    const { isPending } = latest.current.adapter;
    const eligible = (item: T) => isPending(item) && !nextMarks[item.id];
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return;
    const next = items.slice(index + 1).find(eligible);
    if (next) {
      setActiveId(next.id);
      return;
    }
    if (!cursor.current.hasMore) return;
    void load(false).then((loaded) => {
      const found = loaded.find(eligible);
      if (found) setActiveId(found.id);
    });
  };

  const mark = (item: T, action: ReviewMark) => {
    if (!latest.current.adapter.isPending(item)) return;
    const next = { ...marks };
    const clearing = next[item.id] === action;
    if (clearing) delete next[item.id];
    else next[item.id] = action;
    setMarkState({ scope, marks: next });
    if (!clearing) focusNext(item.id, next);
  };

  // execute 按 apply、reject 的顺序分批提交标记。一批失败不拦后面的批次；全部提交完，成功的清掉标记、失败的留着
  // 重试，汇总带上第一个失败的原因，再回到第一页。筛选换了或页面卸下时，已开始的提交照样做完，界面不动。
  const execute = async () => {
    const { submit } = latest.current.adapter;
    const marked = Object.entries(marks).map(([id, action]) => ({ id: Number(id), action }));
    if (running.current || marked.length === 0) return false;
    running.current = true;
    setExecuting(true);
    try {
      let result = emptyBatchResult();
      for (const action of ['apply', 'reject'] as const) {
        const ids = marked.filter((entry) => entry.action === action).map((entry) => entry.id);
        for (let start = 0; start < ids.length; start += submit.size) {
          const batch = ids.slice(start, start + submit.size);
          const outcome = await request.write((signal) => submit.send(action, batch, signal), {
            invalidates: (sent) => (sent.applied.length + sent.partial.length > 0 ? submit.appliedChange : null),
          });
          if (outcome.status === 'done') result = mergeBatchResults(result, outcome.value);
          if (outcome.status === 'failed') result = mergeBatchResults(result, { ...emptyBatchResult(), failed: batch, failure: outcome.error });
        }
      }
      if (!request.isCurrent()) return true;
      const submitted = new Set(marked.map((entry) => entry.id));
      const failed = new Set(result.failed);
      setMarkState((current) => ({
        scope,
        marks: Object.fromEntries(Object.entries(sameScope(current.scope, scope) ? current.marks : NO_MARKS)
          .filter(([id]) => !submitted.has(Number(id)) || failed.has(Number(id)))),
      }));
      const counts = t('reviewInbox.toast.markedApplied', {
        applied: result.applied.length,
        rejected: result.rejected.length,
        partial: result.partial.length,
        skipped: result.skipped.length,
        conflict: result.conflict.length,
        failed: result.failed.length,
      });
      showToast(result.failure === undefined
        ? counts
        : t('reviewInbox.toast.firstFailure', { summary: counts, reason: getApiErrorMessage(result.failure, latest.current.text.actionFailed) }),
      batchSeverity(result));
      await load(true);
      return true;
    } finally {
      running.current = false;
      setExecuting(false);
    }
  };

  const markList = Object.values(marks);
  return {
    items,
    total,
    hasMore,
    loading,
    loadingMore,
    reload: () => { void load(true); },
    scrollRootRef,
    sentinelRef,
    active,
    select: setActiveId,
    markOf: (id) => marks[id],
    marked: { apply: markList.filter((action) => action === 'apply').length, reject: markList.filter((action) => action === 'reject').length },
    mark,
    clearMarks: () => setMarkState({ scope, marks: NO_MARKS }),
    executing,
    execute,
    writeItem: (id, send, { replace, onSuccess, ...handlers }) => request.write(send, {
      ...handlers,
      onSuccess: (reply) => {
        setItems((current) => current.map((existing) => (existing.id === id ? replace(existing, reply) : existing)));
        onSuccess?.(reply);
      },
    }),
  };
}
