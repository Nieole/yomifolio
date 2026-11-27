import { afterEach, describe, expect, it } from 'vitest';
import { setCsrfToken } from '../utils/apiAuth';
import { csrfHeaders, getApiErrorMessage, HttpError, isCancel, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from './http';

afterEach(() => setCsrfToken(''));

describe('csrfHeaders', () => {
  it.each([
    { token: 'tok-42', expected: { 'X-CSRF-Token': 'tok-42' } },
    { token: '  trimmed  ', expected: { 'X-CSRF-Token': 'trimmed' } },
    { token: '', expected: {} },
    { token: '   ', expected: {} },
  ])('token $token → $expected', ({ token, expected }) => {
    setCsrfToken(token);
    expect(csrfHeaders()).toEqual(expected);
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

// axios.isAxiosError 只认 isAxiosError === true 这个标记，带标记的 Error 就是 AxiosError 的忠实替身。
function axiosError(message: string, shape: Record<string, unknown> = {}) {
  return Object.assign(new Error(message), { isAxiosError: true, ...shape });
}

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
    { name: 'axios error with an error field', error: axiosError('Request failed with status code 404', { response: { status: 404, data: { error: 'Book not found' } } }), expected: 'Book not found' },
    { name: 'axios error with an empty error field', error: axiosError('Request failed with status code 500', { response: { status: 500, data: { error: '' } } }), expected: 'fallback' },
    { name: 'axios error with a text body', error: axiosError('Request failed with status code 502', { response: { status: 502, data: '<html>' } }), expected: 'fallback' },
    { name: 'axios network error', error: axiosError('Network Error', { code: 'ERR_NETWORK' }), expected: 'fallback' },
    { name: 'axios timeout', error: axiosError('timeout of 30000ms exceeded', { code: 'ECONNABORTED' }), expected: 'fallback' },
    { name: 'axios cancel', error: axiosError('canceled', { code: 'ERR_CANCELED', name: 'CanceledError' }), expected: 'fallback' },
  ])('$name → $expected', ({ error, expected }) => {
    expect(getApiErrorMessage(error, 'fallback')).toBe(expected);
  });
});
