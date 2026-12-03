import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorCode, localeHeaders, query as searchQuery, throwIfNotOk } from '../../api/http';
import type { SearchResult } from '../../api/generated';
import { useLatestRequest } from '../../hooks/useLatestRequest';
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

function hitDestination(hit: SearchHit): string {
  return isSeriesHit(hit) ? `/series/${hit.id.replace('s_', '')}` : `/reader/${hit.id.replace('b_', '')}`;
}

/** GlobalSearchSession 是一次全局搜索会话：Layout 只用它开关弹窗，SearchModal 拿整个对象渲染与交互。 */
export type GlobalSearchSession = ReturnType<typeof useGlobalSearch>;

/**
 * useGlobalSearch 持有全局搜索会话：输入、范围、请求与迟到隔离、追加分页、键盘选择，以及选中后的导航。
 * 须挂在 Router 之内。
 */
export function useGlobalSearch() {
  const [session, setSession] = useState({ query: '', target: 'all', open: false, immediate: false });
  type Response = { owner: typeof session; scope: object; hits: SearchHit[]; status: SearchStatus; appendStatus: AppendStatus; hasMore: boolean; cursor: string };
  const [response, setResponse] = useState<Response>();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const scope = useSessionQueryScope();
  const request = useLatestRequest();
  const navigate = useNavigate();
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
    let pending = false;
    let state: Response = { owner: session, scope, hits: [], status: 'loading', appendStatus: 'idle', hasMore: false, cursor: '' };
    const publish = () => setResponse({ ...state });
    const load = (append: boolean) => {
      if (pending) return;
      pending = true; // synchronous guard also covers multiple clicks before React renders
      if (append) state.appendStatus = 'loading';
      publish();
      const url = `/api/search${searchQuery({ q: query, target: session.target, cursor: append ? state.cursor : undefined })}`;
      // New input, close, reset and session change abandon the request silently; only a timeout reaches onError.
      void request.run(async (signal) => {
        const res = await fetch(url, { headers: localeHeaders(), signal });
        await throwIfNotOk(res);
        return (await res.json()) as SearchResult;
      }, {
        onSuccess: (data) => {
          const hits = append ? [...state.hits] : [];
          const seen = new Set(hits.map(hit => hit.id));
          for (const hit of data.hits) {
            if (!seen.has(hit.id)) { seen.add(hit.id); hits.push(hit); }
          }
          state = { ...state, hits, status: 'success', appendStatus: 'idle', hasMore: data.has_more, cursor: data.next_cursor };
          publish();
          if (!append) setSelectedIndex(0);
        },
        onError: (error) => {
          if (append) state.appendStatus = errorCode(error) === 'invalid_search_cursor' ? 'invalid' : 'error';
          else state.status = 'error';
          publish(); // append failures retain the accepted hits and unconsumed cursor
        },
      }).finally(() => { pending = false; });
    };
    continuation.current = { owner: session, scope, load: () => {
      if (state.status === 'success' && state.hasMore && state.cursor && state.appendStatus !== 'invalid') load(true);
    } };
    const timer = session.immediate ? undefined : setTimeout(() => load(false), 300);
    if (session.immediate) load(false);
    return () => { request.invalidate(); clearTimeout(timer); };
  }, [session, scope, request]);

  const loadMore = () => {
    const next = continuation.current;
    if (session.open && next?.owner === session && next.scope === scope) next.load();
  };
  const setSearchQuery = (query: string) => { setSession(value => ({ ...value, query, immediate: false })); setSelectedIndex(0); };
  const setSearchTarget = (target: string) => { setSession(value => ({ ...value, target, immediate: false })); setSelectedIndex(0); };
  const setIsSearchModalOpen = (open: boolean) => setSession(value => value.open === open ? value : { ...value, open, immediate: false });
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 和其它全局快捷键一样，有弹窗打开时让位，不再叠一个搜索弹窗。
      if (isAnyModalOpen()) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSession(value => value.open ? value : { ...value, open: true, immediate: false });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const resetSearch = () => { setSession(value => ({ ...value, query: '' })); setSelectedIndex(0); };
  const retrySearch = () => {
    if (searchStatus === 'error' || appendStatus === 'invalid') {
      setSession(value => ({ ...value, immediate: true }));
      setSelectedIndex(0);
    }
  };
  // 只有当前成功结果里的命中可以打开；选中即关闭并清空会话，再进入目的地。
  const selectResult = (hit: SearchHit) => {
    if (!searchResults.includes(hit)) return;
    setIsSearchModalOpen(false);
    resetSearch();
    navigate(hitDestination(hit));
  };
  const handleSearchKeyDown = (e: KeyboardEvent | ReactKeyboardEvent) => {
    if (isImeComposing(e)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(prev + 1, Math.max(0, searchResults.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = searchResults[selectedIndex];
      if (hit) selectResult(hit);
    } else if (e.key === 'Escape') {
      setIsSearchModalOpen(false);
    }
  };
  return {
    searchStatus, retrySearch, hasMore, appendStatus, loadMore,
    searchQuery: session.query, setSearchQuery, searchResults,
    isSearchModalOpen: session.open, setIsSearchModalOpen,
    selectedIndex, setSelectedIndex, searchTarget: session.target, setSearchTarget, resetSearch,
    selectResult, handleSearchKeyDown,
  };
}
