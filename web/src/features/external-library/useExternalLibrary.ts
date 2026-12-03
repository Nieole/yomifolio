import { useCallback, useEffect, useMemo, useState } from 'react';
import { getApiErrorMessage, localeHeaders, query, sendJSON, throwIfNotOk } from '../../api/http';
import { useLatestRequest, type FollowOutcome } from '../../hooks/useLatestRequest';
import { listDirectory } from '../libraries/useDirectoryBrowser';
import type { BrowseDirEntry, BrowseDrive } from '../../components/layout/types';

import { useLibraryInvalidation, useSessionRecovery, useSessionRunPush } from '../../session/ApplicationSessionProvider';
import { isTerminalRunStatus } from '../../utils/runStatus';
import type { ExternalSeriesCoverage, ExternalSession, ExternalSessionInput, ExternalSessionStart, ExternalTransferInput, ExternalTransferStart, RunSnapshot } from '../../api/generated';

import { PREFERENCE_KEYS, readPreference, writePreference } from '../../utils/browserPreferences';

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

async function fetchSeriesStatus(libId: string, sessionId: string, ids: number[], signal: AbortSignal): Promise<ExternalSeriesCoverage[]> {
  const res = await fetch(`${sessionPath(libId, sessionId)}/series${query({ ids: ids.join(','), _ts: Date.now() })}`, {
    headers: localeHeaders(),
    signal,
  });
  await throwIfNotOk(res);
  return (await res.json()) as ExternalSeriesCoverage[];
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
  /** onError gets a message key, or a refusal already in the interface language. */
  onError: (msg: string) => void;
}

