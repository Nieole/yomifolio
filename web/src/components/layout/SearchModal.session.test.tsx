// @vitest-environment jsdom
import { useLayoutEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter, useNavigate, useLocation } from 'react-router-dom';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { BrowseHistory } from '../../session/BrowseHistoryProvider';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse } from '../../test/fetchStub';
import { SearchModal } from './SearchModal';
import type { SearchHit } from './types';
import { useGlobalSearch } from './useGlobalSearch';

// 真实的客户端组合：搜索会话 + 弹窗 + 应用会话作用域，不挂 Layout。会话自己响应 Ctrl+K，选中后自己导航。
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function Path() { const navigate = useNavigate(); return <><button onClick={() => navigate(-1)}>Back</button><button onClick={() => navigate(1)}>Forward</button><output data-testid="path">{useLocation().pathname}</output></>; }
function GlobalSearch() { return <SearchModal libraries={[]} session={useGlobalSearch()} />; }
async function mount(afterSearch?: React.ReactNode) {
  vi.stubGlobal('EventSource', class { close() {} });
  const pending: { signal: AbortSignal | undefined; url: string; finish: (hits: SearchHit[], more?: boolean, cursor?: string) => void; fail: (code?: string) => void }[] = [];
  const stub = fetchStub();
  stub.on('GET', '/api/search', req => {
    const reply = Promise.withResolvers<Response>();
    pending.push({ signal: req.signal, url: req.url.pathname + req.url.search,
      finish: (hits, more = false, cursor = '') => reply.resolve(jsonResponse({ hits, has_more: more, next_cursor: cursor })),
      fail: code => reply.resolve(code ? jsonResponse({ error: 'Search cursor is invalid; search again', code }, { status: 400 }) : jsonResponse({ error: 'offline' }, { status: 503 })) });
    return reply.promise;
  });
  // 词条同步传入：异步加载语言包会把一次整棵重渲染塞进 open 的等待。
  await act(async () => { render(<MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
    <ApplicationSessionProvider identity="reader-1" isAdmin={false}>
      <BrowseHistory><Path /><GlobalSearch />{afterSearch}</BrowseHistory>
    </ApplicationSessionProvider>
  </LocaleProvider></MemoryRouter>); });
  return pending;
}
const hit = (id: string, title: string): SearchHit => ({ id, score: 0.5, fields: { id, cover_path: '', series_name: '', title, type: id.startsWith('s_') ? 'series' : 'book' } });
async function open() {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  return await screen.findByPlaceholderText('输入关键字搜索...');
}
const searchStatus = () => within(screen.getByRole('dialog')).getByRole('status');
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const key = (input: HTMLElement, value: string) => fireEvent.keyDown(input, { key: value });

it.each([{ ctrlKey: true }, { metaKey: true }])('accepts %o + K as soon as the page is displayed', async modifier => {
  function FirstShortcut() {
    useLayoutEffect(() => {
      fireEvent.keyDown(document.body, { key: 'k', ...modifier });
    }, []);
    return null;
  }
  await mount(<FirstShortcut />);
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByPlaceholderText('输入关键字搜索...'));
});

it('announces wait, failure and immediate retry; only successful zero is empty', async () => {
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

it('only opens current hits, highlights by pointer and keeps series/book destinations', async () => {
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
  await act(async () => pending[3].finish([hit('s_5', 'Clicked series'), hit('b_4', 'Current book')]));
  const option = (title: string) => screen.getByText(title).closest('[role=option]')!;
  fireEvent.mouseMove(option('Current book'));
  expect(option('Current book').getAttribute('aria-selected')).toBe('true');
  expect(option('Clicked series').getAttribute('aria-selected')).toBe('false');
  key(input, 'Enter');
  expect(screen.getByTestId('path').textContent).toBe('/reader/4');
  input = await open();
  change(input, 'click');
  await waitFor(() => expect(pending).toHaveLength(5));
  await act(async () => pending[4].finish([hit('s_5', 'Clicked series'), hit('b_4', 'Current book')]));
  fireEvent.click(screen.getByText('Clicked series'));
  expect(screen.getByTestId('path').textContent).toBe('/series/5');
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

it('closes when the dialog is cancelled and searches the kept query again on reopen', async () => {
  const pending = await mount();
  let input = await open();
  change(input, 'kept');
  await waitFor(() => expect(pending).toHaveLength(1));
  // Esc 由浏览器变成 dialog 上的 cancel；jsdom 不会，这里直接派发。
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(pending[0].signal?.aborted).toBe(true);
  input = await open();
  expect((input as HTMLInputElement).value).toBe('kept');
  await waitFor(() => expect(pending).toHaveLength(2));
  expect(pending[1].url).toContain('q=kept');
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

it('rebuilds all browsed batches with fresh cursors and selection on return until dismissed', async () => {
  const pending = await mount();
  const input = await open();
  fireEvent.click(screen.getByText('仅系列'));
  change(input, 'needle');
  await waitFor(() => expect(pending[0]).toBeDefined());
  await act(async () => pending[0].finish([hit('s_1', 'First')], true, 'old'));
  fireEvent.click(screen.getByText('继续加载'));
  await act(async () => pending[1].finish([hit('s_2', 'Second')]));
  key(input, 'ArrowDown');
  key(input, 'Enter');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('path').textContent).toBe('/series/2');
  fireEvent.click(screen.getByText('Back'));
  expect((await screen.findByPlaceholderText<HTMLInputElement>(zhCN['searchModal.placeholder'])).value).toBe('needle');
  expect(screen.queryByText('Second')).toBeNull();
  await waitFor(() => expect(pending[2]?.url).toContain('target=series'));
  await act(async () => pending[2].finish([hit('s_3', 'Added'), hit('s_1', 'First')], true, 'fresh'));
  await waitFor(() => expect(pending[3]?.url).toContain('cursor=fresh'));
  await act(async () => pending[3].finish([hit('s_2', 'Updated')]));
  expect(screen.getByRole('option', { selected: true }).textContent).toContain('Updated');
  key(screen.getByRole('textbox'), 'Escape');
  fireEvent.click(screen.getByText('Forward'));
  fireEvent.click(screen.getByText('Back'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
