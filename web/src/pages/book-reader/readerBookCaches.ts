/**
 * 阅读器级缓存：每本书的页数、书信息、下一本与页图 Object URL，活在页面实例之外。切书是新的阅读器
 * 实例（mm-adr-0021），缓存放在实例里，预取好的下一本就会随旧实例整份丢掉；它因此只在离开阅读器时清空。
 */

import type { BookView } from '../../api/generated';
import type { ReaderBook } from './readerBook';

interface PageImageRequest {
  promise: Promise<string>;
  controller: AbortController;
}

export interface ReaderBookCache {
  // pageCount 是页清单的页数：阅读器只按下标寻址，页清单里别的都用不上。
  pageCount?: number;
  bookInfo?: ReaderBook;
  // nextBook 是读完这本接着读的那一本；没有下一本为 null，还没问过为 undefined。
  nextBook?: BookView | null;
  // imagesQuery 是这批 Object URL 当初的取图参数；与当前参数不符即整批作废。还没取过页图时为 undefined。
  imagesQuery?: string;
  // generation 每作废一次加一，用于丢弃跨过作废点的在途响应。按书各算各的：
  // 共用一个计数器时，另一本书的作废会把这本刚发出的请求也判成迟到。
  generation: number;
  imageUrls: Map<string, string>;
  imageRequests: Map<string, PageImageRequest>;
  preloadedImageUrls: Set<string>;
}

const books = new Map<string, ReaderBookCache>();
// holders 是当前挂着的阅读器实例数。切书时旧实例先卸载、新实例后挂载，两步落在同一次提交里，
// 计数在两步之间短暂归零；释放因此延到这次提交之后再看计数。
let holders = 0;

function clearImages(cache: ReaderBookCache) {
  cache.generation += 1;
  cache.imageRequests.forEach(({ controller }) => controller.abort());
  cache.imageRequests.clear();
  cache.preloadedImageUrls.clear();
  cache.imageUrls.forEach((objectUrl) => URL.revokeObjectURL(objectUrl));
  cache.imageUrls.clear();
}

function releaseIfUnheld() {
  if (holders > 0) return;
  books.forEach(clearImages);
  books.clear();
}

/**
 * holdReaderBooks 由阅读器实例在挂载时调用：保留这本书与已知的下一本，并让上一个实例卸载时登记的释放落空。
 * 返回卸载时调用的函数，它只登记一次延迟释放；没有下一个阅读器接着挂上，缓存就整份清空、全部 Object URL 撤销。
 */
export function holdReaderBooks(bookId: string): () => void {
  holders += 1;
  retainReaderBooks([bookId, books.get(bookId)?.nextBook?.id.toString()]);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    holders -= 1;
    if (holders === 0) queueMicrotask(releaseIfUnheld);
  };
}

/** retainReaderBooks 只留下给出的这几本书，其余整本丢弃并撤销它们的 Object URL。 */
export function retainReaderBooks(bookIds: Array<string | null | undefined>) {
  const keep = new Set(bookIds.filter((id): id is string => Boolean(id)));
  books.forEach((cache, bookId) => {
    if (!keep.has(bookId)) {
      clearImages(cache);
      books.delete(bookId);
    }
  });
}

/** peekReaderBook 交出一本书已有的缓存，不建也不作废。 */
export function peekReaderBook(bookId: string): ReaderBookCache | undefined {
  return books.get(bookId);
}

/** readerBook 交出一本书的缓存，没有就建；不碰页图。页数、书信息与下一本经它读写。 */
export function readerBook(bookId: string): ReaderBookCache {
  let cache = books.get(bookId);
  if (!cache) {
    cache = {
      generation: 0,
      imageUrls: new Map(),
      imageRequests: new Map(),
      preloadedImageUrls: new Set(),
    };
    books.set(bookId, cache);
  }
  return cache;
}

/**
 * openReaderBook 是按取图参数取到一本书缓存的入口：没有就建，参数与这批页图当初的不符就先整批作废，
 * 调用方拿到的条目因此必定属于当前参数。invalidated 说明这次是否作废过页图。
 */
export function openReaderBook(bookId: string, imagesQuery: string): { cache: ReaderBookCache; invalidated: boolean } {
  const cache = readerBook(bookId);
  if (cache.imagesQuery === undefined || cache.imagesQuery === imagesQuery) {
    cache.imagesQuery = imagesQuery;
    return { cache, invalidated: false };
  }
  cache.imagesQuery = imagesQuery;
  clearImages(cache);
  return { cache, invalidated: true };
}

/**
 * fetchPageImage 取一张页图并装进 Object URL，同一地址的在途请求只发一次。跨过作废点或所属的书已被丢弃时，
 * 迟到的 Object URL 当场撤销，以 AbortError 拒绝。
 */
export function fetchPageImage(bookId: string, cache: ReaderBookCache, requestUrl: string): Promise<string> {
  const inFlight = cache.imageRequests.get(requestUrl);
  if (inFlight) return inFlight.promise;

  const generation = cache.generation;
  const controller = new AbortController();
  // 页图是 GET，失败也不读响应体：不要 CSRF 头，也不要语言头。
  const request = fetch(requestUrl, { signal: controller.signal })
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Failed to load page image ${requestUrl}: ${response.status}`);
      }
      return response.blob();
    })
    .then((blob) => {
      const objectUrl = URL.createObjectURL(blob);
      if (generation !== cache.generation || books.get(bookId) !== cache) {
        URL.revokeObjectURL(objectUrl);
        throw new DOMException('Stale reader image request', 'AbortError');
      }
      cache.imageUrls.set(requestUrl, objectUrl);
      return objectUrl;
    })
    .finally(() => {
      cache.imageRequests.delete(requestUrl);
    });

  cache.imageRequests.set(requestUrl, { promise: request, controller });
  return request;
}

/** releasePageImagesOutside 只留下 keepUrls 里的页图：其余在途请求中止，已取回的撤销。 */
export function releasePageImagesOutside(cache: ReaderBookCache, keepUrls: Set<string>) {
  cache.imageRequests.forEach(({ controller }, requestUrl) => {
    if (!keepUrls.has(requestUrl)) {
      controller.abort();
      cache.imageRequests.delete(requestUrl);
    }
  });
  cache.preloadedImageUrls.forEach((requestUrl) => {
    if (!keepUrls.has(requestUrl)) {
      cache.preloadedImageUrls.delete(requestUrl);
    }
  });
  cache.imageUrls.forEach((objectUrl, requestUrl) => {
    if (!keepUrls.has(requestUrl)) {
      URL.revokeObjectURL(objectUrl);
      cache.imageUrls.delete(requestUrl);
    }
  });
}
