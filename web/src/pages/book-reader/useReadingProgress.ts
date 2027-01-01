/**
 * 阅读会话里的进度上报与离线排队。断网时与拿不到响应时，阅读事实连同它发生的时刻进离线队列，恢复连网后照原样
 * 回传；后端答了错误的不重放。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { HttpError, sendJSON } from '../../api/http';
import {
  getQueuedOfflineProgress,
  queueOfflineProgress,
  syncQueuedOfflineProgress,
} from '../../features/offline/offlineReader';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useSessionActive } from '../../session/ApplicationSessionProvider';

export type ProgressSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline-queued';

/** ReadingProgress 是进度的指示：最近一次上报到了哪一步、是否连网、这本书在离线队列里待回传的页号。 */
export interface ReadingProgress {
  status: ProgressSyncStatus;
  online: boolean;
  queuedPage: number | null;
}

const SYNCED_FLASH_MS = 1500;

function queuedPageOf(bookId: string): number | null {
  return getQueuedOfflineProgress(bookId)?.page ?? null;
}

/** useReadingProgress 管一本书的进度上报；report 收页号，标题记进离线队列给离线书架看。 */
export function useReadingProgress(bookId: string, title: string, unreachable = false): ReadingProgress & { report: (pageNumber: number) => void } {
  const [connected, setOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  const online = connected && !unreachable;
  const [queuedPage, setQueuedPage] = useState(() => queuedPageOf(bookId));
  const [status, setStatus] = useState<ProgressSyncStatus>(() => (queuedPage != null ? 'offline-queued' : 'idle'));
  const syncedTimer = useRef<number | undefined>(undefined);
  const request = useLatestRequest();
  const isSessionActive = useSessionActive();

  // 挂上时与恢复连网时，把离线队列里的进度回传。
  useEffect(() => {
    const sync = () => {
      if (unreachable) return;
      syncQueuedOfflineProgress()
        .catch((err) => console.error('Failed to sync queued offline progress', err))
        .finally(() => setQueuedPage(queuedPageOf(bookId)));
    };
    const handleOnline = () => {
      setOnline(true);
      sync();
    };
    const handleOffline = () => {
      setOnline(false);
      setStatus((prev) => (prev === 'syncing' ? 'offline-queued' : prev));
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    if (navigator.onLine) sync();
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [bookId, unreachable]);

  useEffect(() => () => window.clearTimeout(syncedTimer.current), []);

  const report = useCallback((pageNumber: number) => {
    const occurredAt = new Date().toISOString();
    const queue = () => queueOfflineProgress(bookId, pageNumber, title || undefined, occurredAt);
    if (!online) {
      queue();
      setQueuedPage(pageNumber);
      setStatus('offline-queued');
      return;
    }

    setStatus('syncing');
    void request.write(async (signal) => {
      try {
        await sendJSON('POST', `/api/books/${bookId}/progress`, { body: { page: pageNumber, updated_at: occurredAt }, signal });
      } catch (err) {
        // 拿不到响应（断网、超时）就交给离线队列重放；后端答了错误则不重放。关了阅读器，这份阅读事实照样要补发，
        // 所以写在 load 里而不在 handler 里；换了账号就不能记到下一个账号的离线数据里。
        if (!(err instanceof HttpError) && isSessionActive()) queue();
        throw err;
      }
    }, {
      onSuccess: () => {
        setStatus('synced');
        window.clearTimeout(syncedTimer.current);
        syncedTimer.current = window.setTimeout(() => {
          setStatus((prev) => (prev === 'synced' ? 'idle' : prev));
        }, SYNCED_FLASH_MS);
      },
      onError: (err) => {
        console.error('Failed to update read progress', err);
        if (err instanceof HttpError) {
          setStatus('idle');
          return;
        }
        setQueuedPage(pageNumber);
        setStatus('offline-queued');
      },
    });
  }, [bookId, isSessionActive, online, request, title]);

  return { status, online, queuedPage, report };
}
