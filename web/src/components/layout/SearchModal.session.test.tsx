// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Layout from '../Layout';
import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../ToastProvider';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { apiClient } from '../../api/client';
import { fetchStub, jsonResponse } from '../../test/fetchStub';
import type { SearchHit } from './types';

// Layout 懒加载搜索弹窗。渲染前先把它的模块载好，挂载再放进 async act：懒加载在 act 里就解析，不会先提交
// Suspense 后备、再按 React 的 FALLBACK_THROTTLE_MS 节流空等才揭示；冷 worker 里首次渲染整个外壳的 CPU
// 也不再挤在 open 那次 findBy 的期限里。
beforeAll(async () => {
  await import('./SearchModal');
});
const original = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = original; vi.unstubAllGlobals(); });
function Path() { return <output data-testid="path">{useLocation().pathname}</output>; }
async function mount() {
  vi.stubGlobal('EventSource', class { close() {} });
  const pending: { signal: AbortSignal | undefined; url: string; finish: (hits: SearchHit[], more?: boolean, cursor?: string) => void; fail: (code?: string) => void }[] = [];
  // The shell's other requests are answered on both transports while they move from apiClient to fetch.
  apiClient.defaults.adapter = config => Promise.resolve({ data: [], status: 200, statusText: 'OK', headers: {}, config });
  const stub = fetchStub();
  stub.on('GET', /^\/api\//, []);
  stub.on('GET', '/api/auth/status', { authenticated: true, setup_required: false, user: { id: 1, username: 'reader', role: 'regular' } });
  stub.on('GET', '/api/search', req => {
    const reply = Promise.withResolvers<Response>();
    pending.push({ signal: req.signal, url: req.url.pathname + req.url.search,
      finish: (hits, more = false, cursor = '') => reply.resolve(jsonResponse({ hits, has_more: more, next_cursor: cursor })),
      fail: code => reply.resolve(code ? jsonResponse({ error: 'Search cursor is invalid; search again', code }, { status: 400 }) : jsonResponse({ error: 'offline' }, { status: 503 })) });
    return reply.promise;
  });
  // 词条同步传入：异步加载语言包会把一次整棵重渲染塞进 open 的等待。
  await act(async () => { render(<MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}><ToastProvider><AuthProvider>
    <ApplicationSessionProvider identity="reader-1" isAdmin={false}>
      <Path /><Routes><Route element={<Layout />}><Route path="*" element={<div>Page</div>} /></Route></Routes>
    </ApplicationSessionProvider>
  </AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>); });
  return pending;
}
const hit = (id: string, title: string): SearchHit => ({ id, score: 0.5, fields: { id, cover_path: '', series_name: '', title, type: id.startsWith('s_') ? 'series' : 'book' } });
async function open() {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  return await screen.findByPlaceholderText('输入关键字搜索...');
}
// 弹窗里有两个 status：搜索自己的状态，和排在 dialog 最后的提示出口。
const searchStatus = () => within(screen.getByRole('dialog')).getAllByRole('status')[0];
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const key = (input: HTMLElement, value: string) => fireEvent.keyDown(input, { key: value });

it('real layout/modal announces wait, failure and immediate retry; only successful zero is empty', async () => {
  const pending = await mount();
  const input = await open();
  expect(screen.getByText('支持全局模糊检索、键盘上下方向键导航')).toBeTruthy();
  change(input, 'first');
  expect(searchStatus().textContent).toContain('等待搜索');
  expect(screen.queryByText('未找到符合条件的漫画')).toBeNull();
  key(input, 'ArrowUp'); key(input, 'ArrowDown'); key(input, 'Enter');
  expect(screen.getByTestId('path').textContent).toBe('/');
  await waitFor(() => expect(pending).toHaveLength(1));
  expect(searchStatus().textContent).toContain('正在搜索');
  await act(async () => pending[0].fail());
  expect(screen.getByRole('alert').textContent).toContain('搜索失败');
  expect(screen.queryByText('未找到符合条件的漫画')).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '重试' })));
  expect(pending).toHaveLength(2); // no 300ms waitFor here
  await act(async () => pending[1].finish([]));
  expect(searchStatus().textContent).toContain('未找到符合条件的漫画');
  key(input, 'Enter');
  expect(screen.getByTestId('path').textContent).toBe('/');
});

