/**
 * 组件与 hook 测试共用的 fetch 桩：按「方法 + 路径」应答真实的 Response，记下每个请求供断言。
 * 用法与各种失败的模拟方式见 fetchStub 的符号 doc。
 */

import { expect, onTestFinished, vi, type Mock } from 'vitest';
import { localeHeaders, setRequestLocale } from '../api/http';
import { getCsrfToken, setCsrfToken } from '../utils/apiAuth';

/** STUB_CSRF_TOKEN 是 fetchStub 装上的 CSRF 令牌，csrfHeaders() 因此有值可带。 */
export const STUB_CSRF_TOKEN = 'stub-csrf-token';

/** STUB_LOCALE 是 fetchStub 装上的界面语言，localeHeaders() 因此有值可带；渲染 LocaleProvider 会换成它的语言。 */
export const STUB_LOCALE = 'stub-locale';

/** StubRequest 是桩收到的一个请求，供断言 URL、查询串、方法、请求头与请求体。 */
export interface StubRequest {
  /** 大写的请求方法。 */
  readonly method: string;
  /** 按当前页面地址解析出的完整 URL。 */
  readonly url: URL;
  /** 不含查询串的路径，即路由匹配用的那一段。 */
  readonly path: string;
  /** 解码后的查询参数：`req.query.get('q')`。 */
  readonly query: URLSearchParams;
  readonly headers: Headers;
  /**
   * 请求体：请求头是 `Content-Type: application/json` 且请求体是字符串时为解析后的值；
   * 否则原样（FormData、未声明类型的字符串、undefined）。漏设 JSON 头的请求体因此断言不上对象。
   */
  readonly body: unknown;
  readonly signal: AbortSignal | undefined;
  /**
   * 调用处读完这次应答的响应体之后兑现：json()、text() 等任一个的 Promise 落定（成功或失败）。
   * 没有应答（失败、中止、卡住）或调用处没读，就一直挂着。等「读完之后的处理」用 responseHandled。
   */
  readonly responseRead: Promise<void>;
}

/** StubHandler 按请求给出应答：返回 Response 或可序列化成 JSON 的值（可以是 Promise）；抛错即 fetch 失败。 */
export type StubHandler = (req: StubRequest) => unknown;

/** StubReply 是注册给一条路由的应答：Response、处理函数，或作为 200 JSON 响应体的普通值。 */
export type StubReply = Response | StubHandler | object | string | number | boolean | null;

