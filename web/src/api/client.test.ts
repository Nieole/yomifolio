import { describe, expect, it } from 'vitest';
import { getApiErrorMessage, isAxiosError, isCancel } from './client';

// axios.isAxiosError only checks `payload.isAxiosError === true`, so a plain object with
// that brand is a faithful stand-in for a real AxiosError without hitting the network.
function axiosErr(shape: Record<string, unknown>) {
  return { isAxiosError: true, ...shape };
}

// 取值规则的完整表在 http.test.ts；这里只守仍从 client 导入的调用处拿到的是同一套规则。
describe('getApiErrorMessage via client', () => {
  it.each([
    { name: 'backend { error } field', error: axiosErr({ response: { data: { error: 'Book not found' } }, message: 'Request failed' }), expected: 'Book not found' },
    { name: 'network error', error: axiosErr({ message: 'Network Error', code: 'ERR_NETWORK' }), expected: '网络错误' },
    { name: 'timeout', error: axiosErr({ message: 'timeout of 30000ms exceeded', code: 'ECONNABORTED' }), expected: '网络错误' },
    { name: 'response without an error field', error: axiosErr({ response: { data: {} }, message: 'Request failed with status code 500' }), expected: '网络错误' },
  ])('$name → $expected', ({ error, expected }) => {
    expect(getApiErrorMessage(error, '网络错误')).toBe(expected);
  });
});

describe('re-exported axios guards', () => {
  it('exposes isAxiosError / isCancel as functions', () => {
    expect(typeof isAxiosError).toBe('function');
    expect(typeof isCancel).toBe('function');
    // sanity: our branded stand-in is recognised, a plain object is not
    expect(isAxiosError({ isAxiosError: true })).toBe(true);
    expect(isAxiosError({})).toBe(false);
  });
});
