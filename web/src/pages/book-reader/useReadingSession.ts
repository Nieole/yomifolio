/**
 * 阅读会话：一次阅读器挂载就是一本书（mm-adr-0021），书数据、页图、位置、进度与相邻书都归它。渲染层只拿到当前页与
 * 页数、翻页与跳页、回报看到的页、取页图、加载状态，以及从这本书能去的地方，不知道书身份与缓存。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { BookView } from '../../api/generated';
import { getApiErrorMessage, HttpError, sendJSON } from '../../api/http';
import { storageFailureMessageFromError } from '../../api/storageFailure';
import { getQueuedOfflineProgress } from '../../features/offline/offlineReader';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { readerBookOf, type BookInfoBody, type ReaderBook } from './readerBook';
import { readerBook, retainReaderBooks } from './readerBookCaches';
import { lastPageIndex, nextPageIndex, pageNumberToIndex, prevPageIndex, reportedProgressPage } from './readerPageNavigation';
import { usePageImageCache } from './usePageImageCache';
import { siblingOf, useReaderSiblings, type SiblingBook, type VolumeBookEntry } from './useReaderSiblings';
import { useReadingProgress, type ReadingProgress } from './useReadingProgress';
import type { ReaderPreferences } from './useReaderPreferences';
import { useReaderTargetSize } from './useReaderTargetSize';
import type { Page } from './types';

export interface UseReadingSessionOptions {
  /** bookId 是这次挂载打开的书，挂载期间不变。 */
  bookId: string;
  preferences: ReaderPreferences;
  unreachable?: boolean;
}

/**
 * ReaderDestinations 是读者从这本书能去的地方：回到系列、上一本、下一本、同卷的书，以及换到其中一本。它们归会话，
 * 因为都由这本书推出：系列取自书信息，前后书与卷内列表按这本书去问，下一本还是读到末尾续读与预取的那一本；
 * 渲染层只拿它们画返回、前后书与章节按钮，点了交回 open。
 */
export interface ReaderDestinations {
  /** seriesId 是这本书所在的系列，返回时回到它；书信息落地之前为 null。 */
  seriesId: number | null;
  /** prev 是上一本；没有或还不知道时为 null。 */
  prev: SiblingBook | null;
  /** next 是读完这本接着读的那一本，next() 在末页打开的就是它；没有或还不知道时为 null。 */
  next: SiblingBook | null;
  /** allInVolume 是同卷的书，按服务端的书序。 */
  allInVolume: VolumeBookEntry[];
  /** open 换到另一本书：那是一个新的阅读会话。 */
  open: (bookId: number) => void;
}

/**
 * ReadingSession 是渲染层从阅读会话拿到的全部：书名与卷、当前页与页数、翻页与跳页、回报看到的页、取页图、加载与
 * 错误状态、进度上报的指示，以及去向。
 */
export interface ReadingSession {
  /** loading 在书的页清单与书信息落地之前为 true；失败了就是 false，原因在 error。 */
  loading: boolean;
  /** error 是打开这本书失败时给读者看的话。 */
  error: string | null;
  title: string;
  volume: string;
  /** pageIndex 是当前页的下标，pageCount 是页数；还没打开时为 0 与 0。 */
  pageIndex: number;
  pageCount: number;
  /** next 翻到下一页（双页时下一组），已在末尾就打开下一本；prev、first、last 同理，不跨书。 */
  next: () => void;
  prev: () => void;
  first: () => void;
  last: () => void;
  /** jumpToPage 跳到页号那一页（书签、滑块给的是页号），返回落到的下标。 */
  jumpToPage: (pageNumber: number) => number;
  /** reportVisiblePage 由条漫回报读者正看着的那一页：它就是当前页，进度照它上报。 */
  reportVisiblePage: (index: number) => void;
  /** reportRenderedRange 由条漫回报渲染着的页：前后留出预读的余量，其余页图释放。 */
  reportRenderedRange: (startIndex: number, endIndex: number) => void;
  /** pageImage 是这一页已取回的页图（Object URL）；还没取回时为 undefined，翻页模式据此显示转圈。 */
  pageImage: (index: number) => string | undefined;
  /** pageImageUrl 是这一页按当前取图参数的地址，条漫在页图取回前直接让浏览器按它加载。 */
  pageImageUrl: (index: number) => string;
  /** progress 是进度上报的指示：上报到了哪一步、是否连网、待回传的页号。 */
  progress: ReadingProgress;
  /** destinations 是从这本书能去的地方。 */
  destinations: ReaderDestinations;
}

