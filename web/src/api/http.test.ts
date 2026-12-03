import { afterEach, describe, expect, it, vi } from 'vitest';
import { setCsrfToken } from '../utils/apiAuth';
import { csrfHeaders, errorBody, errorCode, getApiErrorMessage, HttpError, isAbortFailure, isCancel, localeHeaders, onUnauthorized, query, REQUEST_TIMEOUT_MS, setRequestLocale, throwIfNotOk } from './http';

afterEach(() => {
  setCsrfToken('');
  setRequestLocale('');
});

describe('csrfHeaders', () => {
  it.each([
    { token: 'tok-42', expected: { 'X-CSRF-Token': 'tok-42' } },
    { token: '  trimmed  ', expected: { 'X-CSRF-Token': 'trimmed' } },
    { token: '', expected: {} },
    { token: '   ', expected: {} },
    { token: null, expected: {} },
    { token: undefined, expected: {} },
  ])('token $token → $expected', ({ token, expected }) => {
    setCsrfToken(token);
    expect(csrfHeaders()).toEqual(expected);
  });
});

describe('localeHeaders', () => {
  it.each([
    { name: 'no locale set yet', calls: [], expected: {} },
    { name: 'zh-CN', calls: ['zh-CN'], expected: { 'X-App-Locale': 'zh-CN', 'Accept-Language': 'zh-CN' } },
    { name: 'switched to en-US', calls: ['zh-CN', 'en-US'], expected: { 'X-App-Locale': 'en-US', 'Accept-Language': 'en-US' } },
    { name: 'surrounding whitespace', calls: [' en-US '], expected: { 'X-App-Locale': 'en-US', 'Accept-Language': 'en-US' } },
    { name: 'cleared with an empty string', calls: ['zh-CN', ''], expected: {} },
    { name: 'cleared with null', calls: ['zh-CN', null], expected: {} },
  ])('$name → $expected', ({ calls, expected }) => {
    for (const locale of calls) setRequestLocale(locale);
    expect(localeHeaders()).toEqual(expected);
  });
});

describe('throwIfNotOk', () => {
  it.each([200, 201, 299])('resolves for status %i', async (status) => {
    await expect(throwIfNotOk(new Response('{}', { status }))).resolves.toBeUndefined();
  });

  it.each([
    {
      name: 'JSON body',
      response: () => new Response('{"error":"冲突","code":"library_busy"}', { status: 409, headers: { 'Content-Type': 'application/json' } }),
      status: 409,
      body: { error: '冲突', code: 'library_busy' },
    },
    {
      name: 'JSON body without a JSON content type',
      response: () => new Response('{"error":"bad"}', { status: 422 }),
      status: 422,
      body: { error: 'bad' },
    },
    {
      name: 'text body',
      response: () => new Response('502 Bad Gateway', { status: 502, headers: { 'Content-Type': 'text/plain' } }),
      status: 502,
      body: '502 Bad Gateway',
    },
    {
      name: 'empty body',
      response: () => new Response(null, { status: 500 }),
      status: 500,
      body: '',
    },
  ])('throws HttpError with the $name', async ({ response, status, body }) => {
    const error = await throwIfNotOk(response()).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ status, body });
  });
});

// 真实 fetch 的 Response 带着请求地址；自己造的 Response 没有，这里补上。
function responseAt(url: string, status: number): Response {
  return Object.defineProperty(new Response('{"error":"unauthorized"}', { status }), 'url', { value: url });
}

