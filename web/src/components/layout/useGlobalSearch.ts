import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorCode, sendJSON } from '../../api/http';
import type { SearchResult } from '../../api/generated';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useBrowseEntry } from '../../session/BrowseHistoryProvider';
import { useSessionQueryScope } from '../../session/ApplicationSessionProvider';
import { isImeComposing } from '../../utils/keyboard';
import { isAnyModalOpen } from '../ui/openModals';
import type { SearchHit } from './types';

export type SearchStatus = 'idle' | 'debouncing' | 'loading' | 'success' | 'error';
export type AppendStatus = 'idle' | 'loading' | 'error' | 'invalid';

/** isSeriesHit 判断命中是系列还是书：选中系列进系列页，选中书进阅读器。 */
export function isSeriesHit(hit: SearchHit): boolean {
  return hit.fields?.type === 'series' || hit.id.startsWith('s_');
}

export function hitDestination(hit: SearchHit): string {
  if (hit.fields?.type === 'author') return '/manga?' + new URLSearchParams({ author: hit.fields.title });
  return isSeriesHit(hit) ? `/series/${hit.id.replace('s_', '')}` : `/reader/${hit.id.replace('b_', '')}`;
}

type Query = {
  open: boolean; immediate: boolean; query: string; target: string;
  restore?: { batches: number; hit?: string };
};

export function useSearchBatches(session: Query) {
  type Response = { owner: typeof session; scope: object; batches: number; hits: SearchHit[]; status: SearchStatus; appendStatus: AppendStatus; hasMore: boolean; cursor: string };
  const [response, setResponse] = useState<Response>();
  const [selectedIndex, setSelectedIndex] = useState(0);

  const scope = useSessionQueryScope();
  const request = useLatestRequest();

  const continuation = useRef<{ owner: typeof session; scope: object; load: () => void } | undefined>(undefined);
  // Ownership is checked during render too: debounce must never leave old hits selectable.
  const owned = response?.owner === session && response.scope === scope;
  const searchStatus: SearchStatus = !session.open || !session.query.trim() ? 'idle'
    : owned ? response.status : 'debouncing';
  const searchResults = searchStatus === 'success' && owned ? response.hits : [];
  const appendStatus = owned ? response.appendStatus : 'idle';
  const hasMore = owned && response.hasMore;

  useEffect(() => {
    const query = session.query.trim();
    if (!session.open || !query) return;
    let disposed = false;
    let pending = false;
    let state: Response = { owner: session, scope, batches: 0, hits: [], status: 'loading', appendStatus: 'idle', hasMore: false, cursor: '' };
    const publish = () => setResponse({ ...state });
    const load = (append: boolean) => {
      if (pending) return;
      pending = true; // synchronous guard also covers multiple clicks before React renders
      if (append) state.appendStatus = 'loading';
      publish();
      const params = { q: query, target: session.target, cursor: append ? state.cursor : undefined };
      // New input, close, reset and session change abandon the request silently; only a timeout reaches onError.
      void request.run((signal) => sendJSON<SearchResult>('GET', '/api/search', { query: params, signal }), {
        onSuccess: (data) => {
          const hits = append ? [...state.hits] : [];
          const seen = new Set(hits.map(hit => hit.id));
          for (const hit of data.hits) {
            if (!seen.has(hit.id)) { seen.add(hit.id); hits.push(hit); }
          }
          state = { ...state, batches: state.batches + 1, hits, status: 'success', appendStatus: 'idle', hasMore: data.has_more, cursor: data.next_cursor };
          publish();
          if (session.restore && state.batches <= session.restore.batches) {
            setSelectedIndex(Math.max(0, hits.findIndex(hit => hit.id === session.restore?.hit)));
          } else if (!append) setSelectedIndex(0);
        },
        onError: (error) => {
          if (append) state.appendStatus = errorCode(error) === 'invalid_search_cursor' ? 'invalid' : 'error';
          else state.status = 'error';
          publish(); // append failures retain the accepted hits and unconsumed cursor
        },
      }).then(outcome => {
        pending = false;
        if (!disposed && outcome.status === 'landed' && outcome.own && state.hasMore && state.cursor
          && state.batches < (session.restore?.batches ?? 0)) load(true);
      });
    };
    continuation.current = { owner: session, scope, load: () => {
      if (state.status === 'success' && state.hasMore && state.cursor && state.appendStatus !== 'invalid') load(true);
    } };
    const timer = session.immediate ? undefined : setTimeout(() => load(false), 300);
    if (session.immediate) load(false);
    return () => { disposed = true; continuation.current = undefined; request.invalidate(); clearTimeout(timer); };
  }, [session, scope, request]);

  const loadMore = () => {
    const next = continuation.current;
    if (session.open && next?.owner === session && next.scope === scope) next.load();
  };
  return { searchStatus, searchResults, appendStatus, hasMore, loadMore, selectedIndex, setSelectedIndex,
    batches: owned ? response.batches : 0, clear: () => setResponse(undefined) };
}

