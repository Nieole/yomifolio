/**
 * @vitest-environment jsdom
 *
 * 守新建合集弹窗对后端 409（重名）的交代：弹出后端按界面语言给的说明、弹窗保持打开好让用户改名。
 * 没有这一条，请求失败后界面毫无反应，用户只会反复点「创建」。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';

import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { collectionView, franchiseState } from '../../test/fixtures';
import { refusal } from '../../test/libraryFixtures';
import Collections from './index';

const NAME_TAKEN = '已有同名的合集，请换一个名字。';

const ADMIN_STATUS = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf',
  user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
};

// stubPage 桩好页面首屏要的请求；新建那一下的应答由用例自己注册。
function stubPage(): FetchStub {
  return fetchStub()
    .on('GET', '/api/auth/status', ADMIN_STATUS)
    .on('GET', '/api/collection-views', [collectionView(3, { name: '科幻' })])
    .on('GET', '/api/franchise-state', franchiseState());
}

async function renderPage() {
  render(
    <BrowserRouter>
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
        <ToastProvider>
          <AuthProvider>
            <Collections />
          </AuthProvider>
        </ToastProvider>
      </LocaleProvider>
    </BrowserRouter>,
  );
  await screen.findByText('科幻');
}

async function openCreateModal(name: string) {
  fireEvent.click(await screen.findByText(zhCN['collections.create']));
  const input = await screen.findByPlaceholderText(zhCN['collections.namePlaceholder']);
  fireEvent.change(input, { target: { value: name } });
  fireEvent.click(screen.getByText(zhCN['common.create']));
}

describe('新建合集撞名', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('后端 409 时提示后端给的重名说明且弹窗不关', async () => {
    const stub = stubPage().on('POST', '/api/collections/', jsonResponse(refusal('collection_name_taken', NAME_TAKEN), { status: 409 }));
    await renderPage();
    await openCreateModal(' 科幻 ');

    await waitFor(() => expect(stub.requests('POST', '/api/collections/')).toHaveLength(1));
    expect(stub.requests('POST', '/api/collections/')[0].body).toEqual({ name: ' 科幻 ', description: '' });
    expect(await screen.findByText(NAME_TAKEN)).toBeTruthy();
    // 弹窗留在原地，名字也还在输入框里——改一个字就能重试。
    expect(screen.getByPlaceholderText(zhCN['collections.namePlaceholder'])).toBeTruthy();
  });

  it('反向判据：建号成功时不提示重名并关掉弹窗', async () => {
    stubPage().on('POST', '/api/collections/', jsonResponse({ id: 9, name: '奇幻' }, { status: 201 }));
    await renderPage();
    await openCreateModal('奇幻');

    await waitFor(() => expect(screen.queryByPlaceholderText(zhCN['collections.namePlaceholder'])).toBeNull());
    expect(screen.queryByText(NAME_TAKEN)).toBeNull();
  });
});
