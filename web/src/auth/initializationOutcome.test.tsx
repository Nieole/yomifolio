/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from './AuthProvider';
import { AuthGate } from './AuthGate';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, type FetchStub } from '../test/fetchStub';

let stub: FetchStub;

beforeEach(() => {
  localStorage.clear();
  stub = fetchStub();
  stub.on('GET', '/api/auth/status', { setup_required: true, authenticated: false });
});
afterEach(cleanup);

async function submit() {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <MemoryRouter><AuthProvider><AuthGate><div>application-ready</div></AuthGate></AuthProvider></MemoryRouter>
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('setup-username')).toBeTruthy());
  for (const [id, value] of [['setup-username', ' Admin '], ['setup-password', 'password1'], ['setup-confirm', 'password1']]) {
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  }
  fireEvent.submit(document.querySelector('form')!);
}

const session = {
  user: { id: 1, username: ' Admin ', role: 'admin', display_name: '', must_change_password: false },
  csrf_token: 'csrf',
};

it('setup preserves the submitted username bytes', async () => {
  stub.on('POST', '/api/auth/setup', { ...session, account_committed: true, warnings: [] });
  await submit();
  await screen.findByText('application-ready');
  const [req] = stub.requests('POST', '/api/auth/setup');
  expect(req.headers.get('Content-Type')).toBe('application/json');
  expect(req.body).toEqual(expect.objectContaining({ username: ' Admin ', password: 'password1' }));
});

it('a committed account with failed session leads to login instead of another setup', async () => {
  stub.on('POST', '/api/auth/setup', jsonResponse({ code: 'admin_created_without_session', error: '管理员已创建，但没能自动登录；请用刚设的用户名和密码登录。', account_committed: true, warnings: [] }, { status: 500 }));
  stub.on('POST', '/api/auth/login', session);
  await submit();
  await waitFor(() => expect(document.getElementById('login-username')).toBeTruthy());
  expect(document.getElementById('setup-username')).toBeNull();
  fireEvent.change(document.getElementById('login-username')!, { target: { value: ' Admin ' } });
  fireEvent.change(document.getElementById('login-password')!, { target: { value: 'password1' } });
  fireEvent.submit(document.querySelector('form')!);
  await screen.findByText('application-ready');
  expect(stub.requests('POST', '/api/auth/login').map((req) => req.body)).toEqual([expect.objectContaining({ username: ' Admin ' })]);
});

it('a setup failure without a committed account stays on setup', async () => {
  stub.on('POST', '/api/auth/setup', jsonResponse({ code: 'username_taken', error: 'username taken' }, { status: 409 }));
  await submit();
  expect(await screen.findByText('username taken')).toBeTruthy();
  expect(document.getElementById('setup-username')).toBeTruthy();
  expect(document.getElementById('login-username')).toBeNull();
});

it('successful setup keeps legacy-claim warnings visible after entering the app', async () => {
  stub.on('POST', '/api/auth/setup', { ...session, account_committed: true, warnings: ['reading_progress'] });
  await submit();
  await screen.findByText('application-ready');
  expect((await screen.findByRole('alert')).textContent).toContain('历史数据');
});

it('committed password with failed replacement session returns to login and preserves offline ownership', async () => {
  localStorage.setItem('manga-manager:offline-owner', '1');
  localStorage.setItem('manga-manager:offline-books', '{"42":{"bookId":"42"}}');
  stub.on('GET', '/api/auth/status', { setup_required: false, authenticated: true, ...session, user: { ...session.user, must_change_password: true } });
  stub.on('POST', '/api/auth/change-password', jsonResponse({ code: 'password_changed_without_session', error: '密码已修改，但没能自动重新登录；请用新密码登录。', password_committed: true, login_required: true }, { status: 500 }));
  stub.on('POST', '/api/auth/login', session);
  render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><MemoryRouter><AuthProvider><AuthGate><div>application-ready</div></AuthGate></AuthProvider></MemoryRouter></LocaleProvider>);
  await waitFor(() => expect(document.getElementById('fc-current')).toBeTruthy());
  for (const [id, value] of [['fc-current', 'password1'], ['fc-new', 'password2'], ['fc-confirm', 'password2']]) fireEvent.change(document.getElementById(id)!, { target: { value } });
  fireEvent.submit(document.querySelector('form')!);
  await waitFor(() => expect(document.getElementById('login-username')).toBeTruthy());
  expect(stub.requests('POST', '/api/auth/change-password').map((req) => req.body)).toEqual([{ current_password: 'password1', new_password: 'password2' }]);
  expect((await screen.findByRole('alert')).textContent).toContain('新密码');
  expect(localStorage.getItem('manga-manager:offline-owner')).toBe('1');
  expect(localStorage.getItem('manga-manager:offline-books')).toContain('42');
  fireEvent.change(document.getElementById('login-username')!, { target: { value: ' Admin ' } });
  fireEvent.change(document.getElementById('login-password')!, { target: { value: 'password2' } });
  fireEvent.submit(document.querySelector('form')!);
  await screen.findByText('application-ready');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('a password change rejected before committing stays on the change form', async () => {
  stub.on('GET', '/api/auth/status', { setup_required: false, authenticated: true, ...session, user: { ...session.user, must_change_password: true } });
  stub.on('POST', '/api/auth/change-password', jsonResponse({ code: 'password_incorrect', error: 'current password is wrong' }, { status: 400 }));
  render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><MemoryRouter><AuthProvider><AuthGate><div>application-ready</div></AuthGate></AuthProvider></MemoryRouter></LocaleProvider>);
  await waitFor(() => expect(document.getElementById('fc-current')).toBeTruthy());
  for (const [id, value] of [['fc-current', 'wrong'], ['fc-new', 'password2'], ['fc-confirm', 'password2']]) fireEvent.change(document.getElementById(id)!, { target: { value } });
  fireEvent.submit(document.querySelector('form')!);
  expect(await screen.findByText('current password is wrong')).toBeTruthy();
  expect(document.getElementById('fc-current')).toBeTruthy();
  expect(document.getElementById('login-username')).toBeNull();
});