function startSearch(entry: ReturnType<typeof useBrowseEntry>) {
  const restore = entry?.quickSearch;
  return {
    entry, restore, query: restore?.query ?? '', target: restore?.target ?? 'all',
    open: !!restore, immediate: !!restore,
  };
}

/** GlobalSearchSession 是一次全局搜索会话：Layout 只用它开关弹窗，SearchModal 拿整个对象渲染与交互。 */
export type GlobalSearchSession = ReturnType<typeof useGlobalSearch>;

/**
 * useGlobalSearch 持有全局搜索会话：输入、范围、请求与迟到隔离、追加分页、键盘选择，以及选中后的导航。
 * 须挂在 Router 之内。
 */
export function useGlobalSearch() {
  const entry = useBrowseEntry();
  const [session, setSession] = useState(() => startSearch(entry));
  if (session.entry !== entry) setSession(startSearch(entry));
  const resultsPane = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { searchStatus, searchResults, appendStatus, hasMore, loadMore, selectedIndex, setSelectedIndex, batches, clear } = useSearchBatches(session);
  const restored = session.restore && searchStatus === 'success'
    && (!hasMore || batches >= session.restore.batches) ? session.restore : undefined;
  useLayoutEffect(() => {
    const pane = resultsPane.current;
    if (!pane || !restored) return;
    pane.scrollTop = restored.scroll;
    if (restored.hit) pane.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, [restored]);

  const setSearchQuery = (query: string) => { setSession(value => ({ ...value, restore: undefined, query, immediate: false })); setSelectedIndex(0); };
  const setSearchTarget = (target: string) => { setSession(value => ({ ...value, restore: undefined, target, immediate: false })); setSelectedIndex(0); };
  const setIsSearchModalOpen = (open: boolean) => {
    if (!open && entry) delete entry.quickSearch;
    setSession(value => value.open === open ? value : { ...value, open, restore: undefined, immediate: false });
  };
  useLayoutEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 和其它全局快捷键一样，有弹窗打开时让位，不再叠一个搜索弹窗。
      if (e.defaultPrevented || isImeComposing(e) || isAnyModalOpen() || e.altKey || e.repeat) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSession(value => value.open ? value : { ...value, open: true, immediate: false });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const resetSearch = () => { setSession(value => ({ ...value, restore: undefined, query: '' })); setSelectedIndex(0); };
  const retrySearch = () => {
    if (searchStatus === 'error' || appendStatus === 'invalid') {
      setSession(value => ({ ...value, immediate: true }));
      setSelectedIndex(0);
    }
  };
  // 只有当前成功结果里的命中可以打开；选中即关闭并清空会话，再进入目的地。
  const selectResult = (hit: SearchHit) => {
    if (!searchResults.includes(hit)) return;
    leaveSearch(hit.id, hitDestination(hit));
  };
  const openResults = () => {
    const q = session.query.trim();
    if (q) leaveSearch(undefined, '/search?' + new URLSearchParams({ q, target: session.target }));
  };
  const leaveSearch = (hit: string | undefined, destination: string) => {
    if (entry) entry.quickSearch = { query: session.query, target: session.target, batches, hit, scroll: resultsPane.current?.scrollTop ?? 0 };
    setSession({ ...session, open: false, query: '', target: 'all', restore: undefined });
    clear();
    setSelectedIndex(0);
    navigate(destination);
  };
  const handleSearchKeyDown = (e: KeyboardEvent | ReactKeyboardEvent) => {
    if (isImeComposing(e)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = selectedIndex + (e.key === 'ArrowDown' ? 1 : -1);
      if (searchResults[next]) {
        setSelectedIndex(next);
        resultsPane.current?.querySelectorAll('[role=option]')[next]?.scrollIntoView?.({ block: 'nearest' });
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = searchResults[selectedIndex];
      if (hit) selectResult(hit);
    } else if (e.key === 'Escape') {
      // 原生按键冒泡到页面前 React 可能已经卸载弹窗，标记 Esc 已消费。
      e.preventDefault();
      setIsSearchModalOpen(false);
    }
  };
  return {
    resultsPane, searchStatus, retrySearch, hasMore, appendStatus, loadMore,
    searchQuery: session.query, setSearchQuery, searchResults,
    isSearchModalOpen: session.open, setIsSearchModalOpen,
    selectedIndex, setSelectedIndex, searchTarget: session.target, setSearchTarget, resetSearch,
    openResults, selectResult, handleSearchKeyDown,
  };
}