export interface FetchStub {
  /** 替换进全局的那个 fetch，可直接用于 `expect(stub.fetch).toHaveBeenCalledTimes(1)`。 */
  readonly fetch: Mock<typeof fetch>;
  /** 收到的全部请求，按到达顺序；没匹配上路由的也在内。 */
  readonly calls: readonly StubRequest[];
  /**
   * on 注册一条路由，返回桩本身以便连写。path 是不含查询串的路径（全等匹配）或正则（对路径 test）。
   * 同一请求匹配多条路由时，后注册的优先。
   */
  on(method: string, path: string | RegExp, reply: StubReply): FetchStub;
  /** requests 列出匹配某个方法与路径的已收请求，匹配规则同 on。 */
  requests(method: string, path: string | RegExp): StubRequest[];
  /**
   * verify 立刻检查：有缺语言头的请求、缺 CSRF 头的改写请求或没注册路由的请求就抛错，列出每一个；报过的不再重报。
   * 测试结束时自动调用一次，所以通常不用手动调；想让失败报在出事的那一步时再调。
   */
  verify(): void;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

interface Route {
  readonly method: string;
  readonly path: string | RegExp;
  readonly reply: StubReply;
}

/**
 * fetchStub 用 vi.stubGlobal 把全局 fetch 换成桩，并装上 STUB_CSRF_TOKEN 与 STUB_LOCALE；测试结束时三者都换回，
 * 并自动 verify。只能在 test 或 beforeEach 里调用（靠 onTestFinished 收尾）。
 *
 * 可以重复调用：同一个测试里（含它的 beforeEach）再调用，返回已经装好的那个桩，路由累积在它上面，
 * 收尾照旧只做一次；下一个测试拿到的是新桩，不带前一个测试的路由与请求记录。
 *
 * 注册应答（方法不分大小写；path 不含查询串）：
 *
 *     const stub = fetchStub();
 *     stub.on('GET', '/api/series', { items: [], total: 0 });                       // 200 JSON
 *     stub.on('GET', /^\/api\/series\/\d+$/, (req) => seriesFixture(req.path));     // 按请求应答
 *     stub.on('PUT', '/api/config', jsonResponse(saved, { headers: { ETag: '"v2"' } }));
 *     stub.on('POST', '/api/libraries/7/delete',
 *       jsonResponse({ error: '资料库正忙', code: 'library_busy' }, { status: 409 })); // errorCode(err) 是 'library_busy'
 *     stub.on('GET', '/api/books/1', jsonResponse({ error: 'unauthorized' }, { status: 401 })); // 会话过期：throwIfNotOk 通知 onUnauthorized
 *     stub.on('GET', '/api/search', networkError());    // 断网：TypeError
 *     stub.on('GET', '/api/search', timeoutError());    // 超时：TimeoutError
 *     stub.on('GET', '/api/search', hang());            // 卡住，直到请求的 signal 中止
 *
 * 断言请求（查询串、请求体、请求头）：
 *
 *     const [req] = stub.requests('POST', '/api/series/7/tags');
 *     expect(req.query.get('force')).toBe('true');
 *     expect(req.body).toEqual({ tags: ['热血'] });                 // JSON 请求体已解析
 *     expect(req.headers.has('Content-Type')).toBe(false);         // FormData 上传不手设类型
 *     expect(stub.requests('GET', '/api/series')).toHaveLength(1); // 去重：只发了一次
 *
 * 默认检查（报在测试结束时，也可随时 stub.verify()）：
 * - 有界面语言时，每个请求（含 GET）的 X-App-Locale 必须等于当前语言，即展开了 localeHeaders()；
 * - 有 CSRF 令牌时，POST / PUT / PATCH / DELETE 的 X-CSRF-Token 必须等于当前令牌，即展开了 csrfHeaders()；
 * - 每个请求都要有注册的路由。
 * 违反的请求还会让 fetch 失败，调用处不会把它当成功。
 *
 * 控制应答时机：处理函数返回一个由测试决定何时兑现的 Promise，例如
 * `const gate = Promise.withResolvers<Response>(); stub.on('GET', '/api/x', () => gate.promise)`，
 * 之后 `gate.resolve(jsonResponse(data))`。应答服从请求的 signal：中止后以中止原因失败。
 * 放行后要断言「这份应答被丢弃」，先 `await responseHandled(req)` 等调用处处理完它。
 */
export function fetchStub(): FetchStub {
  const test = currentTestKey();
  if (installed?.test === test) return installed.stub;

  const routes: Route[] = [];
  const calls: StubRequest[] = [];
  const previousFetch = globalThis.fetch;
  const previousToken = getCsrfToken();
  const previousLocale = localeHeaders()['X-App-Locale'] ?? '';
  let problems: string[] = [];

  const handle = async (req: StubRequest): Promise<Response> => {
    const label = `${req.method} ${req.path}`;
    const found: string[] = [];
    // 两条头都与对应的 xxxHeaders() 同一判据：当前有值时必须原样带上，没有值（登出、语言未定）就不要求。
    const locale = localeHeaders()['X-App-Locale'];
    if (locale && req.headers.get('X-App-Locale') !== locale) {
      found.push(`${label} 没带当前的 X-App-Locale（每个请求都要展开 localeHeaders()）`);
    }
    const token = getCsrfToken();
    if (MUTATING_METHODS.has(req.method) && token && req.headers.get('X-CSRF-Token') !== token) {
      found.push(`${label} 没带当前的 X-CSRF-Token（改写请求要展开 csrfHeaders()）`);
    }
    const route = findRoute(routes, req.method, req.path);
    if (!route) found.push(`${label} 没有注册应答（stub.on('${req.method}', '${req.path}', …)）`);
    // 出问题的请求既让 fetch 失败（调用处不会当成功往下走），也记下来：调用处多半会吞掉这个失败。
    if (found.length > 0 || !route) {
      problems.push(...found);
      throw new Error(`fetchStub: ${found.join('；')}`);
    }
    return respond(route.reply, req);
  };

  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    let markRead!: () => void;
    const req = toStubRequest(input, init, new Promise<void>((resolve) => { markRead = resolve; }));
    calls.push(req);
    return abortable(handle(req).then((res) => observeReads(res, markRead)), req.signal);
  });

  vi.stubGlobal('fetch', fetchMock);
  setCsrfToken(STUB_CSRF_TOKEN);
  setRequestLocale(STUB_LOCALE);
  onTestFinished(() => {
    installed = undefined;
    vi.stubGlobal('fetch', previousFetch);
    setCsrfToken(previousToken);
    setRequestLocale(previousLocale);
    stub.verify();
  });

  const stub: FetchStub = {
    fetch: fetchMock,
    calls,
    on(method, path, reply) {
      if (typeof path === 'string' && path.includes('?')) {
        throw new Error(`fetchStub: 路由路径不含 query 串（${path}）；查询参数用 req.query 断言`);
      }
      routes.push({ method: method.toUpperCase(), path, reply });
      return stub;
    },
    requests(method, path) {
      return calls.filter((req) => matches({ method: method.toUpperCase(), path }, req.method, req.path));
    },
    verify() {
      if (problems.length === 0) return;
      const report = problems.map((problem) => `  - ${problem}`).join('\n');
      problems = [];
      throw new Error(`fetchStub 发现请求问题：\n${report}`);
    },
  };
  installed = { test, stub };
  return stub;
}