describe('throwIfNotOk with onUnauthorized', () => {
  it.each([
    { name: 'any API 401', url: 'http://localhost/api/books/1/progress', status: 401, notified: true },
    { name: 'logout 401', url: 'http://localhost/api/auth/logout', status: 401, notified: true },
    { name: 'a 401 without a URL', url: '', status: 401, notified: true },
    { name: 'status probe 401', url: 'http://localhost/api/auth/status', status: 401, notified: false },
    { name: 'login 401 (wrong password)', url: 'http://localhost/api/auth/login', status: 401, notified: false },
    { name: '403', url: 'http://localhost/api/system/tasks', status: 403, notified: false },
    { name: '500', url: 'http://localhost/api/series', status: 500, notified: false },
  ])('$name → notified: $notified, still throws HttpError', async ({ url, status, notified }) => {
    const listener = vi.fn();
    const off = onUnauthorized(listener);
    try {
      const error = await throwIfNotOk(responseAt(url, status)).catch((err: unknown) => err);
      expect(error).toBeInstanceOf(HttpError);
      expect(error).toMatchObject({ status });
      expect(listener).toHaveBeenCalledTimes(notified ? 1 : 0);
    } finally {
      off();
    }
  });

  it('does not notify for a 2xx response', async () => {
    const listener = vi.fn();
    const off = onUnauthorized(listener);
    await throwIfNotOk(responseAt('http://localhost/api/x', 200));
    off();
    expect(listener).not.toHaveBeenCalled();
  });

  it('notifies every registered listener, and stops notifying one that unregistered', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = onUnauthorized(first);
    const offSecond = onUnauthorized(second);

    await throwIfNotOk(responseAt('http://localhost/api/x', 401)).catch(() => undefined);
    offFirst();
    await throwIfNotOk(responseAt('http://localhost/api/x', 401)).catch(() => undefined);
    offSecond();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });
});

describe('isCancel', () => {
  const aborted = new AbortController();
  aborted.abort();

  it.each([
    { name: 'AbortError DOMException', error: new DOMException('aborted', 'AbortError'), expected: true },
    { name: 'default reason of an aborted controller', error: aborted.signal.reason, expected: true },
    // jsdom 的 AbortSignal 抛的是另一个 realm 的 DOMException，instanceof 认不出，只能看 name。
    { name: 'AbortError from another realm', error: { name: 'AbortError', message: 'aborted' }, expected: true },
    { name: 'TimeoutError', error: new DOMException('timed out', 'TimeoutError'), expected: false },
    { name: 'TypeError', error: new TypeError('Failed to fetch'), expected: false },
    { name: 'HttpError', error: new HttpError(500, ''), expected: false },
    { name: 'string', error: 'AbortError', expected: false },
    { name: 'null', error: null, expected: false },
    { name: 'undefined', error: undefined, expected: false },
  ])('$name → $expected', ({ error, expected }) => {
    expect(isCancel(error)).toBe(expected);
  });
});

describe('isAbortFailure', () => {
  it.each([
    { name: 'AbortError DOMException', error: new DOMException('aborted', 'AbortError'), expected: true },
    { name: 'TimeoutError DOMException', error: new DOMException('timed out', 'TimeoutError'), expected: true },
    { name: 'TimeoutError from another realm', error: { name: 'TimeoutError', message: 'timed out' }, expected: true },
    { name: 'TypeError', error: new TypeError('Failed to fetch'), expected: false },
    { name: 'HttpError', error: new HttpError(500, ''), expected: false },
    { name: 'string', error: 'TimeoutError', expected: false },
    { name: 'null', error: null, expected: false },
  ])('$name → $expected', ({ error, expected }) => {
    expect(isAbortFailure(error)).toBe(expected);
  });
});

describe('query', () => {
  it.each([
    { name: 'empty params', params: {}, expected: '' },
    { name: 'only empty values', params: { a: undefined, b: null }, expected: '' },
    { name: 'drops undefined and null, keeps order', params: { page: 2, q: undefined, size: 50, tag: null }, expected: '?page=2&size=50' },
    { name: 'keeps empty string, zero and false', params: { q: '', offset: 0, unread: false }, expected: '?q=&offset=0&unread=false' },
    { name: 'boolean true', params: { force: true }, expected: '?force=true' },
    { name: 'encodes reserved characters', params: { q: 'a&b=c #1', path: '/漫画/One Piece' }, expected: '?q=a%26b%3Dc+%231&path=%2F%E6%BC%AB%E7%94%BB%2FOne+Piece' },
  ])('$name', ({ params, expected }) => {
    expect(query(params)).toBe(expected);
  });

  it('round-trips through URLSearchParams', () => {
    const search = new URL(`http://host/api/series${query({ q: '海贼王 & One Piece', library_id: 7 })}`).searchParams;
    expect(search.get('q')).toBe('海贼王 & One Piece');
    expect(search.get('library_id')).toBe('7');
  });

  it('accepts an interface-typed params object', () => {
    interface SeriesQuery { q?: string; page: number }
    const params: SeriesQuery = { page: 1 };
    expect(query(params)).toBe('?page=1');
  });
});

