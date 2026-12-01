/**
 * @vitest-environment jsdom
 *
 * 守「加入合集」弹窗：列出已有合集，点哪个就把选中的系列加进哪个；关掉弹窗时中止还在途的合集读取。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import AddToCollectionModal from './AddToCollectionModal';

const COLLECTIONS = [
  { id: 3, name: '周末补番', description: '', series_count: 2 },
  { id: 4, name: '经典', description: '', series_count: 0 },
];

function renderModal(onSuccess = vi.fn()) {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <AddToCollectionModal seriesIds={[1, 2]} onClose={vi.fn()} onSuccess={onSuccess} />
    </LocaleProvider>,
  );
  return onSuccess;
}

afterEach(cleanup);

it('把选中的系列加进点中的那个合集', async () => {
  const stub = fetchStub()
    .on('GET', '/api/collections/', COLLECTIONS)
    .on('POST', '/api/collections/3/series', { added: 2 });
  const onSuccess = renderModal();

  fireEvent.click(await screen.findByRole('button', { name: /周末补番/ }));

  await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  expect(stub.requests('POST', '/api/collections/3/series').map((req) => req.body)).toEqual([{ series_ids: [1, 2] }]);
});

it('加入被拒时不报成功，合集照样可以再点', async () => {
  fetchStub()
    .on('GET', '/api/collections/', COLLECTIONS)
    .on('POST', '/api/collections/3/series', jsonResponse({ error: 'forbidden' }, { status: 403 }));
  const onSuccess = renderModal();

  const target = await screen.findByRole('button', { name: /周末补番/ });
  fireEvent.click(target);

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
