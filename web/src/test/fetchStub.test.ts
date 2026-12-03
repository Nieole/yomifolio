/**
 * @vitest-environment jsdom
 *
 * 守 fetchStub 这个桩本身：各调用处的测试靠它断言「发出了什么请求」，并默认抓漏带 CSRF 头的改写请求。
 * 桩应答失真或漏报，调用处就会带着 403 或错误的请求体通过测试。
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { csrfHeaders, getApiErrorMessage, HttpError, isCancel, localeHeaders, setRequestLocale, throwIfNotOk } from '../api/http';
import { getCsrfToken, setCsrfToken } from '../utils/apiAuth';
import { fetchStub, hang, jsonResponse, networkError, responseHandled, STUB_CSRF_TOKEN, STUB_LOCALE, timeoutError, type FetchStub } from './fetchStub';

// 调用处每个请求都展开 localeHeaders()，这里的请求照此带上；只有测语言检查的用例故意不带。
function withLocale(init: RequestInit = {}): RequestInit {
  return { ...init, headers: { ...localeHeaders(), ...(init.headers as Record<string, string> | undefined) } };
}

describe('fetchStub routing', () => {
  it('answers a registered method + path with a real Response', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/series', jsonResponse({ items: [1, 2] }, { status: 201, headers: { ETag: '"v2"' } }));

    const res = await fetch('/api/series?page=2', withLocale());

    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(201);
    expect(res.headers.get('Content-Type')).toBe('application/json');
    expect(res.headers.get('ETag')).toBe('"v2"');
    expect(await res.json()).toEqual({ items: [1, 2] });
  });

  it('serves a plain value as a 200 JSON body, and serves it again on a repeated call', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/tags', ['a', 'b']);

    const first = await fetch('/api/tags', withLocale());
    const second = await fetch('/api/tags', withLocale());

    expect(first.status).toBe(200);
    expect(await first.json()).toEqual(['a', 'b']);
    expect(await second.json()).toEqual(['a', 'b']);
  });

  it('serves a registered Response on every call', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/me', jsonResponse({ id: 1 }));

    expect(await (await fetch('/api/me', withLocale())).json()).toEqual({ id: 1 });
    expect(await (await fetch('/api/me', withLocale())).json()).toEqual({ id: 1 });
  });

  it('passes the request to a handler and answers with what it returns', async () => {
    const stub = fetchStub();
    stub.on('GET', /^\/api\/books\/\d+$/, (req) => ({ id: Number(req.path.split('/').pop()), page: req.query.get('page') }));

    const res = await fetch('/api/books/42?page=3', withLocale());

    expect(await res.json()).toEqual({ id: 42, page: '3' });
  });

  it('stamps the request URL on the response, like a real fetch', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/auth/status', jsonResponse({ error: 'unauthorized' }, { status: 401 }));

    const res = await fetch('/api/auth/status?probe=1', withLocale());

    expect(res.url).toBe(new URL('/api/auth/status?probe=1', location.href).href);
  });

  it('lets a later registration override an earlier one', async () => {
    const stub = fetchStub();
    stub.on('GET', /.*/, { from: 'catch-all' });
    stub.on('GET', '/api/x', { from: 'specific' });

    expect(await (await fetch('/api/x', withLocale())).json()).toEqual({ from: 'specific' });
    expect(await (await fetch('/api/y', withLocale())).json()).toEqual({ from: 'catch-all' });
  });

  it('matches the method case-insensitively and keeps the query out of the path', async () => {
    const stub = fetchStub();
    stub.on('get', '/api/x', { ok: true });

    await fetch('/api/x?q=1', withLocale({ method: 'GET' }));

    expect(stub.requests('GET', '/api/x')).toHaveLength(1);
    expect(() => stub.on('GET', '/api/x?q=1', {})).toThrow(/query/);
  });
});