interface OpenedBook {
  pageCount: number;
  info: ReaderBook;
}

// 打不开书的两种情形：书里一页都没有，或读取失败。话在渲染时按当前语言说。
type OpenFailure = { kind: 'noPages' } | { kind: 'failed'; error: unknown };

// 预取等翻页停下来再发：连续翻页时只取停下来那一处的后几页。
const PRELOAD_DELAY_MS = 300;
// 进度等读者在一页上停下来再报：连续翻页只报停下来的那一页。
const REPORT_DELAY_MS = 1000;

// 页数与书信息都先查阅读器级缓存：上一本预取过就不再发请求。页清单按服务端给的阅读顺序，页号就是位置 + 1，
// 阅读器只按下标寻址，所以只记页数。
async function loadPageCount(bookId: string, signal?: AbortSignal): Promise<number> {
  const cache = readerBook(bookId);
  if (cache.pageCount !== undefined) return cache.pageCount;
  const pageCount = (await sendJSON<Page[]>('GET', `/api/pages/${bookId}`, { signal })).length;
  cache.pageCount = pageCount;
  return pageCount;
}

async function loadBookInfo(bookId: string, signal?: AbortSignal): Promise<ReaderBook> {
  const cache = readerBook(bookId);
  if (cache.bookInfo) return cache.bookInfo;
  const info = readerBookOf(await sendJSON<BookInfoBody>('GET', `/api/book-info/${bookId}`, { signal }));
  cache.bookInfo = info;
  return info;
}

// 下一本也记进缓存：下一个阅读器实例挂上时，据它保留这本书接着要读的那一本。
async function loadNextBook(bookId: string, signal: AbortSignal): Promise<BookView | null> {
  const cache = readerBook(bookId);
  if (cache.nextBook !== undefined) return cache.nextBook;
  try {
    cache.nextBook = await sendJSON<BookView>('GET', `/api/book-next/${bookId}`, { signal });
  } catch (err) {
    // 被打断或超时不等于没有下一本：不记进缓存，下次打开这本书再问。
    if (signal.aborted) throw err;
    if (!(err instanceof HttpError) || err.status !== 404) console.error('Failed to load next book', err);
    cache.nextBook = null;
  }
  return cache.nextBook;
}

// 被换掉的取图参数、离开阅读器都会中止在途的页图，那不是故障。
function logImageFailure(message: string) {
  return (err: unknown) => {
    if (!(err instanceof DOMException && err.name === 'AbortError')) console.error(message, err);
  };
}

