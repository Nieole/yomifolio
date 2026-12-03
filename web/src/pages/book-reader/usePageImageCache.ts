/**
 * 阅读器页图缓存。一条缓存的身份就是它的请求地址，因此参数换没换以 pageImageQuery 的结果为准，
 * 而不是以「哪几个参数变了」为准——档位、画质这些只在某些滤镜下才进地址。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { isResamplingFilter } from './readerImageSizing';
import {
  fetchPageImage,
  holdReaderBooks,
  openReaderBook,
  peekReaderBook,
  releasePageImagesOutside,
  retainReaderBooks,
} from './readerBookCaches';
import type { ImageFilter, Page, ReaderImageFormat } from './types';

function isServerSideImageFilter(imageFilter: ImageFilter) {
  return !['none', 'nearest', 'average', 'bilinear'].includes(imageFilter);
}

interface PageImageQueryOptions {
  imageFilter: ImageFilter;
  w2xScale: number;
  w2xNoise: number;
  w2xFormat: string;
  autoCrop: boolean;
  readerImageFormat: ReaderImageFormat;
  readerImageQuality: number;
  targetWidth: number;
  targetHeight: number;
}

// pageImageQuery 是页图地址里 query 的唯一产地，也因此是缓存身份的唯一判据。
// 判据必须与地址同源：目标尺寸只在重采样滤镜下才进地址，另算一套身份会在其余滤镜下
// 无谓地把整份缓存清掉——换不来任何一个新地址。
function pageImageQuery({
  imageFilter,
  w2xScale,
  w2xNoise,
  w2xFormat,
  autoCrop,
  readerImageFormat,
  readerImageQuality,
  targetWidth,
  targetHeight,
}: PageImageQueryOptions): string {
  const params = new URLSearchParams();
  if (imageFilter && isServerSideImageFilter(imageFilter)) {
    params.set('filter', imageFilter);
    if (imageFilter === 'waifu2x' || imageFilter === 'realcugan') {
      params.set('w2x_scale', String(w2xScale));
      params.set('w2x_noise', String(w2xNoise));
      params.set('w2x_format', w2xFormat);
    } else if (isResamplingFilter(imageFilter) && (targetWidth > 0 || targetHeight > 0)) {
      // 重采样滤镜是缩放的插值核：只给核不给尺寸，服务端无事可做，六项选下来画面逐字节相同。
      // fit=inside 让服务端把这两条边当成框——等比缩进去，不拉伸也不放大。
      if (targetWidth > 0) params.set('w', String(targetWidth));
      if (targetHeight > 0) params.set('h', String(targetHeight));
      params.set('fit', 'inside');
    }
  }
  if (autoCrop) {
    params.set('auto_crop', 'true');
  }
  if (readerImageFormat !== 'original') {
    params.set('format', readerImageFormat);
    params.set('q', String(readerImageQuality));
  }
  return params.toString();
}

interface UsePageImageCacheOptions {
  // bookId 是这个阅读器实例打开的书：挂载时声明保留它与已知的下一本，只有它的页图进 cachedPageImageUrls。
  bookId?: string;
  imageFilter: ImageFilter;
  w2xScale: number;
  w2xNoise: number;
  w2xFormat: string;
  autoCrop: boolean;
  readerImageFormat: ReaderImageFormat;
  readerImageQuality: number;
  // 重采样滤镜要下发的目标尺寸档位，0 表示这条边不作约束。见 readerImageSizing。
  targetWidth: number;
  targetHeight: number;
}

export function usePageImageCache({
  bookId,
  imageFilter,
  w2xScale,
  w2xNoise,
  w2xFormat,
  autoCrop,
  readerImageFormat,
  readerImageQuality,
  targetWidth,
  targetHeight,
}: UsePageImageCacheOptions) {
  const [cachedPageImageUrls, setCachedPageImageUrls] = useState<Record<number, string>>({});

  const imageQuery = useMemo(() => pageImageQuery({
    imageFilter,
    w2xScale,
    w2xNoise,
    w2xFormat,
    autoCrop,
    readerImageFormat,
    readerImageQuality,
    targetWidth,
    targetHeight,
  }), [autoCrop, imageFilter, readerImageFormat, readerImageQuality, targetHeight, targetWidth, w2xFormat, w2xNoise, w2xScale]);

  useEffect(() => (bookId ? holdReaderBooks(bookId) : undefined), [bookId]);

  // getBookCache 是取到一本书缓存的唯一入口，作废也就落在这里：调用方一拿到缓存，里面的条目
  // 必定属于当前参数。作废因此是「当前状态的函数」而不是一次事件，谁先谁后跑都收敛到同一结果——
  // 挂一条 effect 去清的写法会与预热 effect 抢跑，清在后就把刚发出的请求判成迟到，当前页永久转圈。
  // 撤销 Object URL 与清空 cachedPageImageUrls 必须同处一次提交，否则 DOM 上的 <img> 会指向已撤销的地址。
  const getBookCache = useCallback((targetBookId: string) => {
    const { cache, invalidated } = openReaderBook(targetBookId, imageQuery);
    if (invalidated && targetBookId === bookId) {
      setCachedPageImageUrls({});
    }
    return cache;
  }, [bookId, imageQuery]);

  const getImageUrlForBook = useCallback((targetBookId: string, pageNum: number) => {
    return `/api/pages/${targetBookId}/${pageNum}${imageQuery ? `?${imageQuery}` : ''}`;
  }, [imageQuery]);

  const getImageUrl = useCallback((targetBookId: string | undefined, pageNum: number) => {
    return getImageUrlForBook(targetBookId ?? '', pageNum);
  }, [getImageUrlForBook]);

  const cachedImageUrlsForBook = useCallback((targetBookId: string, bookPages: Page[]) => {
    const cache = peekReaderBook(targetBookId);
    if (!cache) return {};
    const cachedUrls: Record<number, string> = {};
    bookPages.forEach((page) => {
      const objectUrl = cache.imageUrls.get(getImageUrlForBook(targetBookId, page.number));
      if (objectUrl) {
        cachedUrls[page.number] = objectUrl;
      }
    });
    return cachedUrls;
  }, [getImageUrlForBook]);

  const releasePageImagesOutsideWindow = useCallback((targetBookId: string, keepPageNumbers: number[]) => {
    const cache = peekReaderBook(targetBookId);
    if (!cache) return;

    const keepPages = new Set(keepPageNumbers);
    const keepUrls = new Set<string>();
    keepPages.forEach((pageNumber) => {
      keepUrls.add(getImageUrlForBook(targetBookId, pageNumber));
    });
    releasePageImagesOutside(cache, keepUrls);

    if (targetBookId === bookId) {
      setCachedPageImageUrls((prev) => {
        let changed = false;
        const next: Record<number, string> = {};
        Object.entries(prev).forEach(([pageNumber, objectUrl]) => {
          const page = Number(pageNumber);
          if (keepPages.has(page)) {
            next[page] = objectUrl;
          } else {
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
  }, [bookId, getImageUrlForBook]);

  // 页图可能由上一个阅读器实例预取：在途请求在缓存里共享，落地后由这里把它画到本实例上。
  // 画之前再核一次缓存仍持有这个地址，迟到的落地不会把已撤销的 Object URL 放上 <img>。
  const ensurePageImageLoaded = useCallback((targetBookId: string, pageNum: number) => {
    const cache = getBookCache(targetBookId);
    const requestUrl = getImageUrlForBook(targetBookId, pageNum);
    const show = (objectUrl: string) => {
      if (targetBookId === bookId && cache.imageUrls.get(requestUrl) === objectUrl) {
        setCachedPageImageUrls((prev) => prev[pageNum] === objectUrl ? prev : { ...prev, [pageNum]: objectUrl });
      }
      return objectUrl;
    };
    const cachedObjectUrl = cache.imageUrls.get(requestUrl);
    if (cachedObjectUrl) {
      return Promise.resolve(show(cachedObjectUrl));
    }
    return fetchPageImage(targetBookId, cache, requestUrl).then(show);
  }, [bookId, getBookCache, getImageUrlForBook]);

  const isPagedImageReady = useCallback((pageNum: number) => {
    return Boolean(cachedPageImageUrls[pageNum]);
  }, [cachedPageImageUrls]);

  return {
    cachedPageImageUrls,
    setCachedPageImageUrls,
    getBookCache,
    getImageUrlForBook,
    getImageUrl,
    cachedImageUrlsForBook,
    retainBookCaches: retainReaderBooks,
    releasePageImagesOutsideWindow,
    ensurePageImageLoaded,
    isPagedImageReady,
  };
}
