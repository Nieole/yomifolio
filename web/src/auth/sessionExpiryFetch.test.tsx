/**
 * @vitest-environment jsdom
 *
 * 守 fetch 请求的会话过期兜底：任意请求答 401 就回到未登录、清掉 CSRF 令牌；漏了它，会话过期后
 * 各页只会弹「加载失败」，直到下一次状态探测。登录（密码错）与状态探测自己的 401 不能触发它。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { csrfHeaders, localeHeaders, throwIfNotOk } from '../api/http';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { getCsrfToken } from '../utils/apiAuth';
import { AuthProvider, useAuth } from './AuthProvider';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

// 状态探测仍走 apiClient：在这一层答「已登录」，401 走 fetch。
vi.mock('../api/client', () => ({
  apiClient: {
    get: mocks.get,
    post: mocks.post,
    interceptors: { response: { use: () => 1, eject: () => {} } },
  },
  isAxiosError: () => false,
  getApiErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

const AUTHENTICATED = {
  data: {
    setup_required: false,
    authenticated: true,
    csrf_token: 'csrf-a',
    user: { id: 1, username: 'a', role: 'regular', display_name: 'A', must_change_password: false },
  },
};

function Probe({ method, path }: { method: string; path: string }) {
  const { user, loading } = useAuth();
  const [request, setRequest] = useState('idle');
  const send = () => {
    void fetch(path, { method, headers: { ...localeHeaders(), ...csrfHeaders() } })
      .then(throwIfNotOk)
      .catch(() => setRequest('failed'));
  };
  return (
    <div>
      <span data-testid="user">{loading ? 'loading' : user ? user.username : 'anonymous'}</span>
      <span data-testid="request">{request}</span>
      <button type="button" onClick={send}>send</button>
    </div>
  );
}

beforeEach(() => {
  mocks.get.mockResolvedValue(AUTHENTICATED);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it.each([
  { name: 'any request', method: 'GET', path: '/api/books/1/progress', user: 'anonymous', token: '' },
  { name: 'logout', method: 'POST', path: '/api/auth/logout', user: 'anonymous', token: '' },
  { name: 'the status probe itself', method: 'GET', path: '/api/auth/status', user: 'a', token: 'csrf-a' },
  { name: 'login (wrong password)', method: 'POST', path: '/api/auth/login', user: 'a', token: 'csrf-a' },
])('a 401 from $name leaves the user as "$user"', async ({ method, path, user, token }) => {
  const stub = fetchStub();
  stub.on(method, path, jsonResponse({ error: 'unauthorized' }, { status: 401 }));
  render(<AuthProvider><Probe method={method} path={path} /></AuthProvider>);
  await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('a'));

  fireEvent.click(screen.getByText('send'));
  await waitFor(() => expect(screen.getByTestId('request').textContent).toBe('failed'));

  expect(screen.getByTestId('user').textContent).toBe(user);
  expect(getCsrfToken()).toBe(token);
});

it('stops listening once the provider unmounts', async () => {
  const stub = fetchStub();
  stub.on('GET', '/api/x', jsonResponse({ error: 'unauthorized' }, { status: 401 }));
  const { unmount } = render(<AuthProvider><Probe method="GET" path="/api/x" /></AuthProvider>);
  await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('a'));
  unmount();

  const res = await fetch('/api/x', { headers: localeHeaders() });
  await throwIfNotOk(res).catch(() => undefined);

  expect(getCsrfToken()).toBe('csrf-a');
});
