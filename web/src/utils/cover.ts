/**
 * 本文件封装“自定义封面”的前端调用——把某一页设为封面、或上传一张图片作为封面。
 * 它对应后端 POST /api/books/{id}/cover（页码）与 /api/books/{id}/cover/upload（multipart）。
 * 维护时应保持与后端字段一致，并把可读错误交回调用方提示。
 */

import { csrfHeaders, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../api/http';

interface CoverResponse {
  cover_path?: string;
}

// setBookCoverFromPage 把书内指定页(1-based)设为封面，返回新的相对封面路径。
export async function setBookCoverFromPage(bookId: number, page: number): Promise<string> {
  const res = await fetch(`/api/books/${bookId}/cover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
    body: JSON.stringify({ page }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  const data = (await res.json()) as CoverResponse | null;
  return data?.cover_path ?? '';
}

// uploadBookCover 上传一张图片作为封面，返回新的相对封面路径。不设 Content-Type：multipart 的 boundary 由 fetch 按 FormData 生成。
export async function uploadBookCover(bookId: number, file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`/api/books/${bookId}/cover/upload`, {
    method: 'POST',
    headers: { ...localeHeaders(), ...csrfHeaders() },
    body: form,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await throwIfNotOk(res);
  const data = (await res.json()) as CoverResponse | null;
  return data?.cover_path ?? '';
}
