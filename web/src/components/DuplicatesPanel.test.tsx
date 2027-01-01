/**
 * @vitest-environment jsdom
 *
 * 守重复文件面板：移除的是勾选的那几本，「移入回收站」照用户的选择发出，移除后重新列出分组；
 * 离开面板时中止还在途的分组读取，它迟到的失败不提示；离开之后才答复的移除照样走完，但不提示。
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, responseHandled } from '../test/fetchStub';
import { duplicateBook, duplicateGroup } from '../test/fixtures';
import { DuplicatesPanel } from './DuplicatesPanel';
import { ToastProvider } from './ToastProvider';

const GROUP = duplicateGroup('abcdef0123456789', [
  duplicateBook(11, 'abcdef0123456789', { name: '第1卷.cbz', path: '/a/第1卷.cbz', size: 2048, page_count: 20, series_name: '甲' }),
  duplicateBook(12, 'abcdef0123456789', { name: '第1卷 (1).cbz', path: '/b/第1卷 (1).cbz', size: 2048, page_count: 20, series_name: '甲' }),
]);

function renderPanel() {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider>
        <DuplicatesPanel />
      </ToastProvider>
    </LocaleProvider>,
  );
}

afterEach(cleanup);

it('只移除勾选的那本，按选择移入回收站，移除后重新列出', async () => {
  const stub = fetchStub()
    .on('GET', '/api/books/duplicates', { groups: [GROUP] })
    .on('POST', '/api/books/remove', { removed: 1, trashed: 1, failed: 0 });
  renderPanel();

  await screen.findByText('/b/第1卷 (1).cbz');
  const [, second] = screen.getAllByRole('checkbox', { name: /第1卷/ });
  fireEvent.click(second);
  fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(messages['dedup.moveToTrash']) }));
  fireEvent.click(screen.getByRole('button', { name: messages['dedup.removeSelected'].replace('{{count}}', '1') }));
  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('/b/第1卷 (1).cbz');
  expect(dialog.textContent).not.toContain('/a/第1卷.cbz');
  expect(dialog.textContent).toContain('不可恢复');
  fireEvent.click(screen.getByRole('button', { name: messages['dedup.remove'] }));

  expect(await screen.findByText('已移除 1 本，移入回收站 1 个文件，失败 0 本')).toBeTruthy();
  expect(stub.requests('POST', '/api/books/remove').map((req) => req.body)).toEqual([{ book_ids: [12], move_to_trash: true }]);
  await waitFor(() => expect(stub.requests('GET', '/api/books/duplicates')).toHaveLength(2));
});

it('读不到分组时提示服务端给的原因', async () => {
  fetchStub().on('GET', '/api/books/duplicates', jsonResponse({ error: '指纹尚未计算完' }, { status: 503 }));
  renderPanel();

  expect(await screen.findByText('指纹尚未计算完')).toBeTruthy();
});

it('离开面板时中止还在途的分组读取，迟到的失败不提示', async () => {
  const late = Promise.withResolvers<Response>();
  const stub = fetchStub().on('GET', '/api/books/duplicates', () => late.promise);
  const page = (show: boolean) => (
    <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider>{show ? <DuplicatesPanel /> : null}</ToastProvider>
    </LocaleProvider>
  );
  const view = render(page(true));
  await waitFor(() => expect(stub.requests('GET', '/api/books/duplicates')).toHaveLength(1));

  const [request] = stub.requests('GET', '/api/books/duplicates');
  view.rerender(page(false));
  await act(async () => {
    late.resolve(jsonResponse({ error: '迟到的失败' }, { status: 500 }));
    await responseHandled(request);
  });

  expect(request.signal?.aborted).toBe(true);
  expect(screen.queryByText('迟到的失败')).toBeNull();
});

it('离开面板之后才答复的移除照样走完，但不提示', async () => {
  const removal = Promise.withResolvers<Response>();
  const stub = fetchStub()
    .on('GET', '/api/books/duplicates', { groups: [GROUP] })
    .on('POST', '/api/books/remove', () => removal.promise);
  const page = (show: boolean) => (
    <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider>{show ? <DuplicatesPanel /> : null}</ToastProvider>
    </LocaleProvider>
  );
  const view = render(page(true));
  await screen.findByText('/a/第1卷.cbz');
  const [first] = screen.getAllByRole('checkbox', { name: /第1卷/ });
  fireEvent.click(first);
  fireEvent.click(screen.getByRole('button', { name: messages['dedup.removeSelected'].replace('{{count}}', '1') }));
  fireEvent.click(screen.getByRole('button', { name: messages['dedup.remove'] }));
  await waitFor(() => expect(stub.requests('POST', '/api/books/remove')).toHaveLength(1));

  const [request] = stub.requests('POST', '/api/books/remove');
  view.rerender(page(false));
  await act(async () => {
    removal.resolve(jsonResponse({ removed: 1, trashed: 0, failed: 0 }));
    await responseHandled(request);
  });

  expect(request.signal?.aborted).toBe(false);
  expect(screen.queryByText(/^已移除 1 本/)).toBeNull();
  expect(stub.requests('GET', '/api/books/duplicates')).toHaveLength(1);
});

it('刷新列表只更新已知重复分组，不启动扫描', async () => {
  const stub = fetchStub().on('GET', '/api/books/duplicates', { groups: [] });
  renderPanel();
  await screen.findByText(messages['dedup.empty']);
  stub.on('GET', '/api/books/duplicates', { groups: [GROUP] });
  fireEvent.click(screen.getByRole('button', { name: '刷新重复文件列表' }));
  await screen.findByText('/b/第1卷 (1).cbz');
  expect(screen.getByRole('checkbox', { name: /第1卷 \(1\)/ })).toBeTruthy();
  expect(stub.requests('POST', /^\/api\//)).toEqual([]);
});
