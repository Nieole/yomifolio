/**
 * 本文件封装“自定义封面”的前端调用——把某一页设为封面、或上传一张图片作为封面。
 * 它对应后端 POST /api/books/{id}/cover（页码）与 /api/books/{id}/cover/upload（multipart）。
 * 失败时把服务端的拒绝原样抛给调用方提示。调用方在取数原语里发时传入写动词给的 signal，否则按默认超时。
 */

import { csrfHeaders, localeHeaders, REQUEST_TIMEOUT_MS, sendJSON, throwIfNotOk } from '../api/http';
import type { BookCover, CoverPageRequest } from '../api/generated';

// setBookCoverFromPage 把书内指定页(1-based)设为封面，返回新的相对封面路径。
export async function setBookCoverFromPage(bookId: number, page: number, signal?: AbortSignal): Promise<string> {
  const cover = await sendJSON<BookCover>('POST', `/api/books/${bookId}/cover`, { body: { page } satisfies CoverPageRequest, signal });
  return cover.cover_path;
}

// uploadBookCover 上传一张图片作为封面，返回新的相对封面路径。multipart 不走 sendJSON，请求头显式写出；
// 不设 Content-Type：multipart 的 boundary 由 fetch 按 FormData 生成。
export async function uploadBookCover(bookId: number, file: File, signal: AbortSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`/api/books/${bookId}/cover/upload`, {
    method: 'POST',
    headers: { ...localeHeaders(), ...csrfHeaders() },
    body: form,
    signal,
  });
  await throwIfNotOk(res);
  return ((await res.json()) as BookCover).cover_path;
}
