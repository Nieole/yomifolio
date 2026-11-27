/**
 * 守离线放行的判据：只有拿不到响应才算连不上后端。后端答了错误码却被当成离线，会话被拒的用户
 * 就能绕过登录页走进离线路由；断网或超时却没被认出来，离线读者就被挡在登录页外面。
 */

import { describe, expect, it } from 'vitest';
import { HttpError } from '../api/http';
import { isBackendUnreachable } from './offlineAccess';

describe('isBackendUnreachable', () => {
  it.each([
    { name: 'HttpError 401', error: new HttpError(401, { error: 'unauthorized' }), expected: false },
    { name: 'HttpError 500', error: new HttpError(500, ''), expected: false },
    { name: 'fetch TypeError (network down)', error: new TypeError('Failed to fetch'), expected: true },
    { name: 'TimeoutError', error: new DOMException('signal timed out', 'TimeoutError'), expected: true },
    { name: 'AbortError', error: new DOMException('This operation was aborted', 'AbortError'), expected: true },
    { name: 'axios error without a response', error: { isAxiosError: true, message: 'Network Error' }, expected: true },
    { name: 'axios timeout', error: { isAxiosError: true, code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' }, expected: true },
    { name: 'axios error with a response', error: { isAxiosError: true, response: { status: 500 } }, expected: false },
  ])('$name → $expected', ({ error, expected }) => {
    expect(isBackendUnreachable(error)).toBe(expected);
  });
});
