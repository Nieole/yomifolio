/** @vitest-environment jsdom */
import { beforeEach, afterEach, it, expect } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { STUB_CSRF_TOKEN, fetchStub, jsonResponse, networkError, responseHandled, type FetchStub, type StubReply, type StubRequest } from '../../test/fetchStub';
import { AuthProvider, useAuth } from '../../auth/AuthProvider';
import { SettingsUsersPage } from './SettingsUsersPage';
const row = { id: 1, username: 'original', display_name: '', role: 'admin', must_change_password: false };
// 登录着的是管理员 99：改到 99 就是改了自己的账户。
const SIGNED_IN = { setup_required: false, authenticated: true, csrf_token: STUB_CSRF_TOKEN, user: { ...row, id: 99, username: 'me', created_at: '', updated_at: '' } };
let stub: FetchStub;
// listOnceThenFail answers the first user-list read and fails every later one, so a reload would surface.
function listOnceThenFail(list: object[]): StubReply {
  let served = 0;
  return (req: StubRequest) => (served++ === 0 ? list : networkError()(req));
}
beforeEach(() => {
  stub = fetchStub();
  stub.on('GET', '/api/users', [row]);
  stub.on('GET', '/api/auth/status', SIGNED_IN);
});
afterEach(() => { cleanup(); localStorage.clear(); });
// SignedInAs 读出此刻登录着的用户 id，没有人登录时为空。
function SignedInAs() { return <output data-testid="signed-in">{useAuth().user?.id ?? ''}</output>; }
function page(show = true) {
  return <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><SignedInAs />{show ? <SettingsUsersPage /> : null}</AuthProvider></ToastProvider></LocaleProvider>;
}
function setup() { return render(page()); }

it('creates the exact username entered by the administrator', async () => {
  stub.on('POST', '/api/users', { ...row, id: 2, username: ' New ', role: 'regular' });
  setup();
  await screen.findByText('@original');
  fireEvent.change(screen.getByPlaceholderText('用户名'), { target: { value: ' New ' } });
  fireEvent.change(screen.getByPlaceholderText('初始密码（至少 8 位）'), { target: { value: 'password1' } });
  fireEvent.click(screen.getByText('创建用户'));
  await waitFor(() => expect(stub.requests('POST', '/api/users')).toHaveLength(1));
  expect(stub.requests('POST', '/api/users')[0].body).toEqual({ username: ' New ', password: 'password1', display_name: '', role: 'regular' });
  expect(await screen.findByText(/@ New/)).toBeTruthy();
});

it('uses the authoritative role result without treating a later list failure as a failed write', async () => {
  stub.on('GET', '/api/users', listOnceThenFail([row]));
  stub.on('PATCH', '/api/users/1', { ...row, role: 'regular' });
  setup();
  await screen.findByText('@original');
  fireEvent.change(screen.getByLabelText('角色'), { target: { value: 'regular' } });
  await waitFor(() => expect((screen.getByLabelText('角色') as HTMLSelectElement).value).toBe('regular'));
  expect(stub.requests('PATCH', '/api/users/1')[0].body).toEqual({ display_name: '', role: 'regular' });
});

it('keeps the original role and shows the server explanation when the command reports a conflict', async () => {
  stub.on('PATCH', '/api/users/1', jsonResponse({ error: '不能降级最后一个管理员' }, { status: 403 }));
  setup();
  await screen.findByText('@original');
  fireEvent.change(screen.getByLabelText('角色'), { target: { value: 'regular' } });
  await screen.findByText('不能降级最后一个管理员');
  expect((screen.getByLabelText('角色') as HTMLSelectElement).value).toBe('admin');
});

it('removes a deleted account using the committed result without reloading the list', async () => {
  stub.on('GET', '/api/users', listOnceThenFail([row]));
  stub.on('DELETE', '/api/users/1', {});
  setup();
  await screen.findByText('@original');
  fireEvent.click(screen.getByTitle('删除'));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除', exact: true }));
  await waitFor(() => expect(screen.queryByText('@original')).toBeNull());
  expect(stub.requests('DELETE', '/api/users/1')).toHaveLength(1);
  expect(stub.requests('GET', '/api/users')).toHaveLength(1);
});

it('keeps the authoritative temporary-password state after reset without reloading the user list', async () => {
  stub.on('GET', '/api/users', listOnceThenFail([row]));
  stub.on('POST', '/api/users/1/password', { user: { ...row, must_change_password: true }, password_committed: true });
  setup();
  await screen.findByText('@original');
  fireEvent.click(screen.getByTitle('重置密码'));
  fireEvent.change(screen.getByPlaceholderText('新的初始密码（至少 8 位）'), { target: { value: 'password2' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重置密码', exact: true }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText(/· 待首次登录改密/)).toBeTruthy();
  expect(stub.requests('POST', '/api/users/1/password')[0].body).toEqual({ password: 'password2' });
  expect(stub.requests('GET', '/api/users')).toHaveLength(1);
});

// 改了自己的账户之后重读一遍登录态：读不到时单独提示，写入本身已经成功，登录态也照旧；读到了就不提示。
it.each<[string, StubReply, boolean]>([
  ['fails', networkError(), true],
  ['lands', SIGNED_IN, false],
])('after resetting the current account, a session re-read that %s is reported only when it fails', async (_name, reread, reported) => {
  let statusReads = 0;
  stub.on('GET', '/api/auth/status', (req) => (statusReads++ === 0 ? SIGNED_IN : typeof reread === 'function' ? reread(req) : reread));
  stub.on('GET', '/api/users', [{ ...row, id: 99 }]);
  stub.on('POST', '/api/users/99/password', { user: { ...row, id: 99, must_change_password: true }, password_committed: true });
  setup();
  await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('99'));
  await screen.findByText('@original');
  fireEvent.click(screen.getByTitle('重置密码'));
  fireEvent.change(screen.getByPlaceholderText('新的初始密码（至少 8 位）'), { target: { value: 'password2' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重置密码', exact: true }));

  await waitFor(() => expect(stub.requests('GET', '/api/auth/status')).toHaveLength(2));
  if (reported) {
    expect(await screen.findByText(messages['settingsUsers.refreshAfterSaveFailed'])).toBeTruthy();
  } else {
    await act(async () => { await responseHandled(stub.requests('GET', '/api/auth/status')[1]); });
    expect(screen.queryByText(messages['settingsUsers.refreshAfterSaveFailed'])).toBeNull();
  }
  expect(screen.getByText(/· 待首次登录改密/)).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('signed-in').textContent).toBe('99');
});

it('shows the localized fallback when the account list cannot be reached', async () => {
  stub.on('GET', '/api/users', networkError());
  setup();
  expect(await screen.findByText(messages['settingsUsers.loadFailed'])).toBeTruthy();
});

it('aborts the account list read when the page is left and never reports its late failure', async () => {
  const late = Promise.withResolvers<Response>();
  stub.on('GET', '/api/users', () => late.promise);
  const view = render(page(true));
  await waitFor(() => expect(stub.requests('GET', '/api/users')).toHaveLength(1));

  const [request] = stub.requests('GET', '/api/users');
  view.rerender(page(false));
  await act(async () => {
    late.resolve(jsonResponse({ error: '迟到的失败' }, { status: 500 }));
    await responseHandled(request);
  });

  expect(request.signal?.aborted).toBe(true);
  expect(screen.queryByText('迟到的失败')).toBeNull();
});
