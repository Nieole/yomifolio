/**
 * @vitest-environment jsdom
 *
 * 守阅读清单右栏的最新者胜：慢网下连点两个清单时，先发的响应后到，不能盖掉用户已经切过去的
 * 那一个——否则标题写着新清单，底下列的却是上一个清单的系列。失败路径同理：取不到成员要落到
 * 可重试的错误状态，不能把上一个清单的系列原样留在那儿冒充新清单的成员。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { REQUEST_TIMEOUT_MS } from '../api/http';
import { fetchStub, hang, jsonResponse, networkError, responseHandled, type StubHandler } from '../test/fetchStub';
import { readingList, readingListItem } from '../test/fixtures';
import { refusal } from '../test/libraryFixtures';
import ReadingLists from './ReadingLists';

const mocks = vi.hoisted(() => ({ isAdmin: false }));

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: mocks.isAdmin }) }));

const LIST_A = readingList(1, { name: '清单甲' });
const LIST_B = readingList(2, { name: '清单乙' });

function item(id: number, seriesName: string) {
  return readingListItem(id, id * 10, { reading_list_id: id, series_name: seriesName });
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

  // 失败提示照 web/SPEC.md：服务端给了原因就只显示原因，拿不到响应时显示搜索失败。
  it.each<[string, StubHandler, string]>([
    ['服务端报错', () => jsonResponse({ error: 'search index unavailable' }, { status: 500 }), 'search index unavailable'],
    ['断网', networkError(), zhCN['readingLists.toast.searchFailed']],
  ])('%s时提示失败，并清掉上一个词的命中', async (_name, failure, shown) => {
    stubSearchPage().on('GET', '/api/search', (req) => (req.query.get('q') === '孤' ? { hits: [{ id: 's_7', fields: { title: '孤独摇滚' } }] } : failure(req)));
    const input = await searchBox();
    fireEvent.change(input, { target: { value: '孤' } });
    expect(await screen.findByText('孤独摇滚')).toBeTruthy();

    fireEvent.change(input, { target: { value: '孤独' } });

    expect(await screen.findByText(shown)).toBeTruthy();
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

describe('切换清单之后迟到的写', () => {
  // 条目上的上移、下移、移除是只有图标的按钮，按它们在条目里的顺序取：标题、阅读下一本、上移、下移、移除。
  function itemButtons(seriesName: string) {
    const [, , up, down, remove] = within(screen.getByRole('button', { name: seriesName }).parentElement!).getAllByRole('button');
    return { up, down, remove };
  }

  // stubLists 桩好两个清单：甲有两个系列，乙有一个；改写甲的那一下由用例自己注册。
  function stubLists() {
    mocks.isAdmin = true;
    return fetchStub()
      .on('GET', '/api/reading-lists/', [LIST_A, LIST_B])
      .on('GET', '/api/reading-lists/1/items', [item(11, '甲的第一部'), item(12, '甲的第二部')])
      .on('GET', '/api/reading-lists/2/items', [item(21, '乙的系列')]);
  }

  async function switchToB() {
    fireEvent.click(screen.getByText('清单乙'));
    expect(await screen.findByText('乙的系列')).toBeTruthy();
  }

  it('甲的排序被拒的答复在切到乙之后才到：乙的成员不被甲的旧顺序盖掉，也不弹提示', async () => {
    const reorder = Promise.withResolvers<Response>();
    const stub = stubLists().on('POST', '/api/reading-lists/1/items/reorder', () => reorder.promise);
    renderPage();
    await screen.findByText('甲的第一部');

    fireEvent.click(itemButtons('甲的第一部').down);
    await waitFor(() => expect(stub.requests('POST', '/api/reading-lists/1/items/reorder')).toHaveLength(1));
    await switchToB();

    const [late] = stub.requests('POST', '/api/reading-lists/1/items/reorder');
    await act(async () => {
      reorder.resolve(jsonResponse(refusal('invalid_reading_list_order', '条目不全属于这个清单。'), { status: 400 }));
      await responseHandled(late);
    });

    expect(screen.queryByText('甲的第一部')).toBeNull();
    expect(screen.getByText('乙的系列')).toBeTruthy();
    expect(screen.queryByText('条目不全属于这个清单。')).toBeNull();
  });

  it('从甲移除被拒的答复在切到乙之后才到：不弹提示', async () => {
    const removal = Promise.withResolvers<Response>();
    const stub = stubLists().on('DELETE', '/api/reading-lists/1/items/11', () => removal.promise);
    renderPage();
    await screen.findByText('甲的第一部');

    fireEvent.click(itemButtons('甲的第一部').remove);
    await waitFor(() => expect(stub.requests('DELETE', '/api/reading-lists/1/items/11')).toHaveLength(1));
    await switchToB();

    const [late] = stub.requests('DELETE', '/api/reading-lists/1/items/11');
    await act(async () => {
      removal.resolve(jsonResponse(refusal('reading_list_item_not_found', '条目不在这个清单里。'), { status: 404 }));
      await responseHandled(late);
    });

    expect(screen.queryByText('条目不在这个清单里。')).toBeNull();
    expect(screen.queryByText(zhCN['readingLists.toast.removeFailed'])).toBeNull();
    expect(screen.getByText('乙的系列')).toBeTruthy();
  });
});

it('读者可以编辑私人清单的备注，切到公共清单后只有阅读入口', async () => {
  fetchStub()
    .on('GET', '/api/reading-lists/', [{ ...LIST_A, private: true }, LIST_B])
    .on('GET', '/api/reading-lists/1/items', [{ ...item(1, '私人系列'), note: '从第二册开始' }])
    .on('GET', '/api/reading-lists/2/items', [item(2, '公共系列')]);
  renderPage();
  await screen.findByText('私人系列');
  fireEvent.click(screen.getByRole('button', { name: '编辑备注' }));
  expect(screen.getByDisplayValue('从第二册开始')).toBeTruthy();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: zhCN['modal.cancel'] }));
  fireEvent.click(screen.getByText('清单乙'));
  await screen.findByText('公共系列');
  expect(screen.queryByRole('button', { name: '编辑备注' })).toBeNull();
  expect(screen.queryByTitle(zhCN['common.edit'])).toBeNull();
  expect(screen.queryByText('从第二册开始')).toBeNull();
});

it('成员加载和失败期间保留清单身份，重试成功后才显示空态', async () => {
  const pending = Promise.withResolvers<Response>();
  let attempts = 0;
  const stub = fetchStub()
    .on('GET', '/api/reading-lists/', [LIST_A])
    .on('GET', '/api/reading-lists/1/items', () => ++attempts === 1 ? pending.promise : []);
  await act(async () => { renderPage(); });
  expect(screen.getByRole('heading', { name: '清单甲' })).toBeTruthy();
  expect(screen.queryByText(zhCN['readingLists.noItems'])).toBeNull();
  expect(attempts).toBe(1);
  const [request] = stub.requests('GET', '/api/reading-lists/1/items');
  await act(async () => {
    pending.resolve(jsonResponse(refusal('internal', '服务暂不可用'), { status: 503 }));
    await responseHandled(request);
  });
  const alert = screen.getByRole('alert');
  expect(alert.textContent).toContain('服务暂不可用');
  expect(screen.queryByText(zhCN['readingLists.noItems'])).toBeNull();
  await act(async () => { fireEvent.click(within(alert).getByText(zhCN['common.retry'])); });
  expect(screen.getByText(zhCN['readingLists.noItems'])).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});