describe('REQUEST_TIMEOUT_MS', () => {
  it('is 30 seconds', () => {
    expect(REQUEST_TIMEOUT_MS).toBe(30_000);
  });
});

describe('getApiErrorMessage', () => {
  it.each([
    { name: 'HttpError with an error field', error: new HttpError(404, { error: 'Book not found' }), expected: 'Book not found' },
    { name: 'HttpError with an empty error field', error: new HttpError(500, { error: '' }), expected: 'fallback' },
    { name: 'HttpError without an error field', error: new HttpError(409, { code: 'library_busy' }), expected: 'fallback' },
    { name: 'HttpError with a non-string error field', error: new HttpError(500, { error: { detail: 'x' } }), expected: 'fallback' },
    { name: 'HttpError with a text body', error: new HttpError(502, '502 Bad Gateway'), expected: 'fallback' },
    { name: 'HttpError with a null body', error: new HttpError(500, null), expected: 'fallback' },
    { name: 'TypeError (network down)', error: new TypeError('Failed to fetch'), expected: 'fallback' },
    { name: 'TimeoutError', error: new DOMException('signal timed out', 'TimeoutError'), expected: 'fallback' },
    { name: 'AbortError', error: new DOMException('This operation was aborted', 'AbortError'), expected: 'fallback' },
    { name: 'plain Error', error: new Error('boom'), expected: 'boom' },
    { name: 'Error with an empty message', error: new Error(''), expected: 'fallback' },
    { name: 'string', error: 'some string', expected: 'fallback' },
    { name: 'bare object', error: { foo: 1 }, expected: 'fallback' },
    { name: 'null', error: null, expected: 'fallback' },
    { name: 'undefined', error: undefined, expected: 'fallback' },
  ])('$name → $expected', ({ error, expected }) => {
    expect(getApiErrorMessage(error, 'fallback')).toBe(expected);
  });
});

describe('errorCode', () => {
  it.each([
    { name: 'HttpError with a string code', error: new HttpError(409, { error: '资料库正忙', code: 'library_busy' }), expected: 'library_busy' },
    { name: 'HttpError with an empty code', error: new HttpError(409, { code: '' }), expected: '' },
    { name: 'HttpError without a code', error: new HttpError(409, { error: 'busy' }), expected: undefined },
    { name: 'HttpError with a non-string code', error: new HttpError(409, { code: 7 }), expected: undefined },
    { name: 'HttpError with an array body', error: new HttpError(400, ['code']), expected: undefined },
    { name: 'HttpError with a text body', error: new HttpError(502, '502 Bad Gateway'), expected: undefined },
    { name: 'HttpError with a null body', error: new HttpError(500, null), expected: undefined },
    { name: 'TypeError (network down)', error: new TypeError('Failed to fetch'), expected: undefined },
    { name: 'plain Error', error: new Error('boom'), expected: undefined },
    { name: 'bare object with a code', error: { body: { code: 'library_busy' } }, expected: undefined },
    { name: 'undefined', error: undefined, expected: undefined },
  ])('$name → $expected', ({ error, expected }) => {
    expect(errorCode(error)).toBe(expected);
  });
});

describe('errorBody', () => {
  const body = { code: 'relocation_required', validation: { issues: [] } };
  const list = ['x'];
  it.each([
    { name: 'HttpError with an object body', error: new HttpError(422, body), expected: body },
    { name: 'HttpError with an array body', error: new HttpError(400, list), expected: list },
    { name: 'HttpError with a text body', error: new HttpError(502, '502 Bad Gateway'), expected: undefined },
    { name: 'HttpError with a number body', error: new HttpError(500, 42), expected: undefined },
    { name: 'HttpError with a null body', error: new HttpError(500, null), expected: undefined },
    { name: 'TimeoutError', error: new DOMException('signal timed out', 'TimeoutError'), expected: undefined },
    { name: 'bare object with a body', error: { body }, expected: undefined },
    { name: 'null', error: null, expected: undefined },
  ])('$name → $expected', ({ error, expected }) => {
    expect(errorBody(error)).toBe(expected);
  });
});
