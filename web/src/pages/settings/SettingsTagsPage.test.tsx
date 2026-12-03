/**
 * @vitest-environment jsdom
 *
 * 守标签设置页的重命名在输入法组字期间把回车、Esc 交给输入法：不提交半截名字，也不退出编辑；
 * 改名、合并与删除提交后刷新目录的读者；离开页面时中止还在途的标签列表读取，它迟到的失败不提示。
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { ToastProvider } from '../../components/ToastProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, responseHandled, type FetchStub } from '../../test/fetchStub';
import { ApplicationSessionProvider, useLibraryRefresh } from '../../session/ApplicationSessionProvider';
import { SettingsTagsPage } from './SettingsTagsPage';

let stub: FetchStub;
const writes = () => stub.calls.filter((req) => req.method !== 'GET').map(({ method, path, body }) => ({ method, path, body }));

beforeEach(() => {
  stub = fetchStub();
  stub.on('GET', '/api/tags/all', [{ id: 1, name: '热血', series_count: 3 }, { id: 2, name: '燃', series_count: 1 }]);
  stub.on('PATCH', '/api/tags/1', {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function startRename() {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider><SettingsTagsPage /></ToastProvider>
    </LocaleProvider>,
  );
  const [renameFirst] = await screen.findAllByTitle(zhCN['settingsTags.rename']);
  fireEvent.click(renameFirst);
  const input = screen.getByDisplayValue('热血');
  fireEvent.change(input, { target: { value: "re'xue" } });
  return input;
}

it.each([
  ['isComposing', { isComposing: true }],
  ['keyCode 229', { keyCode: 229 }],
])('leaves a composing Enter and Escape (%s) to the input method', async (_label, composing) => {
  const input = await startRename();

  expect(fireEvent.keyDown(input, { key: 'Enter', ...composing })).toBe(true);
  expect(fireEvent.keyDown(input, { key: 'Escape', ...composing })).toBe(true);

  expect(screen.getByDisplayValue("re'xue")).toBe(input);
  expect(writes()).toEqual([]);

  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByDisplayValue("re'xue")).toBeNull();
  expect(writes()).toEqual([]);
});

it('submits the rename on a plain Enter', async () => {
  const input = await startRename();
  fireEvent.change(input, { target: { value: '燃' } });

  fireEvent.keyDown(input, { key: 'Enter' });

  await waitFor(() => expect(writes()).toEqual([{ method: 'PATCH', path: '/api/tags/1', body: { name: '燃' } }]));
});

it('shows the server explanation when the new name is already taken', async () => {
  stub.on('PATCH', '/api/tags/1', jsonResponse({ error: '标签「燃」已存在，请改用合并' }, { status: 409 }));
  const input = await startRename();
  fireEvent.change(input, { target: { value: '燃' } });

  fireEvent.keyDown(input, { key: 'Enter' });

  expect(await screen.findByText('标签「燃」已存在，请改用合并')).toBeTruthy();
  expect(screen.getByDisplayValue('燃')).toBe(input);
});

it('merges a tag into the chosen target and deletes a tag after confirmation', async () => {
  stub.on('POST', '/api/tags/1/merge', {});
  stub.on('DELETE', '/api/tags/2', {});
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider><SettingsTagsPage /></ToastProvider>
    </LocaleProvider>,
  );
  const [mergeFirst] = await screen.findAllByTitle(zhCN['settingsTags.merge']);
  fireEvent.click(mergeFirst);
  fireEvent.change(screen.getByPlaceholderText(zhCN['settingsTags.mergeTargetPlaceholder']), { target: { value: '燃' } });
  fireEvent.click(screen.getByText(zhCN['settingsTags.mergeConfirm']));
  await waitFor(() => expect(writes()).toEqual([{ method: 'POST', path: '/api/tags/1/merge', body: { target_id: 2 } }]));

  const deletes = screen.getAllByTitle(zhCN['settingsTags.delete']);
  fireEvent.click(deletes[deletes.length - 1]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: zhCN['settingsTags.delete'] }));
  await waitFor(() => expect(writes()).toContainEqual({ method: 'DELETE', path: '/api/tags/2', body: undefined }));
});

it('aborts the tag list read when the page is left and never reports its late failure', async () => {
  const late = Promise.withResolvers<Response>();
  stub.on('GET', '/api/tags/all', () => late.promise);
  const page = (show: boolean) => (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>{show ? <SettingsTagsPage /> : null}</ToastProvider>
    </LocaleProvider>
  );
  const view = render(page(true));
  await waitFor(() => expect(stub.requests('GET', '/api/tags/all')).toHaveLength(1));

  const [request] = stub.requests('GET', '/api/tags/all');
  view.rerender(page(false));
  await act(async () => {
    late.resolve(jsonResponse({ error: '迟到的失败' }, { status: 500 }));
    await responseHandled(request);
  });

  expect(request.signal?.aborted).toBe(true);
  expect(screen.queryByText('迟到的失败')).toBeNull();
});

// CatalogReader 是同一会话里读目录的消费者，显示它读到的刷新水位。
function CatalogReader() {
  return <output aria-label="Catalog refresh">{useLibraryRefresh()}</output>;
}

it('refreshes catalog readers once a tag change commits, and not when it is refused', async () => {
  vi.stubGlobal('EventSource', class { close() {} });
  stub.on('PATCH', '/api/tags/1', jsonResponse({ error: '标签「燃」已存在，请改用合并' }, { status: 409 }));
  stub.on('DELETE', '/api/tags/2', {});
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider><ApplicationSessionProvider identity="1:admin" isAdmin><SettingsTagsPage /><CatalogReader /></ApplicationSessionProvider></ToastProvider>
    </LocaleProvider>,
  );
  const [renameFirst] = await screen.findAllByTitle(zhCN['settingsTags.rename']);
  fireEvent.click(renameFirst);
  fireEvent.change(screen.getByDisplayValue('热血'), { target: { value: '燃' } });
  fireEvent.keyDown(screen.getByDisplayValue('燃'), { key: 'Enter' });
  await screen.findByText('标签「燃」已存在，请改用合并');
  expect(screen.getByLabelText('Catalog refresh').textContent).toBe('0');

  const deletes = screen.getAllByTitle(zhCN['settingsTags.delete']);
  fireEvent.click(deletes[deletes.length - 1]);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: zhCN['settingsTags.delete'] }));
  await waitFor(() => expect(screen.getByLabelText('Catalog refresh').textContent).toBe('1'));
});
