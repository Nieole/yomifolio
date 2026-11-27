/**
 * 调用处直接写 fetch 时用的小工具函数：不包装 fetch，只准备请求输入、检查响应、给出错误文案。
 * 一个请求的完整写法见 throwIfNotOk 的符号 doc。
 */

import { getCsrfToken } from '../utils/apiAuth';

/** REQUEST_TIMEOUT_MS 是每个请求的超时：`signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)`。 */
export const REQUEST_TIMEOUT_MS = 30_000;

/**
 * csrfHeaders 返回改写类请求要带的 CSRF 头；没有令牌时返回空对象。
 *
 * POST / PUT / PATCH / DELETE 都展开它：`headers: { 'Content-Type': 'application/json', ...csrfHeaders() }`。
 */
export function csrfHeaders(): Record<string, string> {
  const token = getCsrfToken();
  return token ? { 'X-CSRF-Token': token } : {};
}

/**
 * HttpError 是后端答了非 2xx 的那一类失败：请求走到了后端，后端拒绝了它。
 *
 * body 是响应体：能解析成 JSON 就是解析后的值（任意 JSON，读字段要可选链），否则是原文，读不出来是空串。
 * 按状态码和错误码分流：`if (err instanceof HttpError && err.status === 409) { const code = (err.body as { code?: string } | null)?.code }`。
 * 「拿不到响应」（断网、超时、中止）不是 HttpError。
 */
export class HttpError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    super(`Request failed with status ${status}`);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

/**
 * throwIfNotOk 在响应不是 2xx 时读出响应体并抛出 HttpError；2xx 时什么都不读，响应体留给调用方。
 *
 *     const res = await fetch(`/api/series/${id}/tags${query({ force })}`, {
 *       method: 'POST',
 *       headers: { 'Content-Type': 'application/json', ...csrfHeaders() },  // GET 不带这两样
 *       body: JSON.stringify(payload),                                       // FormData 不设 Content-Type
 *       signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
 *     });
 *     await throwIfNotOk(res);
 *     const data = (await res.json()) as TagsResponse;                       // 用到响应体才读
 */
export async function throwIfNotOk(res: Response): Promise<void> {
  if (res.ok) return;
  let text = '';
  try {
    text = await res.text();
  } catch {
    // 读响应体时被中止或断开：后端已经答了状态码，仍按 HttpError 报，只是没有响应体。
  }
  throw new HttpError(res.status, parseBody(text));
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * isCancel 判断请求是不是被主动中止的（AbortError）。AbortSignal.timeout 到点是 TimeoutError，不算中止。
 * 调用处自己的 AbortController 不论因新输入还是自挂的定时器中止，都是 AbortError；是不是超时由调用处自己记。
 */
export function isCancel(err: unknown): boolean {
  return errorName(err) === 'AbortError';
}

// errorName 按 name 认错误而不用 instanceof：jsdom 与 iframe 里的 DOMException 来自另一个 realm。
function errorName(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const name = (err as { name?: unknown }).name;
  return typeof name === 'string' ? name : undefined;
}

/** QueryValue 是查询串允许的值；数组在编译期就被挡住，要多值的调用方自己拼。 */
export type QueryValue = string | number | boolean | null | undefined;

/**
 * query 生成带前导 `?` 的查询串，跳过值为 undefined 或 null 的键；一个键都不剩时返回空串。
 *
 * 用法：fetch(`/api/series${query({ q, page, library_id: libraryId })}`, init)。
 * 空串、0、false 照常写出。编码同 URLSearchParams（空格写成 `+`）。
 */
export function query<T extends { [K in keyof T]: QueryValue }>(params: T): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params as Record<string, QueryValue>)) {
    if (value === undefined || value === null) continue;
    search.append(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

// 拿不到响应的三种失败：断网（fetch 抛 TypeError）、超时、中止。它们的 message 是浏览器给的英文。
const TRANSPORT_ERROR_NAMES = new Set(['TypeError', 'TimeoutError', 'AbortError']);

/**
 * getApiErrorMessage 给出失败请求的提示文案：后端给了 `{ error }` 就用它，其余一律用调用方的本地化兜底。
 *
 * HttpError 取响应体的 error 字段；断网、超时、中止取兜底；其他 Error 取 message。
 * 仍走 apiClient 的调用处抛 axios 错误，按同一规则处理：有响应看 error 字段，没响应取兜底。
 */
export function getApiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpError) return errorField(err.body) || fallback;
  const axios = axiosFailure(err);
  if (axios) return errorField(axios.response?.data) || fallback;
  if (TRANSPORT_ERROR_NAMES.has(errorName(err) ?? '')) return fallback;
  if (err instanceof Error) return err.message || fallback;
  return fallback;
}

function errorField(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const error = (body as { error?: unknown }).error;
  return typeof error === 'string' ? error : undefined;
}

// axiosFailure 与 axios.isAxiosError 同判据（只看 isAxiosError === true 标记），本模块因此不依赖 axios。
function axiosFailure(err: unknown): { response?: { data?: unknown } } | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  return (err as { isAxiosError?: unknown }).isAxiosError === true ? (err as { response?: { data?: unknown } }) : undefined;
}
