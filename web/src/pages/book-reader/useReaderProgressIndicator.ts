import { useCallback, useEffect, useRef, useState } from 'react';
import { csrfHeaders, HttpError, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useSessionActive } from '../../session/ApplicationSessionProvider';

export type ProgressSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline-queued';

interface UseReaderProgressIndicatorOptions {
  bookId?: string;
  pagesBookIdRef: { current: string | null };
  loading: boolean;
  isOnline: boolean;
  offlineQueuedPage: number | null;
  queueOfflineReaderProgress: (page: number, occurredAt?: string) => void;
}

export interface UseReaderProgressIndicatorResult {
  status: ProgressSyncStatus;
  updateProgress: (pageNumber: number) => void;
}

const SYNCED_FLASH_MS = 1500;

export function useReaderProgressIndicator({
  bookId,
  pagesBookIdRef,
  loading,
  isOnline,
  offlineQueuedPage,
  queueOfflineReaderProgress,
}: UseReaderProgressIndicatorOptions): UseReaderProgressIndicatorResult {
  const [status, setStatus] = useState<ProgressSyncStatus>('idle');
  // 指示灯跟随最近一次上报；换书后上一本的上报不再改这本书的指示灯。
  const report = useLatestRequest();
  const isSessionActive = useSessionActive();
  const syncedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (offlineQueuedPage != null) {
       
      setStatus('offline-queued');
    }
  }, [offlineQueuedPage]);

  useEffect(() => {
    if (!isOnline) {
       
      setStatus((prev) => (prev === 'syncing' ? 'offline-queued' : prev));
    }
  }, [isOnline]);

  useEffect(() => {
    report.invalidate();
    setStatus('idle');
    if (syncedTimerRef.current != null) {
      window.clearTimeout(syncedTimerRef.current);
      syncedTimerRef.current = null;
    }
    return () => {
      if (syncedTimerRef.current != null) {
        window.clearTimeout(syncedTimerRef.current);
        syncedTimerRef.current = null;
      }
    };
  }, [bookId, report]);

  const updateProgress = useCallback((pageNumber: number) => {
    if (!bookId || loading) return;
    if (bookId !== pagesBookIdRef.current) return;
    if (pageNumber <= 0) return;

    const occurredAt = new Date().toISOString();

    if (!isOnline) {
      queueOfflineReaderProgress(pageNumber, occurredAt);
      setStatus('offline-queued');
      return;
    }

    setStatus('syncing');

    // 上报是写：不接原语的 signal，换书、关阅读器都不该把已经发出的上报半路断开。
    void report.run(async () => {
      try {
        const res = await fetch(`/api/books/${bookId}/progress`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
          body: JSON.stringify({ page: pageNumber, updated_at: occurredAt }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await throwIfNotOk(res);
      } catch (err) {
        // 拿不到响应（断网、超时）就交给离线队列重放；后端答了错误则不重放。换了书、关了阅读器，这份阅读事实
        // 照样要补发，所以不在 handlers 里；换了账号就不能记到下一个账号的离线数据里。
        if (!(err instanceof HttpError) && isSessionActive()) queueOfflineReaderProgress(pageNumber, occurredAt);
        throw err;
      }
    }, {
      onSuccess: () => {
        setStatus('synced');
        if (syncedTimerRef.current != null) {
          window.clearTimeout(syncedTimerRef.current);
        }
        syncedTimerRef.current = window.setTimeout(() => {
          setStatus((prev) => (prev === 'synced' ? 'idle' : prev));
          syncedTimerRef.current = null;
        }, SYNCED_FLASH_MS);
      },
      onError: (err) => {
        setStatus(err instanceof HttpError ? 'idle' : 'offline-queued');
        console.error('Failed to update read progress', err);
      },
    });
  }, [bookId, isOnline, isSessionActive, loading, pagesBookIdRef, queueOfflineReaderProgress, report]);

  return { status, updateProgress };
}
