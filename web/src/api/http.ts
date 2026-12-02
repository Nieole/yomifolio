/**
 * 调用处直接写 fetch 时用的小工具函数：不包装 fetch，只准备请求输入、检查响应、给出错误文案。
 * 一个请求的完整写法见 throwIfNotOk 的符号 doc。
 */

import { getCsrfToken } from '../utils/apiAuth';
import type { RefusalCode, RefusalDetails } from './generated';

/** REQUEST_TIMEOUT_MS 是每个请求的超时：`signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)`。 */
export const REQUEST_TIMEOUT_MS = 30_000;

/**
 * csrfHeaders 返回改写类请求要带的 CSRF 头；没有令牌时返回空对象。
 *
 * POST / PUT / PATCH / DELETE 都展开它，和每个请求都带的 localeHeaders() 一起：
 * `headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() }`。
 * 测试里 fetchStub 默认检查：有令牌时没带它的改写请求让测试失败。
 */
export function csrfHeaders(): Record<string, string> {
  const token = getCsrfToken();
  return token ? { 'X-CSRF-Token': token } : {};
}

// requestLocale 仅存内存，由 LocaleProvider 随界面语言更新。
let requestLocale = '';

/** setRequestLocale 记下界面语言，此后 localeHeaders() 带上它；空值表示还没有语言。 */
export function setRequestLocale(locale: string | undefined | null): void {
  requestLocale = locale?.trim() ?? '';
}

/**
 * localeHeaders 返回带界面语言的请求头：X-App-Locale 与 Accept-Language 都设成界面语言，后端按它选
 * `{ error }` 文案的语言。还没有语言时返回空对象，Accept-Language 用浏览器自带的。
 *
 * 每个请求（含 GET）都展开它，改写类请求再展开 csrfHeaders()：`headers: { ...localeHeaders(), ...csrfHeaders() }`。
 * 测试里 fetchStub 默认检查：有语言时没带它的请求让测试失败。
 */
export function localeHeaders(): Record<string, string> {
  return requestLocale ? { 'X-App-Locale': requestLocale, 'Accept-Language': requestLocale } : {};
}

/**
 * HttpError 是后端答了非 2xx 的那一类失败：请求走到了后端，后端拒绝了它。
 *
 * body 是响应体：能解析成 JSON 就是解析后的值（任意 JSON），否则是原文，读不出来是空串。
 * 按状态码和错误码分流：`if (err instanceof HttpError && err.status === 409 && errorCode(err) === 'library_busy')`；
 * 读别的字段用 errorBody。「拿不到响应」（断网、超时、中止）不是 HttpError。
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
 * errorBody 返回 HttpError 的响应体，前提是它解析成了 JSON 对象；不是 HttpError、响应体是原文或 null 时为 undefined。
 *
 * T 是调用方声明的响应体形状，不做校验，字段照旧按可选读：`errorBody<SaveFailure>(err)?.validation?.issues`。
 * 只要错误码时用 errorCode。
 */
export function errorBody<T extends object = Record<string, unknown>>(err: unknown): T | undefined {
  if (!(err instanceof HttpError) || typeof err.body !== 'object' || err.body === null) return undefined;
  return err.body as T;
}

/**
 * errorCode 返回 HttpError 响应体里的拒绝码；拿不到响应、没有 code 或 code 不是字符串时为 undefined。
 *
 * 返回类型是后端生成的拒绝码联合，和后端从不发的码比较过不了 tsc。拒绝码只决定行为分支，
 * 提示文案用响应里按界面语言给出的 error（getApiErrorMessage）。
 */
export function errorCode(err: unknown): RefusalCode | undefined {
  const code = errorBody(err)?.code;
  return typeof code === 'string' ? (code as RefusalCode) : undefined;
}

/**
 * refusalDetail 在 err 是 code 这条拒绝时返回它的详情（生成的 RefusalDetails[code]），否则为 undefined：
 * `refusalDetail(err, 'library_unavailable')?.conflicts`。详情的字段和 code、error 并列在响应体里。
 */
export function refusalDetail<C extends keyof RefusalDetails>(err: unknown, code: C): RefusalDetails[C] | undefined {
  return errorCode(err) === code ? errorBody<RefusalDetails[C]>(err) : undefined;
}

const unauthorizedListeners = new Set<() => void>();

// 登录答 401 是密码错，状态探测答 401 由探测自己处理；这两处都不是「会话过期」。
const SESSION_PROBE_PATHS = ['/api/auth/login', '/api/auth/status'];

/**
 * onUnauthorized 注册「会话被拒」的监听器，返回注销函数。throwIfNotOk 遇到 401 时先通知它们再抛错，
 * 登录与状态探测这两个端点的 401 除外。AuthProvider 借它在会话过期时回到登录页。
 */
export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

/**
 * throwIfNotOk 在响应不是 2xx 时读出响应体并抛出 HttpError；2xx 时什么都不读，响应体留给调用方。
 * 401 且不是登录或状态探测（按 res.url 判断）时，抛错前先通知 onUnauthorized 的监听器。
 *
 *     const res = await fetch(`/api/series/${id}/tags${query({ force })}`, {
 *       method: 'POST',
 *       headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },  // GET 只带 localeHeaders()
 *       body: JSON.stringify(payload),                                       // FormData 不设 Content-Type
 *       signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
 *     });
 *     await throwIfNotOk(res);
 *     const data = (await res.json()) as TagsResponse;                       // 用到响应体才读
 */
export async function throwIfNotOk(res: Response): Promise<void> {
  if (res.ok) return;
  if (res.status === 401 && !SESSION_PROBE_PATHS.some((path) => res.url.includes(path))) {
    for (const listener of unauthorizedListeners) listener();
  }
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

/** isAbortFailure 判断请求是不是因 signal 中止而失败：主动中止（AbortError）或超时（TimeoutError）都算。 */
export function isAbortFailure(err: unknown): boolean {
  const name = errorName(err);
  return name === 'AbortError' || name === 'TimeoutError';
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
 */
export function getApiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpError) return errorField(err.body) || fallback;
  if (TRANSPORT_ERROR_NAMES.has(errorName(err) ?? '')) return fallback;
  if (err instanceof Error) return err.message || fallback;
  return fallback;
}

function errorField(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const error = (body as { error?: unknown }).error;
  return typeof error === 'string' ? error : undefined;
}
