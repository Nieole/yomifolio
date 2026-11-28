/**
 * @vitest-environment jsdom
 *
 * 守重复文件面板：移除的是勾选的那几本，「移入回收站」照用户的选择发出，移除后重新列出分组。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { DuplicatesPanel } from './DuplicatesPanel';
import { ToastProvider } from './ToastProvider';

const GROUP = {
  file_hash: 'abcdef0123456789',
  books: [
    { id: 11, name: '第1卷.cbz', path: '/a/第1卷.cbz', size: 2048, page_count: 20, series_name: '甲' },
    { id: 12, name: '第1卷 (1).cbz', path: '/b/第1卷 (1).cbz', size: 2048, page_count: 20, series_name: '甲' },
  ],
};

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
    .on('POST', '/api/books/remove', { removed: 1, failed: 0 });
  renderPanel();

  const [, second] = await screen.findAllByRole('checkbox', { name: /第1卷/ });
  fireEvent.click(second);
  fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(messages['dedup.moveToTrash']) }));
  fireEvent.click(screen.getByRole('button', { name: messages['dedup.removeSelected'].replace('{{count}}', '1') }));
  fireEvent.click(await screen.findByRole('button', { name: messages['dedup.remove'] }));

  expect(await screen.findByText(messages['dedup.removed'].replace('{{count}}', '1'))).toBeTruthy();
  expect(stub.requests('POST', '/api/books/remove').map((req) => req.body)).toEqual([{ book_ids: [12], move_to_trash: true }]);
  await waitFor(() => expect(stub.requests('GET', '/api/books/duplicates')).toHaveLength(2));
});

it('读不到分组时提示服务端给的原因', async () => {
  fetchStub().on('GET', '/api/books/duplicates', jsonResponse({ error: '指纹尚未计算完' }, { status: 503 }));
  renderPanel();

  expect(await screen.findByText('指纹尚未计算完')).toBeTruthy();
});
