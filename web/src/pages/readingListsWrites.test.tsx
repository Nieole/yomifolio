/**
 * @vitest-environment jsdom
 *
 * 管理员新建、改名、删除阅读清单失败时，页面要说出失败了：服务端给了本地化说明就照它说，没给就用
 * 页面自己的兜底。弹窗留着，输入不丢，用户可以改了再试。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { readingList } from '../test/fixtures';
import { refusal } from '../test/libraryFixtures';
import ReadingLists from './ReadingLists';

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: true }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderPage() {
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>
          <ReadingLists />
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

function stubPage() {
  return fetchStub()
    .on('GET', '/api/reading-lists/', [readingList(1, { name: '清单甲' })])
    .on('GET', '/api/reading-lists/1/items', []);
}

describe('阅读清单的写入失败', () => {
  it('新建失败且服务端没给说明时，用页面的兜底提示，弹窗与输入都留着', async () => {
    stubPage().on('POST', '/api/reading-lists/', jsonResponse(refusal('internal'), { status: 500 }));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: zhCN['readingLists.create'] }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText(zhCN['readingLists.namePlaceholder']), { target: { value: '新清单' } });
    fireEvent.click(within(dialog).getByRole('button', { name: zhCN['common.create'] }));

    expect(await screen.findByText(zhCN['readingLists.toast.createFailed'])).toBeTruthy();
    expect((within(screen.getByRole('dialog')).getByPlaceholderText(zhCN['readingLists.namePlaceholder']) as HTMLInputElement).value).toBe('新清单');
  });

  it('改名时清单已被别人删掉，照服务端的说明提示', async () => {
    stubPage().on('PUT', '/api/reading-lists/1', jsonResponse(refusal('reading_list_not_found', '阅读清单不存在，可能已被删除。'), { status: 404 }));
    renderPage();

    fireEvent.click(await screen.findByTitle(zhCN['common.edit']));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText(zhCN['readingLists.namePlaceholder']), { target: { value: '改过的名字' } });
    fireEvent.click(within(dialog).getByRole('button', { name: zhCN['common.save'] }));

    expect(await screen.findByText('阅读清单不存在，可能已被删除。')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('删除失败时照服务端的说明提示，清单还在', async () => {
    stubPage().on('DELETE', '/api/reading-lists/1', jsonResponse(refusal('admin_required', '仅管理员可执行此操作。'), { status: 403 }));
    renderPage();

    fireEvent.click(await screen.findByTitle(zhCN['common.delete']));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: zhCN['common.delete'] }));

    expect(await screen.findByText('仅管理员可执行此操作。')).toBeTruthy();
    expect(screen.getAllByText('清单甲').length).toBeGreaterThan(0);
  });

  it('清单列表取不到时提示加载失败，而不是显示成一份清单都没有', async () => {
    fetchStub().on('GET', '/api/reading-lists/', jsonResponse(refusal('internal'), { status: 500 }));
    renderPage();

    expect(await screen.findByText(zhCN['readingLists.toast.listFailed'])).toBeTruthy();
  });
});

it('清单加载失败时不显示空态，重试后显示实际清单', async () => {
  let failed = true;
  fetchStub()
    .on('GET', '/api/reading-lists/', () => failed
      ? jsonResponse(refusal('internal'), { status: 503 })
      : [readingList(1, { name: '清单甲' })])
    .on('GET', '/api/reading-lists/1/items', []);
  await act(async () => { renderPage(); });
  const alert = screen.getByRole('alert');
  expect(alert.textContent).toContain(zhCN['readingLists.toast.listFailed']);
  expect(screen.queryByText(zhCN['readingLists.empty'])).toBeNull();
  failed = false;
  await act(async () => { fireEvent.click(within(alert).getByText(zhCN['common.retry'])); });
  expect(screen.getByTitle(zhCN['common.edit'])).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});
