/**
 * 阅读器里「下载本书到本机」进行中的状态与进度，活在阅读器实例之外：读者开始下载后切到下一本再切回来，新的阅读器
 * 实例照样看得见正在缓存与已下到的页数。离开阅读器时下载仍在进行的，状态照样留到下载结束；结束就摘掉，
 * 结局交给那时挂着这本书的实例，没有实例挂着就由下次打开时从本机索引读回。
 */

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { cacheBookForOffline, type CacheOfflineBookOptions, type OfflineBookStatus } from './offlineReader';

/** ReaderDownload 是一本书正在进行的下载：cachedPages 是已下到的页数。 */
export interface ReaderDownload {
  readonly cachedPages: number;
}

/** ReaderDownloadOutcome 是一次下载的结局：下完的状态（收尾前被作废时为 null），或下载失败的错误。 */
export type ReaderDownloadOutcome = { status: OfflineBookStatus | null } | { error: unknown };

// 每次下载一个身份：迟到的进度与结局只认自己那一次。
interface Entry extends ReaderDownload {
  readonly owner: object;
}

const downloads = new Map<string, Entry>();
const changed = new Set<() => void>();
const settled = new Set<(bookId: string, outcome: ReaderDownloadOutcome) => void>();

function publish(bookId: string, entry: Entry | null) {
  if (entry) downloads.set(bookId, entry);
  else downloads.delete(bookId);
  changed.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  changed.add(listener);
  return () => {
    changed.delete(listener);
  };
}

/** startReaderDownload 开始把一本书下载到本机；这本书已在下载时什么也不做。 */
export function startReaderDownload(options: Omit<CacheOfflineBookOptions, 'onProgress'>) {
  const { bookId } = options;
  if (downloads.has(bookId)) return;
  const owner = {};
  publish(bookId, { owner, cachedPages: 0 });
  const finish = (outcome: ReaderDownloadOutcome) => {
    if (downloads.get(bookId)?.owner !== owner) return;
    // 先交结局再摘掉下载态：面板从「正在缓存」直接换成下载的结局，中间不闪回原来的状态。
    settled.forEach((listener) => listener(bookId, outcome));
    publish(bookId, null);
  };
  cacheBookForOffline({
    ...options,
    onProgress: (cachedPages) => {
      if (downloads.get(bookId)?.owner === owner) publish(bookId, { owner, cachedPages });
    },
  }).then((status) => finish({ status }), (error: unknown) => finish({ error }));
}

/** isReaderDownloading 报告这本书此刻是否在下载。 */
export function isReaderDownloading(bookId: string) {
  return downloads.has(bookId);
}

/**
 * useReaderDownload 读这本书正在进行的下载（没有时为 null），并在它结束时把结局交给 onSettled。只有结束时仍挂着的
 * 实例收到结局。
 */
export function useReaderDownload(bookId: string, onSettled: (outcome: ReaderDownloadOutcome) => void): ReaderDownload | null {
  const download = useSyncExternalStore(subscribe, useCallback(() => downloads.get(bookId) ?? null, [bookId]));
  const latest = useRef(onSettled);
  useEffect(() => {
    latest.current = onSettled;
  });
  useEffect(() => {
    const listener = (settledBookId: string, outcome: ReaderDownloadOutcome) => {
      if (settledBookId === bookId) latest.current(outcome);
    };
    settled.add(listener);
    return () => {
      settled.delete(listener);
    };
  }, [bookId]);
  return download;
}