// installed 是当前测试已装好的桩；测试结束时清空。按测试标识认，收尾没跑（动态 skip）时也不会串到下一个测试。
let installed: { readonly test: string; readonly stub: FetchStub } | undefined;

function currentTestKey(): string {
  const { testPath, currentTestName } = expect.getState();
  return `${testPath ?? ''}\0${currentTestName ?? ''}`;
}

/** jsonResponse 造一个 JSON 响应，Content-Type 缺省为 application/json；init 同 Response 的第二个参数。 */
export function jsonResponse(body: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(body), { ...init, headers });
}

/** networkError 模拟断网：fetch 以 TypeError 失败，和浏览器一样。 */
export function networkError(): StubHandler {
  return () => {
    throw new TypeError('Failed to fetch');
  };
}

/**
 * timeoutError 模拟 `AbortSignal.timeout(REQUEST_TIMEOUT_MS)` 到点：fetch 以 TimeoutError 失败。
 * AbortSignal.timeout 不受 vi.useFakeTimers 控制，测超时分支用它，不要等真定时器。
 */
export function timeoutError(): StubHandler {
  return () => {
    throw new DOMException('signal timed out', 'TimeoutError');
  };
}

/**
 * hang 模拟服务端卡住：请求一直不应答，直到它的 signal 中止，fetch 再以中止原因失败。
 * 用来测调用处自己的 AbortController：新输入打断旧请求、自挂的定时器到点。没有 signal 的请求会永远挂着。
 */
export function hang(): StubHandler {
  return () => new Promise<never>(() => {});
}