describe('fetchStub recorded requests', () => {
  it('records method, path, query, headers and the JSON body', async () => {
    const stub = fetchStub();
    stub.on('POST', '/api/series/7/tags', { ok: true });

    await fetch('/api/series/7/tags?force=true&q=%E6%B5%B7+%E8%B4%BC', withLocale({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
      body: JSON.stringify({ tags: ['热血'] }),
    }));

    const [req] = stub.requests('POST', '/api/series/7/tags');
    expect(req.method).toBe('POST');
    expect(req.path).toBe('/api/series/7/tags');
    expect(req.query.get('force')).toBe('true');
    expect(req.query.get('q')).toBe('海 贼');
    expect(req.headers.get('Content-Type')).toBe('application/json');
    expect(req.body).toEqual({ tags: ['热血'] });
    expect(stub.calls).toEqual([req]);
    expect(stub.fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps a JSON string as a string when Content-Type is missing', async () => {
    const stub = fetchStub();
    stub.on('PUT', '/api/x', { ok: true });

    await fetch('/api/x', withLocale({ method: 'PUT', headers: csrfHeaders(), body: JSON.stringify({ a: 1 }) }));

    expect(stub.requests('PUT', '/api/x')[0].body).toBe('{"a":1}');
  });

  it('keeps a FormData body as-is, without a Content-Type header', async () => {
    const stub = fetchStub();
    stub.on('POST', '/api/series/7/cover', { ok: true });
    const form = new FormData();
    form.append('file', new Blob(['png']), 'cover.png');

    await fetch('/api/series/7/cover', withLocale({ method: 'POST', headers: csrfHeaders(), body: form }));

    const [req] = stub.requests('POST', '/api/series/7/cover');
    expect(req.body).toBe(form);
    expect(req.headers.has('Content-Type')).toBe(false);
  });

  it('lists only the requests that match method and path', async () => {
    const stub = fetchStub();
    stub.on('GET', /.*/, {});

    await fetch('/api/a', withLocale());
    await fetch('/api/b', withLocale());
    await fetch('/api/a?page=2', withLocale());

    expect(stub.requests('GET', '/api/a').map((req) => req.url.search)).toEqual(['', '?page=2']);
    expect(stub.requests('GET', /^\/api\//)).toHaveLength(3);
    expect(stub.requests('POST', '/api/a')).toHaveLength(0);
  });
});

describe('fetchStub response reads', () => {
  it.each(['json', 'text', 'arrayBuffer'] as const)('settles responseRead once the caller has read the body with %s()', async (reader) => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', { ok: true });

    const res = await fetch('/api/x', withLocale());
    await res[reader]();

    await expect(stub.requests('GET', '/api/x')[0].responseRead).resolves.toBeUndefined();
  });

  it('settles responseRead when the read fails too', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', new Response('not json'));

    const res = await fetch('/api/x', withLocale());
    await expect(res.json()).rejects.toThrow();

    await expect(stub.requests('GET', '/api/x')[0].responseRead).resolves.toBeUndefined();
  });

  it('responseHandled waits for the caller to read the body and finish what follows the read', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', { ok: true });
    const steps: string[] = [];

    // 调用处拿到响应后隔一个定时器才读，读完再经几步微任务落地：只看「应答到了」的等法会早退。
    void fetch('/api/x', withLocale())
      .then(async (res) => {
        // eslint-disable-next-line no-restricted-syntax -- 本用例要的就是隔一个定时器才读响应的调用处。
        await new Promise((resolve) => setTimeout(resolve, 5));
        steps.push('reading');
        return res.json();
      })
      .then((body) => Promise.resolve(body))
      .then(() => { steps.push('handled'); });
    await responseHandled(stub.requests('GET', '/api/x')[0]);

    expect(steps).toEqual(['reading', 'handled']);
  });

  it('responseHandled also returns once an aborted request has delivered its failure to the caller', async () => {
    const stub = fetchStub();
    let answer!: (value: unknown) => void;
    stub.on('GET', '/api/x', () => new Promise((resolve) => { answer = resolve; }));
    const controller = new AbortController();
    const steps: string[] = [];

    // 被取代的请求被中止后，用例照常放行它的应答，再等「调用处处理完」：没有响应体可读，处理的是中止失败。
    void fetch('/api/x', withLocale({ signal: controller.signal }))
      .then((res) => res.json())
      .catch(() => Promise.resolve())
      .then(() => { steps.push('dropped'); });
    controller.abort();
    answer({ ok: true });
    await responseHandled(stub.requests('GET', '/api/x')[0]);

    expect(steps).toEqual(['dropped']);
  });
});

