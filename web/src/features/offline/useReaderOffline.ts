import { useCallback, useEffect, useState } from 'react';
import {
  deleteOfflineBook,
  getOfflineBookStatus,
  supportsOfflineReaderCache,
  type OfflineBookStatus,
} from './offlineReader';
import { isReaderDownloading, startReaderDownload, useReaderDownload, type ReaderDownloadOutcome } from './readerDownloads';

interface UseReaderOfflineOptions {
  /** bookId 是这个阅读器实例打开的书，挂载期间不变。 */
  bookId: string;
  bookTitle: string;
  pageCount: number;
  /** pageImageUrl 是第 index 页按读者所选取图参数的地址，离线下载按它取页图。 */
  pageImageUrl: (index: number) => string;
  imageFilter: string;
  autoCrop: boolean;
  readerImageFormat: 'original' | 'webp' | 'jpeg';
  readerImageQuality: number;
  t: (key: string) => string;
}

/**
 * useReaderOffline 是阅读器里「下载本书到本机」的那块：这本书的离线状态、下载与删除。下载与删除在读者离开这本书之后
 * 照样跑完——读者点「缓存本书」要的就是它下完，而翻到末页会自动换书。下载进行中的状态与进度在实例之外
 * （readerDownloads）：下载途中回到这本书，新的阅读器照样显示正在缓存与进度，下完显示已缓存；下载已经结束的，
 * 新的阅读器从本机索引读回状态。
 */
export function useReaderOffline({
  bookId,
  bookTitle,
  pageCount,
  pageImageUrl,
  imageFilter,
  autoCrop,
  readerImageFormat,
  readerImageQuality,
  t,
}: UseReaderOfflineOptions) {
  const offlineSupported = supportsOfflineReaderCache();
  const [offlineStatus, setOfflineStatus] = useState<OfflineBookStatus | null>(null);
  const [offlineDeleting, setOfflineDeleting] = useState(false);
  const [offlineCacheError, setOfflineCacheError] = useState<string | null>(null);
  const download = useReaderDownload(bookId, useCallback((outcome: ReaderDownloadOutcome) => {
    // status 为 null 是「这次下载在收尾前被作废了」（用户删了这本书、或换了用户）：
    // 照样落到 setOfflineStatus，界面回到「未缓存」，被删掉的书不会复活成已缓存。
    if ('status' in outcome) setOfflineStatus(outcome.status);
    else setOfflineCacheError(outcome.error instanceof Error ? outcome.error.message : t('reader.offline.cacheFailed'));
  }, [t]));

  // 下载途中挂上的实例不读本机索引：那里只有下载开头登记的半成品，下完的状态由下载的结局交过来。
  useEffect(() => {
    if (!offlineSupported || isReaderDownloading(bookId)) return;
    getOfflineBookStatus(bookId)
      .then(setOfflineStatus)
      .catch(() => setOfflineStatus(null));
  }, [bookId, offlineSupported]);

  const cacheBookOffline = useCallback(() => {
    if (pageCount === 0) return;

    setOfflineCacheError(null);
    const imageProfile = [
      readerImageFormat === 'original' ? t('reader.networkOriginal') : `${readerImageFormat.toUpperCase()} ${readerImageQuality}`,
      imageFilter !== 'none' ? imageFilter : '',
      autoCrop ? 'crop' : '',
    ].filter(Boolean).join(' · ');

    startReaderDownload({
      bookId,
      title: bookTitle || t('reader.offline.untitled'),
      pageImageUrls: Array.from({ length: pageCount }, (_, index) => pageImageUrl(index)),
      imageProfile,
    });
  }, [autoCrop, bookId, bookTitle, imageFilter, pageCount, pageImageUrl, readerImageFormat, readerImageQuality, t]);

  const deleteBookOffline = useCallback(() => {
    setOfflineDeleting(true);
    setOfflineCacheError(null);
    deleteOfflineBook(bookId)
      .then(() => setOfflineStatus(null))
      .catch((err) => {
        setOfflineCacheError(err instanceof Error ? err.message : t('reader.offline.deleteFailed'));
      })
      .finally(() => setOfflineDeleting(false));
  }, [bookId, t]);

  return {
    offlineSupported,
    offlineStatus,
    offlineCaching: download !== null,
    offlineDeleting,
    offlineCachedPages: download?.cachedPages ?? 0,
    offlineCacheError,
    cacheBookOffline,
    deleteBookOffline,
  };
}