it('real layout only navigates current hits, clamps keys and keeps series/book destinations', async () => {
  const pending = await mount();
  let input = await open();
  change(input, 'first');
  await waitFor(() => expect(pending).toHaveLength(1));
  await act(async () => pending[0].finish([hit('s_1', 'Old'), hit('s_2', 'Old second')]));
  key(input, 'ArrowDown');
  change(input, 'second');
  expect(screen.queryByText('Old')).toBeNull();
  key(input, 'Enter');
  expect(screen.getByTestId('path').textContent).toBe('/');
  await waitFor(() => expect(pending).toHaveLength(2));
  fireEvent.click(screen.getByRole('button', { name: '仅系列' }));
  expect(pending[1].signal?.aborted).toBe(true);
  await waitFor(() => expect(pending).toHaveLength(3));
  await act(async () => pending[1].finish([hit('s_9', 'Stale target')]));
  expect(screen.queryByText('Stale target')).toBeNull();
  await act(async () => pending[2].finish([hit('s_3', 'Current series')]));
  expect(screen.queryByText('0.50')).toBeNull();
  expect(screen.queryByText('相关度')).toBeNull();
  key(input, 'ArrowDown'); key(input, 'ArrowDown'); key(input, 'Enter');
  expect(screen.getByTestId('path').textContent).toBe('/series/3');
  input = await open();
  expect((input as HTMLInputElement).value).toBe('');
  change(input, 'book');
  await waitFor(() => expect(pending).toHaveLength(4));
  await act(async () => pending[3].finish([hit('b_4', 'Current book')]));
  fireEvent.click(screen.getByText('Current book'));
  expect(screen.getByTestId('path').textContent).toBe('/reader/4');
});

it('modal close/reopen, rapid typing and reset cannot be backfilled by late responses or errors', async () => {
  const pending = await mount();
  let input = await open();
  change(input, 'before close');
  await waitFor(() => expect(pending).toHaveLength(1));
  key(input, 'Escape');
  expect(pending[0].signal?.aborted).toBe(true);
  input = await open();
  expect((input as HTMLInputElement).value).toBe('before close');
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[0].finish([hit('s_8', 'Closed result')]));
  expect(screen.queryByText('Closed result')).toBeNull();
  change(input, 'rapid');
  change(input, 'rapid final');
  await waitFor(() => expect(pending).toHaveLength(3));
  await act(async () => pending[1].fail());
  expect(screen.queryByRole('alert')).toBeNull();
  await act(async () => pending[2].finish([hit('s_5', 'Final')]));
  expect(screen.getByText('Final')).toBeTruthy();
  change(input, 'reset');
  await waitFor(() => expect(pending).toHaveLength(4));
  fireEvent.click(screen.getByRole('button', { name: '清空搜索' }));
  await act(async () => pending[3].finish([hit('s_6', 'After reset')]));
  expect(screen.queryByText('After reset')).toBeNull();
  key(input, 'ArrowDown'); key(input, 'Enter');
  expect(screen.getByTestId('path').textContent).toBe('/');
  expect(screen.getByText('支持全局模糊检索、键盘上下方向键导航')).toBeTruthy();
});