describe('fetchStub CSRF check', () => {
  const MUTATING = ['POST', 'PUT', 'PATCH', 'DELETE'];

  it('installs a CSRF token, so csrfHeaders() has one to send', () => {
    fetchStub();
    expect(getCsrfToken()).toBe(STUB_CSRF_TOKEN);
    expect(csrfHeaders()).toEqual({ 'X-CSRF-Token': STUB_CSRF_TOKEN });
  });

  it.each(MUTATING)('rejects and reports a %s without X-CSRF-Token', async (method) => {
    const stub = fetchStub();
    stub.on(method, '/api/x', { ok: true });

    await expect(fetch('/api/x', withLocale({ method, headers: { 'Content-Type': 'application/json' }, body: '{}' }))).rejects.toThrow(/X-CSRF-Token/);
    expect(() => stub.verify()).toThrow(new RegExp(`${method} /api/x.*X-CSRF-Token`));
  });

  it.each(MUTATING)('answers a %s that spreads csrfHeaders()', async (method) => {
    const stub = fetchStub();
    stub.on(method, '/api/x', { ok: true });

    const res = await fetch('/api/x', withLocale({ method, headers: { 'Content-Type': 'application/json', ...csrfHeaders() }, body: '{}' }));

    expect(await res.json()).toEqual({ ok: true });
    expect(() => stub.verify()).not.toThrow();
  });

  it.each(['GET', 'HEAD'])('does not require the header on %s', async (method) => {
    const stub = fetchStub();
    stub.on(method, '/api/x', {});

    await fetch('/api/x', withLocale({ method }));

    expect(() => stub.verify()).not.toThrow();
  });

  it('reports a header that carries a stale token', async () => {
    const stub = fetchStub();
    stub.on('DELETE', '/api/x', {});

    await expect(fetch('/api/x', withLocale({ method: 'DELETE', headers: { 'X-CSRF-Token': 'stale' } }))).rejects.toThrow(/X-CSRF-Token/);
    expect(() => stub.verify()).toThrow(/DELETE \/api\/x/);
  });

  it('does not require the header while no token is set (logged out)', async () => {
    const stub = fetchStub();
    stub.on('POST', '/api/auth/login', { ok: true });
    setCsrfToken('');

    await fetch('/api/auth/login', withLocale({ method: 'POST', headers: csrfHeaders() }));

    expect(() => stub.verify()).not.toThrow();
  });

  it('expects the token the app sets after login', async () => {
    const stub = fetchStub();
    stub.on('POST', '/api/x', {});
    setCsrfToken('session-token');

    await fetch('/api/x', withLocale({ method: 'POST', headers: csrfHeaders() }));
    await expect(fetch('/api/x', withLocale({ method: 'POST', headers: { 'X-CSRF-Token': STUB_CSRF_TOKEN } }))).rejects.toThrow();

    expect(() => stub.verify()).toThrow(/POST \/api\/x/);
  });
});

