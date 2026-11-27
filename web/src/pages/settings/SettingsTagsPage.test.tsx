/**
 * @vitest-environment jsdom
 *
 * 守标签设置页的重命名在输入法组字期间把回车、Esc 交给输入法：不提交半截名字，也不退出编辑。
 */

import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { apiClient } from '../../api/client';
import { ToastProvider } from '../../components/ToastProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { SettingsTagsPage } from './SettingsTagsPage';

const originalAdapter = apiClient.defaults.adapter;
let writes: { method: string; url: string; data: unknown }[] = [];

beforeEach(() => {
  writes = [];
  apiClient.defaults.adapter = async (config) => {
    if (config.method !== 'get') writes.push({ method: config.method ?? '', url: config.url ?? '', data: JSON.parse(String(config.data)) });
    const data = config.url === '/api/tags/all' ? [{ id: 1, name: '热血', series_count: 3 }] : {};
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  };
});
afterEach(() => { cleanup(); apiClient.defaults.adapter = originalAdapter; });

async function startRename() {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider><SettingsTagsPage /></ToastProvider>
    </LocaleProvider>,
  );
  fireEvent.click(await screen.findByTitle(zhCN['settingsTags.rename']));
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
  expect(writes).toEqual([]);

  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByDisplayValue("re'xue")).toBeNull();
  expect(writes).toEqual([]);
});

it('submits the rename on a plain Enter', async () => {
  const input = await startRename();
  fireEvent.change(input, { target: { value: '燃' } });

  fireEvent.keyDown(input, { key: 'Enter' });

  await waitFor(() => expect(writes).toEqual([{ method: 'patch', url: '/api/tags/1', data: { name: '燃' } }]));
});