interface UseExternalLibraryResult {
  externalSession: ExternalSession | null;
  externalSeriesMap: Record<number, ExternalSeriesCoverage>;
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
  clearExternalSession: () => void;
  openExternalDirectoryBrowser: () => void;
  navigateExternalDirectoryBrowser: (path: string) => void;
  closeExternalDirectoryBrowser: () => void;
  chooseCurrentExternalDirectory: () => void;
  fetchExternalSeriesStatus: (sessionId?: string, ids?: number[]) => Promise<void>;
  /**
   * 按 id 补查当前会话的系列覆盖，结果交回调用方而不写进 externalSeriesMap。问不到时结局是失败，
   * 调用方因此分得清「问不到」与「问到了、结果是没有」；问的期间会话被清掉或换掉就作废。
   */
  queryExternalSeriesStatus: (ids: number[]) => Promise<FollowOutcome<ExternalSeriesCoverage[]>>;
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
  const [coverageRevision, setCoverageRevision] = useState(0);
  const [externalSession, setExternalSession] = useState<ExternalSession | null>(null);
  const [externalSeriesMap, setExternalSeriesMap] = useState<Record<number, ExternalSeriesCoverage>>({});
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
  // 外部库会话是页面内的选择：会话一换（清掉或开了新的）纪元加一。这里的实例共用这个作用域，换会话时还在飞的
  // 读、写与补查，结果随旧纪元一律作废，不会落进新会话的抽屉。
  const [epoch, setEpoch] = useState(0);
  // replaceSession 换上一个会话，null 即清掉：开一个新纪元，会话附带的覆盖、任务与进行中的标记一并归零。
  const replaceSession = useCallback((session: ExternalSession | null, scanTaskKey: string | null) => {
    setEpoch((value) => value + 1);
    setExternalSession(session);
    setExternalSeriesMap({});
    setExternalScanTaskKey(scanTaskKey);
    setExternalTransferTaskKey(null);
    setStartingExternalScan(false);
    setStartingTransfer(false);
  }, []);
  const sessionRequest = useLatestRequest({ scope: epoch });
  // 本库的目录刷新时，会话就绪就重拉当前页的系列覆盖。
  const coverageRequest = useLatestRequest({
    scope: epoch,
    refresh: { libraryId: libId },
    onRefresh: () => {
      if (externalSession?.session_id && externalSession.status === 'ready') void fetchExternalSeriesStatus(externalSession.session_id);
    },
  });
  // 补查选中项的覆盖：只 follow，这个实例上没有 run，补查不会被当前页覆盖的重取取代。
  const lookupRequest = useLatestRequest({ scope: epoch });
  const browserRequest = useLatestRequest({ scope: epoch });
  // 补拉传输终态：轮询与重连都会发起，只认最新一次。
  const transferRequest = useLatestRequest({ scope: epoch });
  // 当前页的系列只按内容认：列表换了对象而 id 没变（比如收藏了一本）不重拉覆盖。
  const seriesKey = allSeriesIds.join(',');
  const seriesIds = useMemo(() => (seriesKey ? seriesKey.split(',').map(Number) : []), [seriesKey]);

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
          onSuccess: setExternalSession,
          onError: (err) => {
            console.error('Failed to fetch external session', err);
            setExternalSession(null);
            setExternalSeriesMap({});
          },
        },
      );
      return session.status === 'landed' && session.own ? session.value : null;
    },
    [libId, sessionRequest],
  );

  const fetchExternalSeriesStatus = useCallback(
    async (sessionId?: string, ids: number[] = seriesIds) => {
      const sid = sessionId ?? externalSession?.session_id;
      if (!libId || !sid || ids.length === 0) {
        setExternalSeriesMap({});
        return;
      }
      await coverageRequest.run((signal) => fetchSeriesStatus(libId, sid, ids, signal), {
        onSuccess: (items) => {
          const next: Record<number, ExternalSeriesCoverage> = {};
          items.forEach((item) => {
            next[item.series_id] = item;
          });
          setExternalSeriesMap(next);
        },
        onError: (err) => {
          console.error('Failed to fetch external series coverage', err);
          setExternalSeriesMap({});
        },
      });
    },
    [libId, externalSession?.session_id, seriesIds, coverageRequest],
  );

  // 不写进 externalSeriesMap：那张表是当前页卡片的数据源，掺进别的页的系列会让「当前页外部命中情况」这条汇总算错。
  const queryExternalSeriesStatus = useCallback(
    async (ids: number[]): Promise<FollowOutcome<ExternalSeriesCoverage[]>> => {
      const sid = externalSession?.session_id;
      if (!libId || !sid) return { status: 'failed', error: new Error('external library session unavailable') };
      if (ids.length === 0) return { status: 'landed', own: true, value: [] };
      return lookupRequest.follow((signal) => fetchSeriesStatus(libId, sid, ids, signal));
    },
    [libId, externalSession?.session_id, lookupRequest],
  );

  const startExternalLibraryScan = useCallback(async () => {
    const path = externalPath.trim();
    if (!libId || !path) {
      onError('home.external.pickPathFirst');
      return;
    }
    setStartingExternalScan(true);
    await sessionRequest.write(
      (signal) => sendJSON<ExternalSessionStart>('POST', `/api/libraries/${libId}/external-libraries/session`, {
        body: { external_path: path, ignore_extension: externalIgnoreExtension } satisfies ExternalSessionInput,
        signal,
      }),
      {
        onSuccess: (created) => {
          replaceSession(created.session, created.task_key);
          saveRecentExternalPath(path);
        },
        onError: (err) => {
          console.error('Failed to start external scan', err);
          onError(getApiErrorMessage(err, 'home.external.scanStartFailed'));
        },
        onSettled: () => setStartingExternalScan(false),
      },
    );
  }, [libId, externalPath, externalIgnoreExtension, replaceSession, saveRecentExternalPath, onError, sessionRequest]);

  // 只丢掉这边的会话：服务端的外部库会话到期自己消失，没有删除它的路由。
  const clearExternalSession = useCallback(() => replaceSession(null, null), [replaceSession]);

  const browse = useCallback((path?: string) => {
    // 空路径与不给路径一样，从服务端的默认位置列起。
    void browserRequest.run((signal) => listDirectory(path || undefined, signal), {
      onSuccess: data => {
        setExternalBrowseDirs(data.dirs || []);
        setExternalBrowseCurrent(data.current);
        setExternalBrowseParent(data.parent);
        setExternalBrowseDrives(data.drives || []);
      },
      onError: err => console.error('Failed to browse external directory', err),
    });
  }, [browserRequest]);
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
      await transferRequest.write(
        (signal) => sendJSON<ExternalTransferStart>('POST', `${sessionPath(libId, externalSession.session_id)}/transfer`, {
          body: { series_ids: seriesIds } satisfies ExternalTransferInput,
          signal,
        }),
        {
          onSuccess: (started) => {
            setExternalTransferTaskKey(started.task_key ?? null);
            onSuccess();
          },
          onError: (err) => {
            console.error('Failed to start external transfer', err);
            onError(getApiErrorMessage(err, 'home.external.transferFailed'));
          },
          onSettled: () => setStartingTransfer(false),
        },
      );
    },
    [libId, externalSession, onError, transferRequest],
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
    if (!sessionRequest.isCurrent()) return;
    setCoverageRevision(value => value + 1);
    // 传输结束不是这边的写引起的：书已经写进本库，直接失效。
    if (transfer) invalidateLibrary({ libraryId: libId });
  }, [externalSession?.session_id, externalScanTaskKey, externalTransferTaskKey, refreshSession, invalidateLibrary, libId, sessionRequest]);
  useSessionRunPush(frame => { if (frame.run) void receiveRun(frame.run); });

  const recover = useCallback(async () => {
    if (!externalSession?.session_id) return;
    const session = await refreshSession();
    if (!sessionRequest.isCurrent()) return;
    if (!externalTransferTaskKey || !libId) {
      if (session?.status === 'ready') setCoverageRevision(value => value + 1);
      return;
    }
    const sessionId = externalSession.session_id;
    await transferRequest.run((signal) => fetchTransferRuns(libId, signal), {
      onSuccess: (data) => {
        const run = Array.isArray(data) ? data.find(item => (item.labels?.session_id ?? item.params?.session_id) === sessionId) : undefined;
        if (run && isTerminalRunStatus(run.status)) void receiveRun(run, true);
        else if (session?.status === 'ready') setCoverageRevision(value => value + 1);
      },
      onError: (err) => console.warn('Failed to recover external transfer', err),
    });
  }, [externalSession?.session_id, externalTransferTaskKey, libId, refreshSession, receiveRun, sessionRequest, transferRequest]);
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