describe('fetchStub locale check', () => {
  it('installs an app locale, so localeHeaders() has one to send', () => {
    fetchStub();
    expect(localeHeaders()).toEqual({ 'X-App-Locale': STUB_LOCALE, 'Accept-Language': STUB_LOCALE });
  });

  it.each(['GET', 'POST'])('rejects and reports a %s without X-App-Locale', async (method) => {
    const stub = fetchStub();
    stub.on(method, '/api/x', { ok: true });

    await expect(fetch('/api/x', { method, headers: csrfHeaders() })).rejects.toThrow(/X-App-Locale/);
    expect(() => stub.verify()).toThrow(new RegExp(`${method} /api/x.*X-App-Locale`));
  });

  it.each(['GET', 'POST'])('answers a %s that spreads localeHeaders()', async (method) => {
    const stub = fetchStub();
    stub.on(method, '/api/x', { ok: true });

    const res = await fetch('/api/x', { method, headers: { ...localeHeaders(), ...csrfHeaders() } });

    expect(await res.json()).toEqual({ ok: true });
    expect(() => stub.verify()).not.toThrow();
  });

  it('reports a header that carries a stale locale', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', {});
    setRequestLocale('en-US');

    await expect(fetch('/api/x', { headers: { 'X-App-Locale': STUB_LOCALE } })).rejects.toThrow(/X-App-Locale/);
    await fetch('/api/x', { headers: localeHeaders() });

    expect(() => stub.verify()).toThrow(/GET \/api\/x/);
  });

  it('does not require the header while no locale is set', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', {});
    setRequestLocale('');

    await fetch('/api/x');

    expect(() => stub.verify()).not.toThrow();
  });

  it('reports a missing locale and a missing CSRF token on the same request', async () => {
    const stub = fetchStub();
    stub.on('DELETE', '/api/x', {});

    await expect(fetch('/api/x', { method: 'DELETE' })).rejects.toThrow();

    expect(() => stub.verify()).toThrow(/X-App-Locale[\s\S]*X-CSRF-Token|X-CSRF-Token[\s\S]*X-App-Locale/);
  });
});

describe('fetchStub unmatched requests', () => {
  it('rejects and reports, once, a request with no registered route', async () => {
    const stub = fetchStub();

    await expect(fetch('/api/missing?x=1', withLocale())).rejects.toThrow(/GET \/api\/missing/);

    expect(stub.calls).toHaveLength(1);
    expect(() => stub.verify()).toThrow(/GET \/api\/missing/);
    expect(() => stub.verify()).not.toThrow();
  });
});

describe('fetchStub failure modes', () => {
  it('simulates the network going down the way fetch reports it', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', networkError());

    const err = await fetch('/api/x', withLocale()).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(TypeError);
    expect(getApiErrorMessage(err, '网络异常')).toBe('网络异常');
  });

  it('simulates a timeout the way AbortSignal.timeout reports it', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', timeoutError());

    const err = await fetch('/api/x', withLocale()).catch((e: unknown) => e);

    expect(err).toMatchObject({ name: 'TimeoutError' });
    expect(isCancel(err)).toBe(false);
    expect(getApiErrorMessage(err, '请求超时')).toBe('请求超时');
  });

  it('answers a 409 whose body.code survives throwIfNotOk', async () => {
    const stub = fetchStub();
    stub.on('POST', '/api/libraries/7/delete', jsonResponse({ error: '资料库正忙', code: 'library_busy' }, { status: 409 }));

    const res = await fetch('/api/libraries/7/delete', withLocale({ method: 'POST', headers: csrfHeaders() }));
    const err = await throwIfNotOk(res).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 409, body: { code: 'library_busy' } });
    expect(getApiErrorMessage(err, 'fallback')).toBe('资料库正忙');
  });

  it('keeps a hung request pending until its signal aborts', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/search', hang());
    const controller = new AbortController();
    let settled = false;

    const pending = fetch('/api/search?q=a', withLocale({ signal: controller.signal })).finally(() => { settled = true; });
    // eslint-disable-next-line no-restricted-syntax -- 挂住的请求没有结局可等，让出一轮宏任务看它仍未兑现。
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    controller.abort();
    const err = await pending.catch((e: unknown) => e);
    expect(isCancel(err)).toBe(true);
  });

  it('rejects with the abort reason when the signal is already aborted', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', { ok: true });

    const err = await fetch('/api/x', withLocale({ signal: AbortSignal.abort(new DOMException('timed out', 'TimeoutError')) })).catch((e: unknown) => e);

    expect(err).toMatchObject({ name: 'TimeoutError' });
    expect(stub.requests('GET', '/api/x')).toHaveLength(1);
  });

  it('aborts a slow handler as soon as the signal fires, even if it would answer later', async () => {
    const stub = fetchStub();
    const gate = Promise.withResolvers<Response>();
    stub.on('GET', '/api/x', () => gate.promise);
    const controller = new AbortController();

    const pending = fetch('/api/x', withLocale({ signal: controller.signal }));
    controller.abort();
    gate.resolve(jsonResponse({ late: true }));

    expect(isCancel(await pending.catch((e: unknown) => e))).toBe(true);
  });

  it('lets a handler hold the response until the test releases it', async () => {
    const stub = fetchStub();
    const gate = Promise.withResolvers<Response>();
    stub.on('GET', '/api/x', () => gate.promise);

    const pending = fetch('/api/x', withLocale());
    gate.resolve(jsonResponse({ late: true }));

    expect(await (await pending).json()).toEqual({ late: true });
  });

  it('rejects with whatever a handler throws', async () => {
    const stub = fetchStub();
    const boom = new Error('boom');
    stub.on('GET', '/api/x', () => { throw boom; });

    await expect(fetch('/api/x', withLocale())).rejects.toBe(boom);
  });
});

