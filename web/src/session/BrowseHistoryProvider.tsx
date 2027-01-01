import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

interface Entry {
  scroll: number;
  libraryDirectory?: { query: string; expanded: boolean };
  folderMode?: boolean;
  quickSearch?: { query: string; target: string; batches: number; hit?: string; scroll: number };
  searchBatches?: number;
  storageOpen?: boolean;
  readingHistory?: { q: string; status: string; page: number; limit: number; expanded?: number };
  review?: { year: number; month: number };
  favoritesPage?: number;
  staffPicksPage?: number;
  collection?: { id: string; tab: 'all' | 'smart' | 'manual'; count: number };
  readingList?: number;
  directory?: { query: string; segment: number };
  key: string;
  pathname: string;
  hasSource: boolean;
}

const BrowseContext = createContext<Entry | null>(null);

// 仅认当前登录会话里亲历的跳转。替换地址沿用来源，前进后退按历史键找到原条目。
export function BrowseHistory({ children }: { children: ReactNode }) {
  const { key, pathname } = useLocation();
  const action = useNavigationType();
  const [history] = useState(() => ({ entries: new Map<string, Entry>(), current: null as Entry | null }));
  const entry = useMemo(() => {
    const previous = history.current;
    if (action === 'REPLACE' && previous?.pathname === pathname) return previous;
    return history.entries.get(key) ?? {
      key, pathname, scroll: 0,
      hasSource: action === 'PUSH' ? !!previous : action === 'REPLACE' && !!previous?.hasSource,
    };
  }, [history, key, pathname, action]);

  useLayoutEffect(() => {
    history.entries.set(key, entry);
    history.current = entry;
  }, [history, key, entry]);

  return <BrowseContext.Provider value={entry}>{children}</BrowseContext.Provider>;
}

export function useBrowseEntry() {
  return useContext(BrowseContext);
}

export function useBrowseBack(fallback: string) {
  const navigate = useNavigate();
  const entry = useBrowseEntry();
  return () => {
    if (entry?.hasSource) navigate(-1);
    else navigate(fallback, { replace: true });
  };
}

// 内容由异步请求填充，滚动容器本身高度不变。等到内容足够高再定位，用户先操作就让出控制。
export function useBrowseScroll() {
  const entry = useBrowseEntry();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !entry) return;
    const top = entry.scroll;
    // 浏览器可能对刚填充的列表再次做滚动锚定。定位期间只让历史记录控制位置。
    const anchor = node.style.overflowAnchor;
    if (top) node.style.overflowAnchor = 'none';
    let frame = 0;
    node.scrollTop = 0;
    const record = () => { entry.scroll = node.scrollTop; };
    const observe = new MutationObserver(restore);
    function finish() {
      observe.disconnect();
      if (frame) cancelAnimationFrame(frame);
      if (node) {
        node.style.overflowAnchor = anchor;
        node.addEventListener('scroll', record);
      }
    }
    function restore() {
      if (node && node.scrollHeight - node.clientHeight >= top) {
        if (!top) return finish();
        observe.disconnect();
        node.scrollTop = top;
        frame = requestAnimationFrame(() => {
          node.scrollTop = top;
          finish();
        });
      }
    }
    observe.observe(node, { childList: true, subtree: true });
    restore();
    node.addEventListener('wheel', finish);
    node.addEventListener('touchstart', finish);
    return () => {
      observe.disconnect();
      if (frame) cancelAnimationFrame(frame);
      node.style.overflowAnchor = anchor;
      node.removeEventListener('scroll', record);
      node.removeEventListener('wheel', finish);
      node.removeEventListener('touchstart', finish);
    };
  }, [entry]);
  return ref;
}
