/**
 * @vitest-environment jsdom
 *
 * 守合集页的写在切换选中合集之后：写照样提交，但迟到的答复不改动新选中的合集，也不弹提示；
 * 写声明的失效照发，左栏照样重取。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { PropsWithChildren } from 'react';

import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse, responseHandled, type FetchStub } from '../../test/fetchStub';
import { collectionSeriesItem, collectionView, franchiseState } from '../../test/fixtures';
import { refusal } from '../../test/libraryFixtures';
import Collections from './index';

const FIRST = collectionView(3, { name: '合集甲', series_count: 1 });
const SECOND = collectionView(4, { name: '合集乙', series_count: 1 });
// 两个合集都收了这个系列：甲那边的移除迟到时，最容易误伤到乙的成员。
const SHARED = collectionSeriesItem(201, { series_name: '两边都有的系列' });
const REFUSED = '这个系列已不在这个合集里。';

class FakeEventSource {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

function wrapper({ children }: PropsWithChildren) {
  return (
    <MemoryRouter>
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
        <ToastProvider>
          <AuthProvider>
            <ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider>
          </AuthProvider>
        </ToastProvider>
      </LocaleProvider>
    </MemoryRouter>
  );
}

function stubPage(): FetchStub {
  vi.stubGlobal('EventSource', FakeEventSource);
  return fetchStub()
    .on('GET', '/api/auth/status', { authenticated: true, setup_required: false, user: { id: 1, role: 'admin' } })
    .on('GET', '/api/collection-views', [FIRST, SECOND])
    .on('GET', '/api/franchise-state', franchiseState())
    .on('GET', '/api/collections/3/series', [SHARED])
    .on('GET', '/api/collections/4/series', [SHARED]);
}

function listRow(name: string): HTMLElement {
  const row = screen.getAllByText(name).map((node) => node.closest('div.group')).find((node): node is HTMLElement => node !== null);
  if (!row) throw new Error(`左栏找不到 ${name}`);
  return row;
}

// heading 是右栏标题，即当前选中的合集。
function heading(): string {
  return screen.getByRole('heading', { level: 2 }).textContent ?? '';
}

// open 在左栏点开一个合集，等它的成员列出来。
async function open(stub: FetchStub, name: string, membersPath: string) {
  const before = stub.requests('GET', membersPath).length;
  fireEvent.click(within(listRow(name)).getByText(name));
  await waitFor(() => expect(stub.requests('GET', membersPath)).toHaveLength(before + 1));
  await act(async () => { await responseHandled(stub.requests('GET', membersPath).at(-1)!); });
  expect(heading()).toBe(name);
  expect(screen.getByText(SHARED.series_name)).toBeTruthy();
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('切换合集之后迟到的写', () => {
  it('从甲移除成员的答复在切到乙之后才到：乙的成员不动，左栏照样重取', async () => {
    const removal = Promise.withResolvers<Response>();
    const stub = stubPage().on('DELETE', '/api/collections/3/series/201', () => removal.promise);
    render(<Collections />, { wrapper });
    await screen.findByText(FIRST.name);
    await open(stub, FIRST.name, '/api/collections/3/series');

    fireEvent.click(screen.getByRole('button', { name: zhCN['common.remove'] }));
    await waitFor(() => expect(stub.requests('DELETE', '/api/collections/3/series/201')).toHaveLength(1));
    await open(stub, SECOND.name, '/api/collections/4/series');
    const listReads = stub.requests('GET', '/api/collection-views').length;

    const [late] = stub.requests('DELETE', '/api/collections/3/series/201');
    await act(async () => {
      removal.resolve(new Response(null, { status: 204 }));
      await responseHandled(late);
    });

    expect(heading()).toBe(SECOND.name);
    expect(screen.getByText(SHARED.series_name)).toBeTruthy();
    // 移除已经提交：声明的失效照发，左栏重取一次。
    await waitFor(() => expect(stub.requests('GET', '/api/collection-views')).toHaveLength(listReads + 1));
  });

  it('从甲移除成员被拒的答复在切到乙之后才到：不弹提示', async () => {
    const removal = Promise.withResolvers<Response>();
    const stub = stubPage().on('DELETE', '/api/collections/3/series/201', () => removal.promise);
    render(<Collections />, { wrapper });
    await screen.findByText(FIRST.name);
    await open(stub, FIRST.name, '/api/collections/3/series');

    fireEvent.click(screen.getByRole('button', { name: zhCN['common.remove'] }));
    await waitFor(() => expect(stub.requests('DELETE', '/api/collections/3/series/201')).toHaveLength(1));
    await open(stub, SECOND.name, '/api/collections/4/series');

    const [late] = stub.requests('DELETE', '/api/collections/3/series/201');
    await act(async () => {
      removal.resolve(jsonResponse(refusal('collection_member_not_found', REFUSED), { status: 404 }));
      await responseHandled(late);
    });

    expect(screen.queryByText(REFUSED)).toBeNull();
    expect(screen.queryByText(zhCN['collections.removeSeriesFailed'])).toBeNull();
    expect(screen.getByText(SHARED.series_name)).toBeTruthy();
  });

  it('给甲改名的答复在关掉弹窗、切到乙之后才到：选中的仍是乙', async () => {
    const rename = Promise.withResolvers<Response>();
    const stub = stubPage().on('PUT', '/api/collections/3', () => rename.promise);
    render(<Collections />, { wrapper });
    await screen.findByText(FIRST.name);
    await open(stub, FIRST.name, '/api/collections/3/series');

    fireEvent.click(screen.getByTitle(zhCN['common.edit']));
    fireEvent.change(await screen.findByPlaceholderText(zhCN['collections.namePlaceholder']), { target: { value: '合集甲改' } });
    fireEvent.click(screen.getByText(zhCN['collections.editSubmit']));
    await waitFor(() => expect(stub.requests('PUT', '/api/collections/3')).toHaveLength(1));
    fireEvent.click(screen.getByText(zhCN['modal.cancel']));
    await waitFor(() => expect(screen.queryByText(zhCN['collections.editSubmit'])).toBeNull());
    await open(stub, SECOND.name, '/api/collections/4/series');

    const [late] = stub.requests('PUT', '/api/collections/3');
    await act(async () => {
      rename.resolve(new Response(null, { status: 204 }));
      await responseHandled(late);
    });

    expect(heading()).toBe(SECOND.name);
  });
});
