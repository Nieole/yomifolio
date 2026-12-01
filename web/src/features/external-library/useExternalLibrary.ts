import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { csrfHeaders, errorCode, localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { listDirectory } from '../libraries/useDirectoryBrowser';
import type { BrowseDirEntry, BrowseDrive } from '../../components/layout/types';
import {
  type ExternalSession,
  type ExternalSessionCreateResponse,
  type ExternalSeriesStatus,
  type ExternalTransferResponse,
} from './types';

import { useLibraryInvalidation, useSessionRecovery, useSessionRunPush } from '../../session/ApplicationSessionProvider';
import { isTerminalRunStatus } from '../../utils/runStatus';
import type { RunSnapshot } from '../../api/generated';

import { PREFERENCE_KEYS, readPreference, writePreference } from '../../utils/browserPreferences';
import { SERIES_LISTING_AREAS } from '../../session/refreshScopes';

const RECENT_PATHS_KEY = PREFERENCE_KEYS.recentExternalPaths;
const IGNORE_EXT_KEY = PREFERENCE_KEYS.externalIgnoreExtension;

function sessionPath(libId: string, sessionId: string) {
  return `/api/libraries/${libId}/external-libraries/session/${sessionId}`;
}

// 读会话与覆盖都带 _ts：轮询期间同一地址反复请求，不能让中间缓存回旧结果。
async function fetchSession(libId: string, sessionId: string, signal: AbortSignal): Promise<ExternalSession> {
  const res = await fetch(`${sessionPath(libId, sessionId)}${query({ _ts: Date.now() })}`, {
    headers: localeHeaders(),
    signal,
  });
  await throwIfNotOk(res);
  return (await res.json()) as ExternalSession;
}

async function fetchSeriesStatus(libId: string, sessionId: string, ids: number[], signal: AbortSignal): Promise<ExternalSeriesStatus[] | null> {
  const res = await fetch(`${sessionPath(libId, sessionId)}/series${query({ ids: ids.join(','), _ts: Date.now() })}`, {
    headers: localeHeaders(),
    signal,
  });
  await throwIfNotOk(res);
  return (await res.json()) as ExternalSeriesStatus[] | null;
}

async function createSession(libId: string, externalPath: string, ignoreExtension: boolean): Promise<ExternalSessionCreateResponse> {
  const res = await fetch(`/api/libraries/${libId}/external-libraries/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
    body: JSON.stringify({ external_path: externalPath, ignore_extension: ignoreExtension }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  return (await res.json()) as ExternalSessionCreateResponse;
}

async function deleteSession(libId: string, sessionId: string): Promise<void> {
  const res = await fetch(sessionPath(libId, sessionId), {
    method: 'DELETE',
    headers: { ...localeHeaders(), ...csrfHeaders() },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
}

async function startTransfer(libId: string, sessionId: string, seriesIds: number[]): Promise<ExternalTransferResponse> {
  const res = await fetch(`${sessionPath(libId, sessionId)}/transfer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
    body: JSON.stringify({ series_ids: seriesIds }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  return (await res.json()) as ExternalTransferResponse;
}

async function fetchTransferRuns(libId: string, signal: AbortSignal): Promise<RunSnapshot[] | null> {
  const res = await fetch(`/api/system/tasks${query({ type: 'transfer_external_library', scope: 'library', scope_id: libId, limit: 20 })}`, {
    headers: localeHeaders(),
    signal,
  });
  await throwIfNotOk(res);
  return (await res.json()) as RunSnapshot[] | null;
}

interface UseExternalLibraryParams {
  libId: string | undefined;
  allSeriesIds: number[];
  onError: (msg: string) => void;
}

interface UseExternalLibraryResult {
  externalSession: ExternalSession | null;
  externalSeriesMap: Record<number, ExternalSeriesStatus>;
  externalPath: string;
  externalIgnoreExtension: boolean;
  recentExternalPaths: string[];
  externalScanTaskKey: string | null;
  externalTransferTaskKey: string | null;
  startingExternalScan: boolean;
  startingTransfer: boolean;
  externalBrowsing: boolean;
  externalBrowseCurrent: string;
  externalBrowseParent: string;
  externalBrowseDirs: BrowseDirEntry[];
  externalBrowseDrives: BrowseDrive[];
  setExternalPath: (value: string) => void;
  setExternalIgnoreExtension: (value: boolean) => void;
  startExternalLibraryScan: () => Promise<void>;
  clearExternalSession: () => Promise<void>;
  openExternalDirectoryBrowser: () => void;
  navigateExternalDirectoryBrowser: (path: string) => void;
  closeExternalDirectoryBrowser: () => void;
  chooseCurrentExternalDirectory: () => void;
  fetchExternalSeriesStatus: (sessionId?: string, ids?: number[]) => Promise<void>;
  queryExternalSeriesStatus: (ids: number[]) => Promise<ExternalSeriesStatus[]>;
  startExternalTransfer: (
    seriesIds: number[],
    onSuccess: () => void,
  ) => Promise<void>;
}

export function useExternalLibrary({
  libId,
  allSeriesIds,
  onError,
}: UseExternalLibraryParams): UseExternalLibraryResult {
  const invalidateLibrary = useLibraryInvalidation();
  const currentScope = useRef({ libId });
  if (currentScope.current.libId !== libId) currentScope.current = { libId };
  const scope = currentScope.current;
  const isCurrent = useCallback(() => currentScope.current === scope, [scope]);
  const [coverageRevision, setCoverageRevision] = useState(0);
  const [externalSession, setExternalSession] = useState<ExternalSession | null>(null);
  const activeSessionId = useRef(externalSession?.session_id);
  activeSessionId.current = externalSession?.session_id;
  const [externalSeriesMap, setExternalSeriesMap] = useState<Record<number, ExternalSeriesStatus>>({});
  const [externalPath, setExternalPath] = useState('');
  const [externalIgnoreExtension, setExternalIgnoreExtensionState] = useState(false);
  const [recentExternalPaths, setRecentExternalPaths] = useState<string[]>([]);
  const [startingExternalScan, setStartingExternalScan] = useState(false);
  const [startingTransfer, setStartingTransfer] = useState(false);
  const [externalScanTaskKey, setExternalScanTaskKey] = useState<string | null>(null);
  const [externalTransferTaskKey, setExternalTransferTaskKey] = useState<string | null>(null);

  const [externalBrowsing, setExternalBrowsing] = useState(false);
  const [externalBrowseDirs, setExternalBrowseDirs] = useState<BrowseDirEntry[]>([]);
  const [externalBrowseCurrent, setExternalBrowseCurrent] = useState('');
  const [externalBrowseParent, setExternalBrowseParent] = useState('');
  const [externalBrowseDrives, setExternalBrowseDrives] = useState<BrowseDrive[]>([]);
  const sessionRequest = useLatestRequest();
  // 本库的目录刷新时，会话就绪就重拉当前页的系列覆盖。
  const coverageRequest = useLatestRequest({
    refresh: { libraryId: libId },
    onRefresh: () => {
      if (externalSession?.session_id && externalSession.status === 'ready') void fetchExternalSeriesStatus(externalSession.session_id);
    },
  });
  const browserRequest = useLatestRequest();
  // 补拉传输终态：轮询与重连都会发起，只认最新一次。
  const transferRequest = useLatestRequest();
  // 当前页的系列只按内容认：列表换了对象而 id 没变（比如收藏了一本）不重拉覆盖。
  const seriesKey = allSeriesIds.join(',');
  const seriesIds = useMemo(() => (seriesKey ? seriesKey.split(',').map(Number) : []), [seriesKey]);
  useEffect(() => {
    currentScope.current = scope;
    return () => {
      if (currentScope.current === scope) currentScope.current = { libId: undefined };
      sessionRequest.invalidate();
      coverageRequest.invalidate();
      browserRequest.invalidate();
      transferRequest.invalidate();
    };
  }, [scope, sessionRequest, coverageRequest, browserRequest, transferRequest]);

  // 1. 初始化：localStorage 读取
  useEffect(() => {
    try {
      const stored = readPreference(RECENT_PATHS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as unknown;
        if (Array.isArray(parsed)) {
          setRecentExternalPaths(parsed.filter((item) => typeof item === 'string'));
        }
      }
      if (readPreference(IGNORE_EXT_KEY) === 'true') {
        setExternalIgnoreExtensionState(true);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    writePreference(IGNORE_EXT_KEY, externalIgnoreExtension ? 'true' : 'false');
  }, [externalIgnoreExtension]);

  // 2. 切库时清掉外部会话，并作废在飞的会话请求——1.5 秒一次的轮询响应回来时库可能已经换了，
  // 落回去就是把上一个库的外部会话装进新库的抽屉。
  useEffect(() => {
    sessionRequest.invalidate();
    setExternalSession(null);
    setExternalSeriesMap({});
    setExternalScanTaskKey(null);
    setExternalTransferTaskKey(null);
    setStartingExternalScan(false);
    setStartingTransfer(false);
  }, [libId, sessionRequest]);

  const setExternalIgnoreExtension = useCallback((value: boolean) => {
    setExternalIgnoreExtensionState(value);
  }, []);

  const saveRecentExternalPath = useCallback((path: string) => {
    const normalized = path.trim();
    if (!normalized) return;
    setRecentExternalPaths((prev) => {
      const next = [normalized, ...prev.filter((item) => item !== normalized)].slice(0, 5);
      writePreference(RECENT_PATHS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const fetchExternalSession = useCallback(
    async (sessionId: string | undefined): Promise<ExternalSession | null> => {
      if (!libId || !sessionId) return null;
      const session = await sessionRequest.run(
        (signal) => fetchSession(libId, sessionId, signal),
        {
          onSuccess: (data) => { if (isCurrent()) setExternalSession(data); },
          onError: (err) => {
            if (!isCurrent()) return;
            console.error('Failed to fetch external session', err);
            setExternalSession(null);
            setExternalSeriesMap({});
          },
        },
      );
      return session ?? null;
    },
    [libId, sessionRequest, isCurrent],
  );

  const requestSeriesStatus = useCallback(
    async (sessionId: string, ids: number[], signal: AbortSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)): Promise<ExternalSeriesStatus[]> =>
      (await fetchSeriesStatus(libId ?? '', sessionId, ids, signal)) || [],
    [libId],
  );

  const fetchExternalSeriesStatus = useCallback(
    async (sessionId?: string, ids: number[] = seriesIds) => {
      const sid = sessionId ?? externalSession?.session_id;
      if (!libId || !sid || ids.length === 0) {
        setExternalSeriesMap({});
        return;
      }
      await coverageRequest.run((signal) => requestSeriesStatus(sid, ids, signal), {
        onSuccess: (items) => {
          if (!isCurrent()) return;
          const next: Record<number, ExternalSeriesStatus> = {};
          items.forEach((item) => {
            next[item.series_id] = item;
          });
          setExternalSeriesMap(next);
        },
        onError: (err) => {
          if (!isCurrent()) return;
          console.error('Failed to fetch external series coverage', err);
          setExternalSeriesMap({});
        },
      });
    },
    [libId, externalSession?.session_id, seriesIds, requestSeriesStatus, coverageRequest, isCurrent],
  );

  // 把覆盖结果交回调用方而不写进 externalSeriesMap：那张表是当前页卡片的数据源，
  // 掺进别的页的系列会让「当前页外部命中情况」这条汇总算错。会话不可用时抛错，
  // 调用方必须区分「问不到」与「问到了、结果是没有」。
  const queryExternalSeriesStatus = useCallback(
    async (ids: number[]): Promise<ExternalSeriesStatus[]> => {
      const sid = externalSession?.session_id;
      if (!libId || !sid) throw new Error('external library session unavailable');
      if (ids.length === 0) return [];
      const items = await requestSeriesStatus(sid, ids);
      if (!isCurrent() || activeSessionId.current !== sid) throw new Error('External library scope changed');
      return items;
    },
    [libId, externalSession?.session_id, requestSeriesStatus, isCurrent],
  );

  const startExternalLibraryScan = useCallback(async () => {
    if (!libId || !externalPath.trim()) {
      onError('home.external.pickPathFirst');
      return;
    }
    setStartingExternalScan(true);
    try {
      const created = await createSession(libId, externalPath.trim(), externalIgnoreExtension);
      if (!isCurrent()) return;
      sessionRequest.invalidate();
      coverageRequest.invalidate();
      setExternalSession(created.session);
      setExternalScanTaskKey(created.task_key);
      saveRecentExternalPath(externalPath.trim());
    } catch (err) {
      if (!isCurrent()) return;
      console.error('Failed to start external scan', err);
      const code = errorCode(err);
      onError(code === 'external_root_overlap' ? 'home.external.rootOverlap' : code === 'external_root_unresolvable' ? 'home.external.rootUnresolvable' : 'home.external.scanStartFailed');
    } finally {
      if (isCurrent()) setStartingExternalScan(false);
    }
  }, [libId, externalPath, externalIgnoreExtension, saveRecentExternalPath, onError, isCurrent, coverageRequest, sessionRequest]);

  const clearExternalSession = useCallback(async () => {
    const sessionId = externalSession?.session_id;
    currentScope.current = { libId };
    sessionRequest.invalidate();
    coverageRequest.invalidate();
    setExternalSession(null);
    setExternalSeriesMap({});
    setExternalScanTaskKey(null);
    setExternalTransferTaskKey(null);
    setStartingExternalScan(false);
    setStartingTransfer(false);
    if (!libId || !sessionId) return;
    try {
      await deleteSession(libId, sessionId);
    } catch (err) {
      console.warn('Failed to delete external session', err);
    }
  }, [libId, externalSession?.session_id, sessionRequest, coverageRequest]);

  const browse = useCallback((path?: string) => {
    // 空路径与不给路径一样，从服务端的默认位置列起。
    void browserRequest.run((signal) => listDirectory(path || undefined, signal), {
      onSuccess: data => {
        if (!isCurrent()) return;
        setExternalBrowseDirs(data.dirs || []);
        setExternalBrowseCurrent(data.current);
        setExternalBrowseParent(data.parent);
        setExternalBrowseDrives(data.drives || []);
      },
      onError: err => { if (isCurrent()) console.error('Failed to browse external directory', err); },
    });
  }, [browserRequest, isCurrent]);
  const openExternalDirectoryBrowser = useCallback(() => { setExternalBrowsing(true); browse(); }, [browse]);
  const navigateExternalDirectoryBrowser = browse;

  const closeExternalDirectoryBrowser = useCallback(() => setExternalBrowsing(false), []);
  const chooseCurrentExternalDirectory = useCallback(() => {
    setExternalPath(externalBrowseCurrent);
    setExternalBrowsing(false);
  }, [externalBrowseCurrent]);

  const startExternalTransfer = useCallback(
    async (seriesIds: number[], onSuccess: () => void) => {
      if (!libId || !externalSession?.session_id) {
        onError('home.external.scanFirst');
        return;
      }
      if (externalSession.status !== 'ready') {
        onError('home.external.stillScanning');
        return;
      }
      setStartingTransfer(true);
      try {
        const started = await startTransfer(libId, externalSession.session_id, seriesIds);
        if (!isCurrent() || activeSessionId.current !== externalSession.session_id) return;
        setExternalTransferTaskKey(started.task_key ?? null);
        onSuccess();
      } catch (err) {
        if (!isCurrent()) return;
        console.error('Failed to start external transfer', err);
        onError('home.external.transferFailed');
      } finally {
        if (isCurrent()) setStartingTransfer(false);
      }
    },
    [libId, externalSession, onError, isCurrent],
  );

  const refreshSession = useCallback(async () => {
    return fetchExternalSession(externalSession?.session_id);
  }, [fetchExternalSession, externalSession?.session_id]);

  const receiveRun = useCallback(async (run: RunSnapshot, alreadyRefreshed = false) => {
    if (run.scope_id != null && String(run.scope_id) !== libId) return;
    if (!externalSession?.session_id || (run.labels?.session_id ?? run.params?.session_id) !== externalSession.session_id || !isTerminalRunStatus(run.status)) return;
    const scan = externalScanTaskKey !== null && run.type === 'scan_external_library';
    const transfer = externalTransferTaskKey !== null && run.type === 'transfer_external_library';
    if (!scan && !transfer) return;
    if (scan) setExternalScanTaskKey(null);
    if (transfer) setExternalTransferTaskKey(null);
    if (!alreadyRefreshed) await refreshSession();
    if (!isCurrent()) return;
    setCoverageRevision(value => value + 1);
    if (transfer) invalidateLibrary({ libraryId: libId, areas: SERIES_LISTING_AREAS });
  }, [externalSession?.session_id, externalScanTaskKey, externalTransferTaskKey, refreshSession, invalidateLibrary, libId, isCurrent]);
  useSessionRunPush(frame => { if (frame.run) void receiveRun(frame.run); });

  const recover = useCallback(async () => {
    if (!externalSession?.session_id) return;
    const session = await refreshSession();
    if (!isCurrent()) return;
    if (!externalTransferTaskKey || !libId) {
      if (session?.status === 'ready') setCoverageRevision(value => value + 1);
      return;
    }
    const sessionId = externalSession.session_id;
    await transferRequest.run((signal) => fetchTransferRuns(libId, signal), {
      onSuccess: (data) => {
        if (!isCurrent()) return;
        const run = Array.isArray(data) ? data.find(item => (item.labels?.session_id ?? item.params?.session_id) === sessionId) : undefined;
        if (run && isTerminalRunStatus(run.status)) void receiveRun(run, true);
        else if (session?.status === 'ready') setCoverageRevision(value => value + 1);
      },
      onError: (err) => { if (isCurrent()) console.warn('Failed to recover external transfer', err); },
    });
  }, [externalSession?.session_id, externalTransferTaskKey, libId, refreshSession, receiveRun, isCurrent, transferRequest]);
  useSessionRecovery(() => { void recover(); });

  useEffect(() => {
    if (!externalSession?.session_id || (externalSession.status !== 'scanning' && !externalTransferTaskKey)) return;
    const timer = window.setInterval(() => { void recover(); }, 1500);
    return () => window.clearInterval(timer);
  }, [externalSession?.session_id, externalSession?.status, externalTransferTaskKey, recover]);

  // 5. 会话就绪、当前页的系列变了或运行结束（coverageRevision）时重拉系列覆盖
  useEffect(() => {
    if (!externalSession?.session_id || externalSession.status !== 'ready') return;
    void fetchExternalSeriesStatus(externalSession.session_id);
  }, [externalSession?.session_id, externalSession?.status, fetchExternalSeriesStatus, coverageRevision]);

  return {
    externalSession,
    externalSeriesMap,
    externalPath,
    externalIgnoreExtension,
    recentExternalPaths,
    externalScanTaskKey,
    externalTransferTaskKey,
    startingExternalScan,
    startingTransfer,
    externalBrowsing,
    externalBrowseCurrent,
    externalBrowseParent,
    externalBrowseDirs,
    externalBrowseDrives,
    setExternalPath,
    setExternalIgnoreExtension,
    startExternalLibraryScan,
    clearExternalSession,
    openExternalDirectoryBrowser,
    navigateExternalDirectoryBrowser,
    closeExternalDirectoryBrowser,
    chooseCurrentExternalDirectory,
    fetchExternalSeriesStatus,
    queryExternalSeriesStatus,
    startExternalTransfer,
  };
}
