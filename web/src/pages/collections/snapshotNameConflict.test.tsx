/**
 * @vitest-environment jsdom
 *
 * 守智能书架固化弹窗对后端 409（重名）的交代：弹出后端按界面语言给的说明、弹窗保持打开好让用户改名。
 * 没有这一条，请求失败后界面毫无反应，用户只会反复点「创建快照」。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';

import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { franchiseState, seriesListItem, smartCollectionPage, smartCollectionView, smartFilter, snapshotPreview } from '../../test/fixtures';
import { refusal } from '../../test/libraryFixtures';
import Collections from './index';

const SHELF = smartFilter(7, { name: '高分未读' });
const SMART_ITEM = seriesListItem(1001, { name: '智能系列 1' });
const NAME_TAKEN = '已有同名的合集，请换一个名字。';

const ADMIN_STATUS = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf',
  user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
};

let stub: FetchStub;

function mockApi() {
  stub = fetchStub()
    .on('GET', '/api/auth/status', ADMIN_STATUS)
    .on('GET', '/api/collection-views', [smartCollectionView(SHELF, { series_count: 1 })])
    .on('GET', '/api/franchise-state', franchiseState())
    .on('GET', '/api/collection-views/smart/7/series', smartCollectionPage(SHELF, [SMART_ITEM]))
    .on('GET', '/api/collection-views/smart/7/snapshot-preview', snapshotPreview(SHELF, [SMART_ITEM], { preview_limit: 8 }));
}

function renderPage() {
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
}

// openSnapshotModal 选中智能书架、打开固化弹窗，并等到预览到齐（提交按钮在预览加载期间是禁用的）。
async function openSnapshotModal() {
  fireEvent.click(await screen.findByText('高分未读'));
  fireEvent.click(await screen.findByTitle(zhCN['collections.snapshot']));
  const submit = await screen.findByText(zhCN['collections.snapshotSubmit']);
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  return submit;
}

describe('智能书架固化撞名', () => {
  beforeEach(() => {
    mockApi();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('后端 409 时提示后端给的重名说明且弹窗不关', async () => {
    stub.on('POST', '/api/collection-views/smart/7/snapshot', jsonResponse(refusal('collection_name_taken', NAME_TAKEN), { status: 409 }));
    renderPage();
    fireEvent.click(await openSnapshotModal());

    await waitFor(() => expect(stub.requests('POST', '/api/collection-views/smart/7/snapshot')).toHaveLength(1));
    expect(stub.requests('POST', '/api/collection-views/smart/7/snapshot')[0].body).toEqual({ name: '高分未读', description: '' });
    // 预览带着弹窗里的名字与描述去问，后端据此判重名、算条数。预览有防抖，可能晚于提交才发出。
    await waitFor(() => expect(stub.requests('GET', '/api/collection-views/smart/7/snapshot-preview').map((req) => Object.fromEntries(req.query)))
      .toContainEqual({ name: '高分未读', description: '', preview_limit: '8' }));
    expect(await screen.findByText(NAME_TAKEN)).toBeTruthy();
    // 弹窗留在原地，名字也还在输入框里——改一个字就能重试。
    expect(screen.getByText(zhCN['collections.snapshotSubmit'])).toBeTruthy();
  });

  it('反向判据：固化成功时不提示重名并关掉弹窗', async () => {
    stub.on('POST', '/api/collection-views/smart/7/snapshot', jsonResponse({ id: 9, name: '高分未读', series_count: 1, total: 1, truncated: false }, { status: 201 }));
    renderPage();
    fireEvent.click(await openSnapshotModal());

    await waitFor(() => expect(screen.queryByText(zhCN['collections.snapshotSubmit'])).toBeNull());
    expect(screen.queryByText(NAME_TAKEN)).toBeNull();
  });
});
