/**
 * 发请求 module：JSON 请求经 sendJSON 发出，语言头、CSRF、超时、会话过期通知与解码都由它负责。
 * 其余导出读懂失败（HttpError、errorCode、getApiErrorMessage），并给直接写 fetch 的二进制请求备齐它要带的头。
 */

import { getCsrfToken } from '../utils/apiAuth';
import type { RefusalCode, RefusalDetails } from './generated';

/** REQUEST_TIMEOUT_MS 是每个请求的超时。sendJSON 没收到 signal 时自己挂上；直接写 fetch 的请求写 `signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)`。 */
export const REQUEST_TIMEOUT_MS = 30_000;

/**
 * csrfHeaders 返回改写类请求要带的 CSRF 头；没有令牌时返回空对象。
 *
 * sendJSON 已经代为带上。直接写 fetch 的改写请求（multipart 上传）自己展开它，缺了它后端答 403：
 * `headers: { ...localeHeaders(), ...csrfHeaders() }`。beacon 带不了请求头，它的端点豁免 CSRF。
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
 * sendJSON 已经代为带上。直接写 fetch 的请求失败时要给用户看后端的说明，就自己展开它；
 * 失败不读响应体的（页图、离线下载）不带。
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
 * onUnauthorized 注册「会话被拒」的监听器，返回注销函数。会话过期通知只从本 module 发出：sendJSON 与
 * throwIfNotOk 遇到 401 时先通知它们再抛错，登录与状态探测这两个端点的 401 除外。AuthProvider 借它在会话
 * 过期时回到登录页，自己不另发。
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
 * sendJSON 已经代为调用它；下面是直接写 fetch 的二进制请求的完整写法，以 multipart 上传为例。
 *
 *     const res = await fetch(`/api/books/${id}/cover/upload`, {
 *       method: 'POST',
 *       headers: { ...localeHeaders(), ...csrfHeaders() },  // FormData 不设 Content-Type，boundary 由 fetch 生成
 *       body: form,
 *       signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
 *     });
 *     await throwIfNotOk(res);
 *     const cover = (await res.json()) as BookCover;       // 用到响应体才读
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

/**
 * TimedAbort 是一个到 REQUEST_TIMEOUT_MS 就以 TimeoutError 中止的 signal，也可以提前 abort。请求结束时调 clear
 * 清掉定时器。
 */
export interface TimedAbort {
  readonly signal: AbortSignal;
  /** abort 提前中止，原因是 AbortError。 */
  abort(): void;
  /** failure 归类一次失败：因这个 signal 中止而失败的换成中止原因（超时即 TimeoutError），其余原样。 */
  failure(error: unknown): unknown;
  clear(): void;
}

/**
 * timedAbort 给一次请求挂上 REQUEST_TIMEOUT_MS 的超时。sendJSON 没收到 signal 时用它，取数原语给每次读写的 load
 * 用它。自挂定时器而不用 AbortSignal.timeout：请求一结束就清掉，假定时器也推得动；AbortSignal.any 又高于
 * mm-adr-0018 的兼容下限，所以超时与别的取消原因共用这一个 signal。
 */
export function timedAbort(): TimedAbort {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), REQUEST_TIMEOUT_MS);
  return {
    signal: controller.signal,
    abort: () => controller.abort(),
    failure: (error) => (controller.signal.aborted && isAbortFailure(error) ? controller.signal.reason : error),
    clear: () => clearTimeout(timer),
  };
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
 * sendJSON 的 query 选项就按它拼；单拿它用在要同一份查询串的地方，比如把查询当去重的键。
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

/** HttpMethod 是 sendJSON 发得出的方法；GET 之外都是改写，带 CSRF 头。 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** SendOptions 是 sendJSON 在方法与路径之外的输入，都可省略。 */
export interface SendOptions {
  /** 查询参数，拼法同 query()：值为 undefined 或 null 的键不发。 */
  query?: Readonly<Record<string, QueryValue>>;
  /** 请求体，按 JSON 序列化发出并声明 Content-Type；省略就不带请求体。 */
  body?: unknown;
  /** 中止这次请求的 signal，在取数原语里就是它交给 load 的那个；省略时 REQUEST_TIMEOUT_MS 到点中止。 */
  signal?: AbortSignal;
  /** 额外的请求头，比如版本前提 If-Match。语言、CSRF 与 Content-Type 由 sendJSON 决定，不写在这里；它带上的同名头优先。 */
  headers?: Readonly<Record<string, string>>;
}

/**
 * sendJSON 发一个 JSON 请求，答复解码后的响应体。T 是期望的生成视图，不做校验；不写 T 时是 void，只看成败的写
 * 就这样用。响应体为空时答复 undefined。
 *
 * 每个请求的约定都在这里：带语言头，GET 之外再带 CSRF 头；没给 signal 时 REQUEST_TIMEOUT_MS 到点以 TimeoutError
 * 中止；非 2xx 时同 throwIfNotOk 抛带响应体的 HttpError，会话过期的 401 先通知 onUnauthorized。它不缓存、不重试，
 * 也不管生命周期：最新者胜与有效期归取数原语，把原语交给 load 的 signal 传进来即可。
 *
 *     const load = (signal: AbortSignal) =>                                       // 交给取数原语的 load
 *       sendJSON<SeriesListResponse>('GET', '/api/series', { query: { q, page: 2 }, signal });
 *     await sendJSON('POST', `/api/series/${id}/tags`, { body: { tags }, signal }); // 只看成败
 *     const book = await sendJSON<BookView>('PATCH', `/api/books/${id}`, { body: patch }); // 不在原语里：默认超时
 *
 * 失败按 errorCode 分支、用 getApiErrorMessage 提示。要读响应头里的版本时用 sendJSONWithETag。页图、上传、下载这类
 * 二进制请求不走它，直接写 fetch，要带的头显式写出（见 csrfHeaders、localeHeaders）；beacon 也不走它。
 */
export async function sendJSON<T = void>(method: HttpMethod, path: string, options: SendOptions = {}): Promise<T> {
  return (await exchange<T>(method, path, options)).data;
}

/**
 * sendJSONWithETag 同 sendJSON，另答复响应头里的 ETag（没有时为 null），供带版本前提的读与存使用：
 * `const { data, etag } = await sendJSONWithETag<Saved>('POST', url, { body, headers: { 'If-Match': version } })`。
 */
export async function sendJSONWithETag<T = void>(
  method: HttpMethod,
  path: string,
  options: SendOptions = {},
): Promise<{ data: T; etag: string | null }> {
  const { data, headers } = await exchange<T>(method, path, options);
  return { data, etag: headers.get('ETag') };
}

async function exchange<T>(method: HttpMethod, path: string, options: SendOptions): Promise<{ data: T; headers: Headers }> {
  const { body, signal } = options;
  // 超时要连读完响应体一起算，定时器读完才清。
  const timeout = signal ? undefined : timedAbort();
  try {
    const res = await fetch(`${path}${query(options.query ?? {})}`, {
      method,
      headers: {
        ...options.headers,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...localeHeaders(),
        ...(method === 'GET' ? {} : csrfHeaders()),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ?? timeout?.signal,
    });
    await throwIfNotOk(res);
    const text = await res.text();
    return { data: (text ? JSON.parse(text) : undefined) as T, headers: res.headers };
  } finally {
    timeout?.clear();
  }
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
