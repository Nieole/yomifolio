/**
 * @vitest-environment jsdom
 *
 * 守合集页写操作失败时的交代：删除合集、移除成员、改智能书架与删智能书架被拒时，弹出后端按界面语言
 * 给的说明，界面不当作已经成功；服务端出了意料之外的错（没有说明）时，说的是哪项操作失败。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';

import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { collectionSeriesItem, collectionView, franchiseState, smartCollectionPage, smartCollectionView, smartFilter } from '../../test/fixtures';
import { refusal } from '../../test/libraryFixtures';
import Collections from './index';

const MANUAL = collectionView(3, { name: '手工精选', series_count: 1 });
const SHELF = smartFilter(7, { name: '高分未读' });

const ADMIN_STATUS = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf',
  user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
};

function stubPage(): FetchStub {
  return fetchStub()
    .on('GET', '/api/auth/status', ADMIN_STATUS)
    .on('GET', '/api/collection-views', [MANUAL, smartCollectionView(SHELF)])
    .on('GET', '/api/franchise-state', franchiseState())
    .on('GET', '/api/collections/3/series', [collectionSeriesItem(201, { series_name: '手工系列 甲' })])
    .on('GET', '/api/collection-views/smart/7/series', smartCollectionPage(SHELF, []));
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
  await screen.findByText('手工精选');
}

function listRow(name: string): HTMLElement {
  const row = screen.getAllByText(name).map((node) => node.closest('div.group')).find((node): node is HTMLElement => node !== null);
  if (!row) throw new Error(`左栏找不到 ${name}`);
  return row;
}

async function confirmDelete(name: string) {
  fireEvent.click(within(listRow(name)).getByRole('button', { name: zhCN['common.delete'] }));
  fireEvent.click(await screen.findByText(zhCN['collections.confirmDelete']));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('合集页写操作失败', () => {
  it('删除合集被拒时提示后端的说明，合集还在左栏', async () => {
    const said = '作品群由系列关系推导而来，不能手动修改。';
    const stub = stubPage().on('DELETE', '/api/collections/3', jsonResponse(refusal('collection_read_only', said), { status: 403 }));
    await renderPage();
    await confirmDelete('手工精选');

    expect(await screen.findByText(said)).toBeTruthy();
    expect(stub.requests('DELETE', '/api/collections/3')).toHaveLength(1);
    expect(listRow('手工精选')).toBeTruthy();
  });

  it('删除合集遇到意料之外的错时说删除合集失败', async () => {
    stubPage().on('DELETE', '/api/collections/3', jsonResponse(refusal('internal'), { status: 500 }));
    await renderPage();
    await confirmDelete('手工精选');

    expect(await screen.findByText(zhCN['collections.deleteFailed'])).toBeTruthy();
  });

  it('移除成员被拒时提示后端的说明，成员还在', async () => {
    const said = '这个系列已不在这个合集里。';
    stubPage().on('DELETE', '/api/collections/3/series/201', jsonResponse(refusal('collection_member_not_found', said), { status: 404 }));
    await renderPage();
    fireEvent.click(within(listRow('手工精选')).getByText('手工精选'));
    fireEvent.click(await screen.findByRole('button', { name: zhCN['common.remove'] }));

    expect(await screen.findByText(said)).toBeTruthy();
    expect(screen.getByText('手工系列 甲')).toBeTruthy();
  });

  it('改智能书架被拒时提示后端的说明，编辑弹窗不关', async () => {
    const said = '智能书架的条件不对。';
    const stub = stubPage().on('PUT', '/api/smart-filters/7', jsonResponse(refusal('smart_filter_invalid', said), { status: 400 }));
    await renderPage();
    fireEvent.click(within(listRow('高分未读')).getByText('高分未读'));
    fireEvent.click(await screen.findByTitle(zhCN['common.edit']));
    fireEvent.click(await screen.findByText(zhCN['collections.editSubmit']));

    expect(await screen.findByText(said)).toBeTruthy();
    expect(stub.requests('PUT', '/api/smart-filters/7')).toHaveLength(1);
    expect(screen.getByText(zhCN['collections.editSubmit'])).toBeTruthy();
  });

  it('删智能书架被拒时提示后端的说明，书架还在左栏', async () => {
    const said = '智能书架不存在，可能已被删除。';
    stubPage().on('DELETE', '/api/smart-filters/7', jsonResponse(refusal('smart_filter_not_found', said), { status: 404 }));
    await renderPage();
    await confirmDelete('高分未读');

    expect(await screen.findByText(said)).toBeTruthy();
    await waitFor(() => expect(listRow('高分未读')).toBeTruthy());
  });
});
