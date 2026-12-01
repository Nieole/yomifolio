/**
 * 守存储失败的识别：后端用存储故障拒绝（code 加 StorageFailure 详情）说清是哪块盘、哪个文件读不到，
 * 失败的请求里要把它认出来；认漏了，用户只看到笼统的「加载失败」，不知道该去插回哪块盘。
 */

import { describe, expect, it } from 'vitest';
import { HttpError } from './http';
import { storageFailureFromError, storageFailureMessageFromError } from './storageFailure';

const offline = {
  code: 'storage_offline',
  error: '这本书所在的存储现在读不到。',
  library_id: 3,
  library_name: 'dmzj',
  library_path: 'G:\\dmzj',
  path: 'G:\\dmzj\\S\\v01.zip',
};

describe('storageFailureFromError', () => {
  it.each([
    { name: 'HttpError with a storage failure refusal', error: new HttpError(503, offline), expected: offline },
    { name: 'HttpError with another refusal code', error: new HttpError(503, { code: 'library_unavailable', error: 'x' }), expected: null },
    { name: 'HttpError with the retired reason field only', error: new HttpError(503, { error: 'x', reason: 'storage_offline' }), expected: null },
    { name: 'HttpError with a plain error body', error: new HttpError(500, { error: 'boom' }), expected: null },
    { name: 'HttpError with a text body', error: new HttpError(502, 'Bad Gateway'), expected: null },
    { name: 'HttpError with a null body', error: new HttpError(500, null), expected: null },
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

  it('says which file is gone for a missing file', () => {
    const missing = { ...offline, code: 'file_missing' };
    expect(storageFailureMessageFromError(new HttpError(404, missing), t))
      .toBe('storage.error.fileMissing {"path":"G:\\\\dmzj\\\\S\\\\v01.zip"}');
  });

  it('returns null for a network failure so the caller keeps its own message', () => {
    expect(storageFailureMessageFromError(new TypeError('Failed to fetch'), t)).toBeNull();
  });
});
