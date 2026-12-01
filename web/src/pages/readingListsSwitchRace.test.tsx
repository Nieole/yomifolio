/**
 * @vitest-environment jsdom
 *
 * 守阅读清单右栏的最新者胜：慢网下连点两个清单时，先发的响应后到，不能盖掉用户已经切过去的
 * 那一个——否则标题写着新清单，底下列的却是上一个清单的系列。失败路径同理：取不到成员要落到
 * 空列表加一条报错，不能把上一个清单的系列原样留在那儿冒充新清单的成员。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { REQUEST_TIMEOUT_MS } from '../api/http';
import { fetchStub, hang, jsonResponse, networkError, responseHandled, type StubHandler } from '../test/fetchStub';
import ReadingLists from './ReadingLists';

const mocks = vi.hoisted(() => ({ isAdmin: false }));

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: mocks.isAdmin }) }));

const LIST_A = { id: 1, name: '清单甲', description: '', item_count: 1 };
const LIST_B = { id: 2, name: '清单乙', description: '', item_count: 1 };

function item(id: number, seriesName: string) {
  return {
    id,
    reading_list_id: id,
    series_id: id * 10,
    series_name: seriesName,
    series_title: '',
    book_count: 1,
    cover_path: '',
    next_book_id: 0,
    note: '',
    read_books: 0,
    completed_books: 0,
    total_books: 1,
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  mocks.isAdmin = false;
});

function CurrentPath() {
  return <output data-testid="current-path">{useLocation().pathname}</output>;
}

function renderPage() {
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>
          <ReadingLists />
          <CurrentPath />
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

describe('阅读清单切换取数', () => {
  it('慢网下先选的清单响应后到，也不会盖掉已经切过去的那个清单的成员', async () => {
    // 甲的成员响应先挂起，等乙的成员已经落地之后再兑现它。
    let releaseA: (() => void) | null = null;
    const stub = fetchStub()
      .on('GET', '/api/reading-lists/', [LIST_A, LIST_B])
      .on('GET', '/api/reading-lists/1/items', () => new Promise((resolve) => {
        releaseA = () => resolve([item(1, '甲的系列')]);
      }))
      .on('GET', '/api/reading-lists/2/items', [item(2, '乙的系列')]);

    renderPage();

    // 首屏自动选中甲，它的成员请求挂着不回。
    await waitFor(() => expect(releaseA).not.toBeNull());

    fireEvent.click(screen.getByText('清单乙'));
    await waitFor(() => expect(screen.getByText('乙的系列')).toBeTruthy());

    // 迟到的甲响应必须整份丢弃：右栏还是乙的成员。放行后等页面读完它、处理完，再断言。
    const [late] = stub.requests('GET', '/api/reading-lists/1/items');
    await act(async () => {
      releaseA!();
      await responseHandled(late);
    });
    expect(screen.queryByText('甲的系列')).toBeNull();
    expect(screen.getByText('乙的系列')).toBeTruthy();
  });

  it('切过去的清单成员取失败时，右栏清空并报错，而不是留着上一个清单的系列', async () => {
    let rejectB: ((error: unknown) => void) | null = null;
    fetchStub()
      .on('GET', '/api/reading-lists/', [LIST_A, LIST_B])
      .on('GET', '/api/reading-lists/1/items', [item(1, '甲的系列')])
      .on('GET', '/api/reading-lists/2/items', () => new Promise((_resolve, reject) => {
        rejectB = (error: unknown) => reject(error);
      }));

    renderPage();
    // 首屏自动选中甲，成员正常列出来。
    await waitFor(() => expect(screen.getByText('甲的系列')).toBeTruthy());

    fireEvent.click(screen.getByText('清单乙'));
    await waitFor(() => expect(rejectB).not.toBeNull());
    await act(async () => { rejectB!(new TypeError('Failed to fetch')); });

    // 标题已经是乙清单了，底下就不能再是甲清单的系列；失败要有一条看得见的报错。
    expect(screen.queryByText('甲的系列')).toBeNull();
    expect(screen.getByText('加载阅读清单成员失败')).toBeTruthy();
  });
  it('按响应顺序显示进度，完成系列可从首书重读、空系列禁用且普通用户没有编辑入口', async () => {
    fetchStub()
      .on('GET', '/api/reading-lists/', [LIST_A])
      .on('GET', '/api/reading-lists/1/items', [
        { ...item(2, '已完成系列'), next_book_id: 17, read_books: 1, completed_books: 1 },
        { ...item(1, '待阅读系列'), next_book_id: 42 },
        { ...item(3, '空系列'), book_count: 0, total_books: 0 },
      ]);
    renderPage();
    await waitFor(() => expect(screen.getByText('待阅读系列')).toBeTruthy());
    const seriesButtons = screen.getAllByRole('button').filter((button) => ['已完成系列', '待阅读系列'].includes(button.textContent || ''));
    expect(seriesButtons.map((button) => button.textContent)).toEqual(['已完成系列', '待阅读系列']);
    const next = screen.getAllByRole('button', { name: zhCN['readingLists.readNext'] }) as HTMLButtonElement[];
    expect(next[0].disabled).toBe(false);
    expect(next[1].disabled).toBe(false);
    expect(next[2].disabled).toBe(true);
    fireEvent.click(next[0]);
    expect(screen.getByTestId('current-path').textContent).toBe('/reader/17');
    fireEvent.click(next[1]);
    expect(screen.getByTestId('current-path').textContent).toBe('/reader/42');
    expect(screen.queryByTitle(zhCN['common.edit'])).toBeNull();
    expect(screen.getAllByText('100%').length).toBe(1);
  });
});

describe('阅读清单的系列搜索', () => {
  function stubSearchPage() {
    mocks.isAdmin = true;
    return fetchStub()
      .on('GET', '/api/reading-lists/', [LIST_A])
      .on('GET', '/api/reading-lists/1/items', []);
  }

  async function searchBox() {
    renderPage();
    return screen.findByPlaceholderText(zhCN['readingLists.searchPlaceholder']);
  }

  it('按输入的词搜系列，列出命中', async () => {
    const stub = stubSearchPage().on('GET', '/api/search', { hits: [{ id: 's_7', fields: { title: '孤独摇滚' } }] });
    fireEvent.change(await searchBox(), { target: { value: ' 孤独 ' } });

    expect(await screen.findByText('孤独摇滚')).toBeTruthy();
    expect(stub.requests('GET', '/api/search').map((req) => Object.fromEntries(req.query))).toEqual([{ q: '孤独', target: 'series' }]);
  });

  it('服务端卡住时，到点提示搜索失败', async () => {
    stubSearchPage().on('GET', '/api/search', hang());
    const input = await searchBox();

    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: '孤独' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS); });
    vi.useRealTimers();

    expect(await screen.findByText(zhCN['readingLists.toast.searchFailed'])).toBeTruthy();
  });

  it.each<[string, StubHandler]>([
    ['服务端报错', () => jsonResponse({ error: 'search index unavailable' }, { status: 500 })],
    ['断网', networkError()],
  ])('%s时提示搜索失败，并清掉上一个词的命中', async (_name, failure) => {
    stubSearchPage().on('GET', '/api/search', (req) => (req.query.get('q') === '孤' ? { hits: [{ id: 's_7', fields: { title: '孤独摇滚' } }] } : failure(req)));
    const input = await searchBox();
    fireEvent.change(input, { target: { value: '孤' } });
    expect(await screen.findByText('孤独摇滚')).toBeTruthy();

    fireEvent.change(input, { target: { value: '孤独' } });

    expect(await screen.findByText(zhCN['readingLists.toast.searchFailed'])).toBeTruthy();
    expect(screen.queryByText('孤独摇滚')).toBeNull();
  });

  it('接着输入时静默放弃旧请求，只显示新词的命中', async () => {
    const stub = stubSearchPage()
      .on('GET', '/api/search', (req) => (req.query.get('q') === '孤' ? hang()(req) : { hits: [{ id: 's_7', fields: { title: '孤独摇滚' } }] }));
    const input = await searchBox();

    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: '孤' } });
    fireEvent.change(input, { target: { value: '孤独' } });
    // 旧请求被打断后，它的定时器也不能再到点报失败。
    await act(async () => { await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS); });
    vi.useRealTimers();

    expect(await screen.findByText('孤独摇滚')).toBeTruthy();
    const [first] = stub.requests('GET', '/api/search');
    expect(first.query.get('q')).toBe('孤');
    expect(first.signal?.aborted).toBe(true);
    expect(screen.queryByText(zhCN['readingLists.toast.searchFailed'])).toBeNull();
  });

  it('被打断的旧搜索静默放弃，新搜索真正超时才提示，且只提示一次', async () => {
    const stub = stubSearchPage().on('GET', '/api/search', hang());
    const input = await searchBox();

    vi.useFakeTimers();
    fireEvent.change(input, { target: { value: '孤' } });
    fireEvent.change(input, { target: { value: '孤独' } });
    // 打断本身不提示：新词的请求还没到点之前，页面上没有失败提示。
    await act(async () => { await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1); });
    expect(screen.queryByText(zhCN['readingLists.toast.searchFailed'])).toBeNull();
    // 新词的请求到点按失败提示；被打断的那次不跟着再报一次。
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    vi.useRealTimers();

    expect(await screen.findAllByText(zhCN['readingLists.toast.searchFailed'])).toHaveLength(1);
    const [interrupted, timedOut] = stub.requests('GET', '/api/search');
    expect(interrupted.query.get('q')).toBe('孤');
    expect(interrupted.signal?.aborted).toBe(true);
    expect(timedOut.query.get('q')).toBe('孤独');
    expect(timedOut.signal?.aborted).toBe(true);
  });
});
