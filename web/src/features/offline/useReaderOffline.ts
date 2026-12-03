import { useCallback, useEffect, useState } from 'react';
import {
  cacheBookForOffline,
  deleteOfflineBook,
  getOfflineBookStatus,
  supportsOfflineReaderCache,
  type OfflineBookStatus,
} from './offlineReader';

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
 * 照样跑完——读者点「缓存本书」要的就是它下完，而翻到末页会自动换书；回到这本书时，新的阅读器从本机索引读回状态。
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
  // offlineCachedPages 在下载进行中是已下到的页数，不在下载时为 null。
  const [offlineCachedPages, setOfflineCachedPages] = useState<number | null>(null);
  const [offlineDeleting, setOfflineDeleting] = useState(false);
  const [offlineCacheError, setOfflineCacheError] = useState<string | null>(null);

  useEffect(() => {
    if (!offlineSupported) return;
    getOfflineBookStatus(bookId)
      .then(setOfflineStatus)
      .catch(() => setOfflineStatus(null));
  }, [bookId, offlineSupported]);

  const cacheBookOffline = useCallback(() => {
    if (pageCount === 0) return;

    setOfflineCachedPages(0);
    setOfflineCacheError(null);
    const imageProfile = [
      readerImageFormat === 'original' ? t('reader.networkOriginal') : `${readerImageFormat.toUpperCase()} ${readerImageQuality}`,
      imageFilter !== 'none' ? imageFilter : '',
      autoCrop ? 'crop' : '',
    ].filter(Boolean).join(' · ');

    cacheBookForOffline({
      bookId,
      title: bookTitle || t('reader.offline.untitled'),
      pageImageUrls: Array.from({ length: pageCount }, (_, index) => pageImageUrl(index)),
      imageProfile,
      // 收尾已经结束下载态的话，迟到的进度不把一本下完的书重新挂回「正在缓存」。
      onProgress: (cached) => setOfflineCachedPages((prev) => (prev === null ? prev : cached)),
    }).then((status) => {
      // status 为 null 是「这次下载在收尾前被作废了」（用户删了这本书、或换了用户）：
      // 照样落到 setOfflineStatus，界面回到「未缓存」，被删掉的书不会复活成已缓存。
      setOfflineStatus(status);
    }).catch((err) => {
      setOfflineCacheError(err instanceof Error ? err.message : t('reader.offline.cacheFailed'));
    }).finally(() => {
      setOfflineCachedPages(null);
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
    offlineCaching: offlineCachedPages !== null,
    offlineDeleting,
    offlineCachedPages: offlineCachedPages ?? 0,
    offlineCacheError,
    cacheBookOffline,
    deleteBookOffline,
  };
}
