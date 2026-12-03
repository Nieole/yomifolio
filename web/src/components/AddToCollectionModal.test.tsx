/**
 * @vitest-environment jsdom
 *
 * 守「加入合集」弹窗：列出已有合集，点哪个就把选中的系列加进哪个；加入被拒时弹出后端按界面语言给的说明；
 * 关掉弹窗时中止还在途的合集读取。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { collectionSummary } from '../test/fixtures';
import { refusal } from '../test/libraryFixtures';
import AddToCollectionModal from './AddToCollectionModal';
import { ToastProvider } from './ToastProvider';

const COLLECTIONS = [collectionSummary(3, { name: '周末补番', series_count: 2 }), collectionSummary(4, { name: '经典' })];

function renderModal(onSuccess = vi.fn()) {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider>
        <AddToCollectionModal seriesIds={[1, 2]} onClose={vi.fn()} onSuccess={onSuccess} />
      </ToastProvider>
    </LocaleProvider>,
  );
  return onSuccess;
}

afterEach(cleanup);

it('把选中的系列加进点中的那个合集', async () => {
  const stub = fetchStub()
    .on('GET', '/api/collections/', COLLECTIONS)
    .on('POST', '/api/collections/3/series', jsonResponse({ added: 2 }, { status: 201 }));
  const onSuccess = renderModal();

  fireEvent.click(await screen.findByRole('button', { name: /周末补番/ }));

  await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  expect(stub.requests('POST', '/api/collections/3/series').map((req) => req.body)).toEqual([{ series_ids: [1, 2] }]);
});

it('加入被拒时提示后端的说明、不报成功，合集照样可以再点', async () => {
  const said = '合集不存在，可能已被删除。';
  fetchStub()
    .on('GET', '/api/collections/', COLLECTIONS)
    .on('POST', '/api/collections/3/series', jsonResponse(refusal('collection_not_found', said), { status: 404 }));
  const onSuccess = renderModal();

  const target = await screen.findByRole('button', { name: /周末补番/ });
  fireEvent.click(target);

  expect(await screen.findByText(said)).toBeTruthy();
  await waitFor(() => expect((target as HTMLButtonElement).disabled).toBe(false));
  expect(onSuccess).not.toHaveBeenCalled();
});

it('还没有合集时提示先去建一个', async () => {
  fetchStub().on('GET', '/api/collections/', []);
  renderModal();

  expect(await screen.findByText(messages['addToCollection.empty'])).toBeTruthy();
});

it('关掉弹窗时中止还在途的合集读取', async () => {
  const stub = fetchStub().on('GET', '/api/collections/', () => new Promise(() => {}));
  const modal = (open: boolean) => (
    <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      {open ? <AddToCollectionModal seriesIds={[1, 2]} onClose={vi.fn()} onSuccess={vi.fn()} /> : null}
    </LocaleProvider>
  );
  const view = render(modal(true));
  await waitFor(() => expect(stub.requests('GET', '/api/collections/')).toHaveLength(1));

  view.rerender(modal(false));

  expect(stub.requests('GET', '/api/collections/')[0].signal?.aborted).toBe(true);
});