export function useReadingSession({ bookId, preferences, unreachable }: UseReadingSessionOptions): ReadingSession {
  const { t } = useI18n();
  const { readMode, doublePage, scaleMode, preloadCount } = preferences;
  const [book, setBook] = useState<OpenedBook | null>(null);
  const [failure, setFailure] = useState<OpenFailure | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [nextBook, setNextBook] = useState<SiblingBook | null>(null);
  const nextBookId = nextBook?.id ?? null;
  const request = useLatestRequest();
  const navigate = useNavigate();
  const target = useReaderTargetSize({ readMode, scaleMode, doublePage });
  const images = usePageImageCache({
    bookId,
    imageFilter: preferences.imageFilter,
    w2xScale: preferences.w2xScale,
    w2xNoise: preferences.w2xNoise,
    w2xFormat: preferences.w2xFormat,
    autoCrop: preferences.autoCrop,
    readerImageFormat: preferences.readerImageFormat,
    readerImageQuality: preferences.readerImageQuality,
    targetWidth: target.width,
    targetHeight: target.height,
  });
  const {
    cachedPageImageUrls, setCachedPageImageUrls, cachedImageUrlsForBook, getBookCache, getImageUrlForBook,
    ensurePageImageLoaded, releasePageImagesOutsideWindow,
  } = images;
  const pageCount = book?.pageCount ?? 0;
  const spread = readMode === 'paged' && doublePage;
  const title = book ? book.info.title ?? book.info.name : '';
  const seriesId = book?.info.series_id || null;
  const { report, ...progress } = useReadingProgress(bookId, title, unreachable);
  const { prev: prevBook, allInVolume } = useReaderSiblings({ bookId, seriesId, loading: !book });

  useEffect(() => {
    void request.run((signal) => Promise.all([loadPageCount(bookId, signal), loadBookInfo(bookId, signal)]), {
      onSuccess: ([loadedCount, info]) => {
        if (loadedCount === 0) {
          setFailure({ kind: 'noPages' });
          return;
        }
        setBook({ pageCount: loadedCount, info });
        const pendingPage = unreachable ? getQueuedOfflineProgress(bookId)?.page : undefined;
        setPageIndex(pageNumberToIndex(pendingPage ?? info.last_read_page ?? 1, loadedCount));
        void request.follow((signal) => loadNextBook(bookId, signal), {
          onSuccess: (next) => {
            setNextBook(next && siblingOf(next));
            retainReaderBooks([bookId, next ? String(next.id) : null]);
          },
        });
      },
      onError: (error) => {
        console.error('Failed to load book data', error);
        setFailure({ kind: 'failed', error });
      },
    });
  }, [bookId, request, unreachable]);

  // 先画上缓存里已有的页图：上一个阅读器实例预取过的下一本，打开时不再转圈。
  useEffect(() => {
    if (book) setCachedPageImageUrls(cachedImageUrlsForBook(bookId, book.pageCount));
  }, [book, bookId, cachedImageUrlsForBook, setCachedPageImageUrls]);

  // 当前页（双页时连同右页）立刻取。
  useEffect(() => {
    if (pageIndex >= pageCount) return;
    ensurePageImageLoaded(bookId, pageIndex).catch(logImageFailure('Failed to warm current reader page image'));
    if (spread && pageIndex + 1 < pageCount) {
      ensurePageImageLoaded(bookId, pageIndex + 1).catch(logImageFailure('Failed to warm secondary reader page image'));
    }
  }, [bookId, ensurePageImageLoaded, pageCount, pageIndex, spread]);

  // 当前页之后的 preloadCount 页在翻页停下后预取；同一地址只预取一次，失败了下次停下再试。
  useEffect(() => {
    if (pageCount === 0 || preloadCount <= 0) return undefined;
    const timer = setTimeout(() => {
      const cache = getBookCache(bookId);
      const start = pageIndex + (spread ? 2 : 1);
      const end = Math.min(start + preloadCount, pageCount);
      for (let index = start; index < end; index += 1) {
        const imageUrl = getImageUrlForBook(bookId, index);
        if (cache.preloadedImageUrls.has(imageUrl)) continue;
        cache.preloadedImageUrls.add(imageUrl);
        ensurePageImageLoaded(bookId, index).catch((err) => {
          logImageFailure('Failed to preload reader page image')(err);
          cache.preloadedImageUrls.delete(imageUrl);
        });
      }
    }, PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [bookId, ensurePageImageLoaded, getBookCache, getImageUrlForBook, pageCount, pageIndex, preloadCount, spread]);

  // 读到离末尾不足 preloadCount 页时，差的那几页从下一本的开头预取：切到下一本时它们已在阅读器级缓存里。
  useEffect(() => {
    if (pageCount === 0 || !nextBookId || preloadCount <= 0) return undefined;
    const remaining = Math.max(0, pageCount - (pageIndex + (spread ? 2 : 1)));
    const count = preloadCount - remaining;
    if (count <= 0) return undefined;

    const nextId = String(nextBookId);
    let cancelled = false;
    Promise.all([loadPageCount(nextId), loadBookInfo(nextId)]).then(([nextPageCount]) => {
      if (cancelled) return;
      retainReaderBooks([bookId, nextId]);
      const nextCache = getBookCache(nextId);
      for (let index = 0; index < Math.min(count, nextPageCount); index += 1) {
        const imageUrl = getImageUrlForBook(nextId, index);
        if (nextCache.preloadedImageUrls.has(imageUrl)) continue;
        nextCache.preloadedImageUrls.add(imageUrl);
        ensurePageImageLoaded(nextId, index).catch((err) => {
          logImageFailure('Failed to preload next book reader page image')(err);
          nextCache.preloadedImageUrls.delete(imageUrl);
        });
      }
    }).catch((err) => {
      if (!cancelled) console.error('Failed to warm next reader book', err);
    });
    return () => {
      cancelled = true;
    };
  }, [bookId, ensurePageImageLoaded, getBookCache, getImageUrlForBook, nextBookId, pageCount, pageIndex, preloadCount, spread]);

  // 双页翻页上报跨页里靠后那页，末页才能达到 page_count，书才算读完。
  useEffect(() => {
    const pageNumber = reportedProgressPage(pageIndex, pageCount, readMode === 'paged', doublePage);
    if (pageNumber == null) return undefined;
    const timer = setTimeout(() => report(pageNumber), REPORT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [doublePage, pageCount, pageIndex, readMode, report]);

  const openBook = useCallback((targetBookId: number) => {
    navigate(`/reader/${targetBookId}`, { replace: true });
  }, [navigate]);

  const next = useCallback(() => {
    if (nextPageIndex(pageIndex, pageCount, doublePage).atEnd) {
      if (nextBookId) openBook(nextBookId);
      return;
    }
    setPageIndex((index) => nextPageIndex(index, pageCount, doublePage).index);
  }, [doublePage, nextBookId, openBook, pageCount, pageIndex]);
  const prev = useCallback(() => setPageIndex((index) => prevPageIndex(index, doublePage)), [doublePage]);
  const first = useCallback(() => setPageIndex(0), []);
  const last = useCallback(() => setPageIndex(lastPageIndex(pageCount)), [pageCount]);
  const jumpToPage = useCallback((pageNumber: number) => {
    const index = pageNumberToIndex(pageNumber, pageCount);
    setPageIndex(index);
    return index;
  }, [pageCount]);
  const reportVisiblePage = useCallback((index: number) => setPageIndex(index), []);

  const reportRenderedRange = useCallback((startIndex: number, endIndex: number) => {
    if (pageCount === 0 || readMode !== 'webtoon') return;
    const margin = Math.max(2, preloadCount);
    const keep: number[] = [];
    for (let index = Math.max(0, startIndex - margin); index <= Math.min(pageCount - 1, endIndex + margin); index += 1) keep.push(index);
    releasePageImagesOutsideWindow(bookId, keep);
  }, [bookId, pageCount, preloadCount, readMode, releasePageImagesOutsideWindow]);

  const hasPage = useCallback((index: number) => Number.isInteger(index) && index >= 0 && index < pageCount, [pageCount]);
  const pageImage = useCallback((index: number) => (hasPage(index) ? cachedPageImageUrls[index] : undefined), [cachedPageImageUrls, hasPage]);
  const pageImageUrl = useCallback((index: number) => (hasPage(index) ? getImageUrlForBook(bookId, index) : ''), [bookId, getImageUrlForBook, hasPage]);

  // 存储失败（盘掉了 / 文件没了 / 归档打不开）有分类，能说出该去做什么；其余错误才退回后端的 error 字段与通用文案。
  const error = useMemo(() => {
    if (!failure) return null;
    if (failure.kind === 'noPages') return t('reader.error.noPages');
    const fallback = t('reader.error.loadFailed');
    return storageFailureMessageFromError(failure.error, t)
      ?? (failure.error instanceof HttpError ? getApiErrorMessage(failure.error, fallback) : fallback);
  }, [failure, t]);

  const destinations = useMemo<ReaderDestinations>(
    () => ({ seriesId, prev: prevBook, next: nextBook, allInVolume, open: openBook }),
    [allInVolume, nextBook, openBook, prevBook, seriesId],
  );

  return {
    loading: !book && !failure,
    error,
    title,
    volume: book?.info.volume ?? '',
    pageIndex,
    pageCount,
    next,
    prev,
    first,
    last,
    jumpToPage,
    reportVisiblePage,
    reportRenderedRange,
    pageImage,
    pageImageUrl,
    progress,
    destinations,
  };
}
