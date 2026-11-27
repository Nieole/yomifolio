/**
 * 守存储失败的识别：后端用 StorageFailureResponse 说清是哪块盘、哪个文件读不到，无论这次失败来自
 * fetch 还是 axios 都要认出来；认漏了，用户只看到笼统的「加载失败」，不知道该去插回哪块盘。
 */

import { describe, expect, it } from 'vitest';
import { HttpError } from './http';
import { storageFailureFromError, storageFailureMessageFromError } from './storageFailure';

const offline = {
  error: 'Library "dmzj" (G:\\dmzj) is unreachable',
  reason: 'storage_offline',
  library_id: 3,
  library_name: 'dmzj',
  library_path: 'G:\\dmzj',
};

describe('storageFailureFromError', () => {
  it.each([
    { name: 'HttpError with a storage failure body', error: new HttpError(503, offline), expected: offline },
    { name: 'HttpError with an unknown reason', error: new HttpError(503, { error: 'x', reason: 'cosmic_rays' }), expected: null },
    { name: 'HttpError with a plain error body', error: new HttpError(500, { error: 'boom' }), expected: null },
    { name: 'HttpError with a text body', error: new HttpError(502, 'Bad Gateway'), expected: null },
    { name: 'HttpError with a null body', error: new HttpError(500, null), expected: null },
    { name: 'axios error with a storage failure body', error: { isAxiosError: true, response: { status: 503, data: offline } }, expected: offline },
    { name: 'axios error without a response', error: { isAxiosError: true, message: 'Network Error' }, expected: null },
    { name: 'fetch TypeError (network down)', error: new TypeError('Failed to fetch'), expected: null },
    { name: 'TimeoutError', error: new DOMException('signal timed out', 'TimeoutError'), expected: null },
    { name: 'plain Error', error: new Error('boom'), expected: null },
  ])('$name', ({ error, expected }) => {
    expect(storageFailureFromError(error)).toEqual(expected);
  });
});

describe('storageFailureMessageFromError', () => {
  const t = (key: string, params?: Record<string, unknown>) => `${key} ${JSON.stringify(params ?? {})}`;

  it('names the offline library for an HttpError', () => {
    expect(storageFailureMessageFromError(new HttpError(503, offline), t))
      .toBe('storage.error.offline {"name":"dmzj","path":"G:\\\\dmzj"}');
  });

  it('returns null for a network failure so the caller keeps its own message', () => {
    expect(storageFailureMessageFromError(new TypeError('Failed to fetch'), t)).toBeNull();
  });
});
