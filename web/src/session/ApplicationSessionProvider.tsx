import { useCallback, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RefreshArea, RunPush } from '../api/generated';
import { parseRunPush, trackRunPush } from '../utils/runPush';
import { parseRefresh } from './refreshFrame';
import { useEventStream } from './useEventStream';
import { useAuth } from '../auth/AuthProvider';

export interface LibraryChange {
  libraryId?: string;
  seriesId?: string;
  areas?: readonly RefreshArea[];
}
interface Session {
  queryScope: object;
  isActive: () => boolean;
  refresh: Record<string, number>;
  invalidateLibrary: (change?: LibraryChange) => void;
  runs: Set<(frame: RunPush) => void>;
  recoveries: Set<() => void>;
}
const SessionContext = createContext<Session | null>(null);

/** 身份/角色边界同时释放旧连接、订阅和功能投影；不触碰离线归属与设备偏好。 */
export function ApplicationSessionScope({ children }: { children: ReactNode }) {
  const { user, isAdmin } = useAuth();
  return <ApplicationSessionProvider identity={`${user?.id ?? 'anonymous'}:${user?.role ?? ''}`} isAdmin={isAdmin}>{children}</ApplicationSessionProvider>;
}

export function ApplicationSessionProvider({ identity, isAdmin, children }: { identity: string; isAdmin: boolean; children: ReactNode }) {
  return <SessionInstance key={identity} isAdmin={isAdmin}>{children}</SessionInstance>;
}

function SessionInstance({ isAdmin, children }: { isAdmin: boolean; children: ReactNode }) {
  const active = useRef(true);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const isActive = useCallback(() => active.current, []);
  const [queryScope] = useState(() => ({}));
  const [refresh, setRefresh] = useState<Record<string, number>>({});
  const [runs] = useState(() => new Set<(frame: RunPush) => void>());
  const [recoveries] = useState(() => new Set<() => void>());
  const lastSequence = useRef<number | null>(null);
  const invalidateLibrary = useCallback((change?: LibraryChange) => setRefresh(value => {
    const next = { ...value };
    const keys = new Set<string>();
    if (!change) keys.add('*');
    else {
      for (const area of change.areas ?? ['catalog']) {
        if (area === 'catalog') {
          keys.add('catalog-any');
          if (change.libraryId) keys.add(`library:${change.libraryId}`);
          if (change.seriesId) keys.add(`series:${change.seriesId}`);
          if (!change.libraryId && !change.seriesId) keys.add('catalog');
        } else keys.add(area);
      }
    }
    keys.forEach(key => { next[key] = (next[key] ?? 0) + 1; });
    return next;
  }), []);
  const session = useMemo(() => ({ queryScope, isActive, refresh, runs, recoveries, invalidateLibrary }), [queryScope, isActive, refresh, runs, recoveries, invalidateLibrary]);
  useEventStream('/api/events', {
    onReconnect() {
      lastSequence.current = null;
      // 断线期间漏掉的刷新补不回来，只能全量失效。
      invalidateLibrary();
      if (isAdmin) recoveries.forEach(listener => listener());
    },
    onMessage(data) {
      const change = parseRefresh(data);
      if (change !== null) {
        invalidateLibrary(change);
        return;
      }
      if (!isAdmin) return;
      const frame = parseRunPush(data);
      if (!frame) return;
      const tracked = trackRunPush(lastSequence.current, frame);
      lastSequence.current = tracked.sequence;
      runs.forEach(listener => listener(frame));
      if (tracked.gap) recoveries.forEach(listener => listener());
    },
  });
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Application session scope is required');
  return session;
}

const anonymousQueryScope = {};

/** 同一应用会话内共享查询去重，身份或角色切换后使用独立作用域。 */
export function useSessionQueryScope() { return useContext(SessionContext)?.queryScope ?? anonymousQueryScope; }

const ignoreInvalidation = () => {};
export function useLibraryInvalidation() { return useContext(SessionContext)?.invalidateLibrary ?? ignoreInvalidation; }

/** LibraryRefreshScope 是一个消费者关心的刷新作用域：区域（缺省 catalog）、资料库或系列。 */
export interface LibraryRefreshScope {
  libraryId?: string;
  seriesId?: string;
  area?: RefreshArea;
}

/** LibraryRefreshScopes 是一个或几个作用域；声明几个时，任一个命中就算命中。 */
export type LibraryRefreshScopes = LibraryRefreshScope | readonly LibraryRefreshScope[];

/** refreshScopeList 把一个或几个作用域统一成列表。 */
function refreshScopeList(scopes: LibraryRefreshScopes): readonly LibraryRefreshScope[] {
  return Array.isArray(scopes) ? scopes : [scopes as LibraryRefreshScope];
}

function addWatermarkKeys(scope: LibraryRefreshScope, keys: Set<string>) {
  const area = scope.area ?? 'catalog';
  if (area !== 'catalog') {
    keys.add(area);
    if (area !== 'reviews') keys.add('catalog-any');
  } else {
    keys.add('catalog');
    if (scope.libraryId) keys.add(`library:${scope.libraryId}`);
    if (scope.seriesId) keys.add(`series:${scope.seriesId}`);
    if (!scope.libraryId && !scope.seriesId) keys.add('catalog-any');
  }
}

function watermarkKeys(scopes: LibraryRefreshScopes): Set<string> {
  const keys = new Set(['*']);
  for (const scope of refreshScopeList(scopes)) addWatermarkKeys(scope, keys);
  return keys;
}

/**
 * refreshScopeKey 是这些作用域读的那组水位键。键相同的两次声明读的是同一个水位，前后两个值可以比较；
 * 键不同时水位换成了另一组键的和，数字变了也不是刷新。
 */
export function refreshScopeKey(scopes: LibraryRefreshScopes): string {
  return [...watermarkKeys(scopes)].sort().join('\n');
}

/**
 * 只发布失效水位，查询结果和视图草稿始终由功能消费者持有。几个作用域合成一个水位：它们命中的键取并集，
 * 所以一次失效无论命中其中几个，水位都只变一次。
 */
export function useLibraryRefresh(scopes: LibraryRefreshScopes = {}) {
  const versions = useContext(SessionContext)?.refresh ?? {};
  return [...watermarkKeys(scopes)].reduce((total, key) => total + (versions[key] ?? 0), 0);
}

export function useSessionRunPush(onPush: (frame: RunPush) => void) {
  const { runs } = useSession();
  const callback = useRef(onPush);
  callback.current = onPush;
  useEffect(() => {
    const listener = (frame: RunPush) => callback.current(frame);
    runs.add(listener);
    return () => { runs.delete(listener); };
  }, [runs]);
}

/** 通道恢复或投递链缺口要求功能消费者补拉；消费者无需理解序号。 */
export function useSessionRecovery(onRecovery: () => void) {
  const { recoveries } = useSession();
  const callback = useRef(onRecovery);
  callback.current = onRecovery;
  useEffect(() => {
    const listener = () => callback.current();
    recoveries.add(listener);
    return () => { recoveries.delete(listener); };
  }, [recoveries]);
}

const alwaysActive = () => true;

/** Checks whether callbacks still belong to a mounted application identity. */
export function useSessionActive() { return useContext(SessionContext)?.isActive ?? alwaysActive; }