it('continues one batch at a time, keeps selection/cursor on failure, deduplicates and restarts invalid cursors explicitly', async () => {
  const pending = await mount();
  const input = await open();
  change(input, 'needle');
  await waitFor(() => expect(pending).toHaveLength(1));
  await act(async () => pending[0].finish([hit('s_1', 'First'), hit('s_2', 'Selected')], true, 'cursor-one'));
  expect(searchStatus().textContent).toContain('已加载 2 条');
  expect(searchStatus().textContent).toContain('还有更多');
  key(input, 'ArrowDown');
  const more = screen.getByRole('button', { name: '继续加载' });
  await act(async () => { fireEvent.click(more); fireEvent.click(more); });
  expect(pending).toHaveLength(2);
  expect(pending[1].url).toContain('cursor=cursor-one');
  expect(screen.getByText('Selected')).toBeTruthy();
  await act(async () => pending[1].fail());
  expect(screen.getByRole('alert').textContent).toContain('加载失败');
  expect(screen.getByText('Selected').closest('[role=option]')?.getAttribute('aria-selected')).toBe('true');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '重试加载' })));
  expect(pending).toHaveLength(3);
  expect(pending[2].url).toContain('cursor=cursor-one');
  await act(async () => pending[2].finish([hit('s_2', 'Selected'), hit('b_3', 'Third')], true, 'cursor-two'));
  expect(screen.getAllByText('Selected')).toHaveLength(1);
  expect(searchStatus().textContent).toContain('已加载 3 条');
  expect(screen.getByText('Selected').closest('[role=option]')?.getAttribute('aria-selected')).toBe('true');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '继续加载' })));
  expect(pending[3].url).toContain('cursor=cursor-two');
  await act(async () => pending[3].fail('invalid_search_cursor'));
  expect(screen.getByText('Selected')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '继续加载' })).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '重新搜索' })));
  expect(pending).toHaveLength(5);
  expect(pending[4].url).not.toContain('cursor=');
  expect(screen.queryByText('Selected')).toBeNull();
  await act(async () => pending[4].finish([hit('s_4', 'Restarted')]));
  expect(searchStatus().textContent).toContain('已加载 1 条');
  expect(searchStatus().textContent).toContain('没有更多');
  expect(screen.queryByRole('button', { name: '继续加载' })).toBeNull();
});


for (const action of ['query', 'target', 'close', 'reset'] as const) {
  it(`isolates an abandoned old append after ${action}`, async () => {
    const pending = await mount();
    let input = await open();
    change(input, 'first');
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0].finish([hit('s_1', 'Accepted')], true, 'old-cursor'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '继续加载' })));
    expect(pending).toHaveLength(2);
    if (action === 'query') change(input, 'new');
    if (action === 'target') fireEvent.click(screen.getByRole('button', { name: '仅册文件' }));
    if (action === 'close') { key(input, 'Escape'); input = await open(); }
    if (action === 'reset') fireEvent.click(screen.getByRole('button', { name: '清空搜索' }));
    expect(pending[1].signal?.aborted).toBe(true);
    expect(screen.queryByText('Accepted')).toBeNull();
    await act(async () => pending[1].finish([hit('s_9', 'Stale append')], true, 'stale-cursor'));
    expect(screen.queryByText('Stale append')).toBeNull();
    expect(screen.queryByRole('button', { name: '继续加载' })).toBeNull();
    key(input, 'ArrowDown'); key(input, 'Enter');
    expect(screen.getByTestId('path').textContent).toBe('/');
    if (action !== 'reset') {
      await waitFor(() => expect(pending).toHaveLength(3));
      expect(pending[2].url).not.toContain('cursor=');
      await act(async () => pending[2].finish([hit('b_2', 'Current')]));
      key(input, 'ArrowDown'); key(input, 'ArrowUp'); key(input, 'Enter');
      expect(screen.getByTestId('path').textContent).toBe('/reader/2');
    }
  });
}

it.each([
  ['isComposing', { isComposing: true }],
  ['keyCode 229', { keyCode: 229 }],
])('real layout leaves Enter, arrows and Escape to the input method while composing (%s)', async (_label, composing) => {
  const pending = await mount();
  const input = await open();
  change(input, 'needle');
  await waitFor(() => expect(pending).toHaveLength(1));
  await act(async () => pending[0].finish([hit('s_1', 'First'), hit('s_2', 'Second')]));
  const selected = () => screen.getAllByRole('option').map(option => option.getAttribute('aria-selected'));
  key(input, 'ArrowDown');
  expect(selected()).toEqual(['false', 'true']);

  for (const value of ['ArrowDown', 'ArrowUp', 'Enter', 'Escape']) {
    expect(fireEvent.keyDown(input, { key: value, ...composing })).toBe(true);
  }
  expect(selected()).toEqual(['false', 'true']);
  expect(screen.getByTestId('path').textContent).toBe('/');
  expect(screen.getByRole('dialog')).toBeTruthy();

  key(input, 'ArrowUp');
  expect(selected()).toEqual(['true', 'false']);
  key(input, 'Enter');
  expect(screen.getByTestId('path').textContent).toBe('/series/1');
});
