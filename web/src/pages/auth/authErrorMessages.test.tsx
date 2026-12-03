/**
 * @vitest-environment jsdom
 *
 * 守鉴权表单的失败提示照全站规则：服务端给了原因就显示原因，没给（断网、超时）就显示本地化的兜底文案，
 * 不出现写死的英文。四个入口共用 AuthProvider 的 setup / login / changePassword，跑真的 provider，
 * 只替掉 HTTP 那一层。
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { UserMenu } from '../../components/layout/UserMenu';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, networkError, type FetchStub, type StubReply } from '../../test/fetchStub';
import ForcePasswordChangePage from './ForcePasswordChangePage';
import LoginPage from './LoginPage';
import SetupPage from './SetupPage';

const GENERIC = '发生错误，请重试。';
const REASON = '服务端给的原因';

const USER = { id: 1, username: 'a', role: 'regular', display_name: 'A', must_change_password: false };
const SIGNED_OUT = { setup_required: false, authenticated: false };
const SETUP_REQUIRED = { setup_required: true, authenticated: false };
const SIGNED_IN = { setup_required: false, authenticated: true, user: USER };
const MUST_CHANGE = { setup_required: false, authenticated: true, user: { ...USER, must_change_password: true } };

let stub: FetchStub;

beforeEach(() => {
  stub = fetchStub();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderWith(ui: ReactNode) {
  return render(
    <MemoryRouter>
      <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
        <ToastProvider>
          <AuthProvider>{ui}</AuthProvider>
        </ToastProvider>
      </LocaleProvider>
    </MemoryRouter>,
  );
}

function type(id: string, value: string) {
  fireEvent.change(document.getElementById(id)!, { target: { value } });
}

interface Surface {
  name: string;
  status: object;
  endpoint: string;
  /** 打开入口、填好合法输入并提交。 */
  submit: () => Promise<void>;
}

const surfaces: Surface[] = [
  {
    name: '登录页',
    status: SIGNED_OUT,
    endpoint: '/api/auth/login',
    submit: async () => {
      renderWith(<LoginPage />);
      type('login-username', 'a');
      type('login-password', 'password1');
      fireEvent.click(screen.getByRole('button', { name: '登录' }));
    },
  },
  {
    name: '建站页',
    status: SETUP_REQUIRED,
    endpoint: '/api/auth/setup',
    submit: async () => {
      renderWith(<SetupPage />);
      type('setup-username', 'admin');
      type('setup-password', 'password1');
      type('setup-confirm', 'password1');
      fireEvent.click(screen.getByRole('button', { name: '创建并登录' }));
    },
  },
  {
    name: '强制改密页',
    status: MUST_CHANGE,
    endpoint: '/api/auth/change-password',
    submit: async () => {
      renderWith(<ForcePasswordChangePage />);
      type('fc-current', 'password0');
      type('fc-new', 'password1');
      type('fc-confirm', 'password1');
      fireEvent.click(screen.getByRole('button', { name: '修改密码并继续' }));
    },
  },
  {
    name: '账户菜单改密',
    status: SIGNED_IN,
    endpoint: '/api/auth/change-password',
    submit: async () => {
      renderWith(<UserMenu />);
      // 菜单要等状态探测给出登录用户才渲染。
      fireEvent.click(await screen.findByRole('button', { name: '账户' }));
      fireEvent.click(screen.getByRole('button', { name: '修改密码' }));
      fireEvent.change(screen.getByPlaceholderText('当前密码'), { target: { value: 'password0' } });
      fireEvent.change(screen.getByPlaceholderText('新密码'), { target: { value: 'password1' } });
      fireEvent.change(screen.getByPlaceholderText('确认密码'), { target: { value: 'password1' } });
      const dialog = screen.getByRole('dialog');
      fireEvent.click(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === '修改密码')!);
    },
  },
];

const replies: { name: string; reply: () => StubReply; shown: string }[] = [
  { name: '断网时显示本地化兜底文案', reply: networkError, shown: GENERIC },
  { name: '服务端给了原因时显示原因', reply: () => jsonResponse({ error: REASON }, { status: 400 }), shown: REASON },
];

describe.each(surfaces)('$name 的失败提示', (surface) => {
  it.each(replies)('$name', async ({ reply, shown }) => {
    stub.on('GET', '/api/auth/status', jsonResponse(surface.status));
    stub.on('POST', surface.endpoint, reply());

    await surface.submit();

    expect(await screen.findByText(shown)).toBeTruthy();
    expect(screen.queryByText(/failed/)).toBeNull();
  });
});