describe('fetchStub called more than once', () => {
  it('returns the installed stub within a test, so routes from every call answer', async () => {
    const first = fetchStub();
    first.on('GET', '/api/a', { from: 'first' });
    const second = fetchStub();
    second.on('GET', '/api/b', { from: 'second' });

    expect(second).toBe(first);
    expect(await (await fetch('/api/a', withLocale())).json()).toEqual({ from: 'first' });
    expect(await (await fetch('/api/b', withLocale())).json()).toEqual({ from: 'second' });
    expect(first.requests('GET', /^\/api\//)).toHaveLength(2);
  });

  describe('installed in beforeEach', () => {
    let fromHook: FetchStub;
    beforeEach(() => {
      fromHook = fetchStub();
      fromHook.on('GET', '/api/hook', { from: 'hook' });
    });

    it('is the same stub the test body gets', async () => {
      const stub = fetchStub();
      stub.on('GET', '/api/body', { from: 'body' });

      expect(stub).toBe(fromHook);
      expect(await (await fetch('/api/hook', withLocale())).json()).toEqual({ from: 'hook' });
      expect(await (await fetch('/api/body', withLocale())).json()).toEqual({ from: 'body' });
    });
  });

  let earlier: FetchStub | undefined;

  it('registers a route in one test', () => {
    earlier = fetchStub();
    earlier.on('GET', '/api/carry', { carried: true });
  });

  it('starts the next test with a fresh stub and none of those routes', async () => {
    const stub = fetchStub();

    expect(stub).not.toBe(earlier);
    await expect(fetch('/api/carry', withLocale())).rejects.toThrow(/GET \/api\/carry/);
    expect(() => stub.verify()).toThrow(/GET \/api\/carry/);
  });
});

describe('fetchStub lifecycle', () => {
  // 默认检查就是这样让测试变红的：调用处吞掉了 fetch 的失败，测试本身也没断言请求头，
  // 桩在测试结束时仍报出漏带的 CSRF 头。it.fails 只在这条用例确实失败时才通过。
  it.fails('fails the test at the end when a mutating request lacked X-CSRF-Token', async () => {
    const stub = fetchStub();
    stub.on('POST', '/api/x', { ok: true });
    await fetch('/api/x', withLocale({ method: 'POST' })).catch(() => undefined);
  });

  const originalFetch = globalThis.fetch;

  it.fails('fails the test at the end when a request lacked X-App-Locale', async () => {
    const stub = fetchStub();
    stub.on('GET', '/api/x', { ok: true });
    await fetch('/api/x').catch(() => undefined);
  });

  it('replaces the global fetch during the test', () => {
    setCsrfToken('app-token');
    setRequestLocale('en-US');
    const stub = fetchStub();
    expect(globalThis.fetch).toBe(stub.fetch);
    expect(getCsrfToken()).toBe(STUB_CSRF_TOKEN);
    expect(localeHeaders()).toEqual({ 'X-App-Locale': STUB_LOCALE, 'Accept-Language': STUB_LOCALE });
  });

  it('restores fetch, the CSRF token and the locale once the test is over', () => {
    expect(globalThis.fetch).toBe(originalFetch);
    expect(getCsrfToken()).toBe('app-token');
    expect(localeHeaders()).toEqual({ 'X-App-Locale': 'en-US', 'Accept-Language': 'en-US' });
    setCsrfToken('');
    setRequestLocale('');
  });
});
