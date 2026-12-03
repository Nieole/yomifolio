/**
 * @vitest-environment jsdom
 *
 * 守 fetch 请求的会话过期兜底：任意请求答 401 就回到未登录、清掉 CSRF 令牌；漏了它，会话过期后
 * 各页只会弹「加载失败」，直到下一次状态探测。登录（密码错）与状态探测自己的 401 不能触发它。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';

import { csrfHeaders, localeHeaders, throwIfNotOk } from '../api/http';
import { fetchStub, jsonResponse, type FetchStub } from '../test/fetchStub';
import { getCsrfToken } from '../utils/apiAuth';
import { AuthProvider, useAuth } from './AuthProvider';

const AUTHENTICATED = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf-a',
  user: { id: 1, username: 'a', role: 'regular', display_name: 'A', must_change_password: false },
};

const UNAUTHORIZED = jsonResponse({ error: 'unauthorized' }, { status: 401 });

// 状态探测：挂载时那一次答「已登录」，之后再问（用例自己发的那个请求）答 401。
function answerStatusOnce(stub: FetchStub) {
  let answered = false;
  stub.on('GET', '/api/auth/status', () => {
    if (answered) return UNAUTHORIZED;
    answered = true;
    return AUTHENTICATED;
  });
}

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

afterEach(() => {
  cleanup();
});

it.each([
  { name: 'any request', method: 'GET', path: '/api/books/1/progress', user: 'anonymous', token: '' },
  { name: 'logout', method: 'POST', path: '/api/auth/logout', user: 'anonymous', token: '' },
  { name: 'the status probe itself', method: 'GET', path: '/api/auth/status', user: 'a', token: 'csrf-a' },
  { name: 'login (wrong password)', method: 'POST', path: '/api/auth/login', user: 'a', token: 'csrf-a' },
])('a 401 from $name leaves the user as "$user"', async ({ method, path, user, token }) => {
  const stub = fetchStub();
  stub.on(method, path, UNAUTHORIZED);
  answerStatusOnce(stub);
  render(<AuthProvider><Probe method={method} path={path} /></AuthProvider>);
  await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('a'));

  fireEvent.click(screen.getByText('send'));
  await waitFor(() => expect(screen.getByTestId('request').textContent).toBe('failed'));

  expect(screen.getByTestId('user').textContent).toBe(user);
  expect(getCsrfToken()).toBe(token);
});

function ChangePasswordProbe() {
  const { user, loading, changePassword } = useAuth();
  const [request, setRequest] = useState('idle');
  const send = () => {
    changePassword('old', 'new-password').catch((error: Error) => setRequest(error.message));
  };
  return (
    <div>
      <span data-testid="user">{loading ? 'loading' : user ? user.username : 'anonymous'}</span>
      <span data-testid="request">{request}</span>
      <button type="button" onClick={send}>change</button>
    </div>
  );
}

it('a 401 to the provider\'s own password change signs the user out', async () => {
  const stub = fetchStub();
  answerStatusOnce(stub);
  stub.on('POST', '/api/auth/change-password', UNAUTHORIZED);
  render(<AuthProvider><ChangePasswordProbe /></AuthProvider>);
  await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('a'));

  fireEvent.click(screen.getByText('change'));
  await waitFor(() => expect(screen.getByTestId('request').textContent).toBe('unauthorized'));

  expect(screen.getByTestId('user').textContent).toBe('anonymous');
  expect(getCsrfToken()).toBe('');
});

it('stops listening once the provider unmounts', async () => {
  const stub = fetchStub();
  stub.on('GET', '/api/x', UNAUTHORIZED);
  answerStatusOnce(stub);
  const { unmount } = render(<AuthProvider><Probe method="GET" path="/api/x" /></AuthProvider>);
  await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('a'));
  unmount();

  const res = await fetch('/api/x', { headers: localeHeaders() });
  await throwIfNotOk(res).catch(() => undefined);

  expect(getCsrfToken()).toBe('csrf-a');
});