/**
 * responseHandled 等调用处读完 req 的响应体，再让出一轮宏任务后兑现：读完之后只经微任务的处理
 * （判世代号、写状态）这时都已跑完。用来断言「迟到的响应被丢弃」这类看不到变化的结果：
 *
 *     const [late] = stub.requests('GET', '/api/x');
 *     await act(async () => { gate.resolve(jsonResponse(stale)); await responseHandled(late); });
 *     expect(screen.queryByText('迟到的内容')).toBeNull();
 *
 * req 的 signal 已经或随后中止时，没有响应体可读，改为等中止失败交到调用处：被取代的请求真的中止了，
 * 照样放行它、等它处理完，再断言它没落地。
 *
 * 读完之后还要等定时器或另一个请求的处理，不在它的保证之内；它本身要一轮真定时器，假定时器下会挂住。
 */
export async function responseHandled(req: StubRequest): Promise<void> {
  await Promise.race([req.responseRead, aborted(req.signal)]);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// aborted 在 signal 中止时兑现；没有 signal 的请求永远不会中止。
function aborted(signal: AbortSignal | undefined): Promise<void> {
  if (!signal) return new Promise<void>(() => {});
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
}

function toStubRequest(input: RequestInfo | URL, init: RequestInit | undefined, responseRead: Promise<void>): StubRequest {
  const request = input instanceof Request ? input : undefined;
  const url = new URL(request ? request.url : String(input), globalThis.location?.href ?? 'http://localhost/');
  const headers = new Headers(request?.headers);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  return {
    method: (init?.method ?? request?.method ?? 'GET').toUpperCase(),
    url,
    path: url.pathname,
    query: url.searchParams,
    headers,
    body: parseBody(init?.body, headers),
    signal: init?.signal ?? request?.signal ?? undefined,
    responseRead,
  };
}

const BODY_READERS = ['arrayBuffer', 'blob', 'bytes', 'formData', 'json', 'text'] as const;

// observeReads 把应答上读响应体的方法换成照常读、并在读取落定时通知的版本，StubRequest.responseRead 靠它兑现。
// 通知先于调用处的 await 登记，所以等 responseRead 的一方醒来时，调用处读完之后的那一步已经排进了微任务队列。
function observeReads(response: Response, onRead: () => void): Response {
  for (const name of BODY_READERS) {
    const read = response[name] as (() => Promise<unknown>) | undefined;
    if (typeof read !== 'function') continue;
    Object.defineProperty(response, name, {
      configurable: true,
      value: () => {
        const result = read.call(response);
        result.then(() => onRead(), () => onRead());
        return result;
      },
    });
  }
  return response;
}

function parseBody(body: BodyInit | null | undefined, headers: Headers): unknown {
  if (typeof body !== 'string' || !headers.get('Content-Type')?.includes('application/json')) return body;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

function findRoute(routes: readonly Route[], method: string, path: string): Route | undefined {
  for (let i = routes.length - 1; i >= 0; i -= 1) {
    if (matches(routes[i], method, path)) return routes[i];
  }
  return undefined;
}

function matches(route: Pick<Route, 'method' | 'path'>, method: string, path: string): boolean {
  if (route.method !== method) return false;
  if (typeof route.path === 'string') return route.path === path;
  route.path.lastIndex = 0;
  return route.path.test(path);
}

// abortable 让应答服从请求的 signal，同真实 fetch：已中止的立即失败，等待中被中止的以中止原因失败。
function abortable(response: Promise<Response>, signal: AbortSignal | undefined): Promise<Response> {
  if (!signal) return response;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('This operation was aborted', 'AbortError'));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    response.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

// 每次都应答一个副本：Response 的 body 只能读一次，同一路由被请求多次时原件要留着。
// 副本补上 url：真实 fetch 的响应带请求地址，throwIfNotOk 靠它认出登录与状态探测的 401。
async function respond(reply: StubReply, req: StubRequest): Promise<Response> {
  const value = typeof reply === 'function' ? await reply(req) : reply;
  const response = value instanceof Response ? value.clone() : jsonResponse(value);
  return Object.defineProperty(response, 'url', { value: req.url.href });
}
