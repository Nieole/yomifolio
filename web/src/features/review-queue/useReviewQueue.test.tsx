/**
 * @vitest-environment jsdom
 *
 * 守审阅队列对两个收件箱的承诺：无限滚动一路加载到底、不停在原地；标完跳到下一条待处理的；一批失败不拦后面的批次，
 * 失败的标记留着重试，汇总带上第一个失败的原因；单条写就地替换那一条；换了筛选只认新的那份列表。破了的话，用户滚不到
 * 后面的条目、重试要从头再标、处置一条就被踹回队首，或旧筛选迟到的结果盖掉新列表。
 */

import { useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { sendJSON } from '../../api/http';
import { ToastProvider } from '../../components/ToastProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ApplicationSessionProvider, useLibraryInvalidation, useLibraryRefresh } from '../../session/ApplicationSessionProvider';
import type { LibraryChange } from '../../session/refreshHits';
import { fetchStub, hang, jsonResponse, networkError } from '../../test/fetchStub';
import { fakeIntersectionObserver } from '../../test/intersectionObserver';
import { useReviewQueue, type ReviewQueueAdapter } from './useReviewQueue';
import type { BatchResult } from './batchResult';

interface Row {
  id: number;
  name: string;
  status: 'pending' | 'done';
}

const PAGE = 2;
const BATCH = 2;

function row(id: number, fields: Partial<Row> = {}): Row {
  return { id, name: `条目${id}`, status: 'pending', ...fields };
}

/** rowsAdapter 是测试用的收件箱：一页 PAGE 条，一批 BATCH 条，有应用的批次声明 appliedChange。 */
function rowsAdapter(filter: string, appliedChange: LibraryChange): ReviewQueueAdapter<Row> {
  return {
    fetchPage: (offset, signal) => sendJSON<{ items: Row[]; total: number }>('GET', '/api/rows', { query: { filter, offset, limit: PAGE }, signal }),
    submit: {
      size: BATCH,
      send: (action, ids, signal) => sendJSON<BatchResult>('POST', `/api/rows/${action}`, { body: { ids }, signal }),
      appliedChange,
    },
    isPending: (item) => item.status === 'pending',
  };
}

const CATALOG: LibraryChange = { areas: ['catalog'] };

/** rename 是单条写：把条目改成 name，答复是改过的整条。 */
function rename(id: number, name: string) {
  return (signal: AbortSignal) => sendJSON<Row>('PUT', `/api/rows/${id}`, { body: { name }, signal });
}

function Inbox({ filter = '', appliedChange = CATALOG }: { filter?: string; appliedChange?: LibraryChange }) {
  const queue = useReviewQueue(rowsAdapter(filter, appliedChange), { scope: filter, text: { loadFailed: '加载失败', actionFailed: '执行失败' } });
  const [written, setWritten] = useState('');
  if (queue.loading) return <p>加载中</p>;
  return (
    <>
      <p>{`已加载 ${queue.items.length} / ${queue.total}`}</p>
      <p>{`当前：${queue.active?.name ?? '无'}`}</p>
      <ul ref={queue.scrollRootRef}>
        {queue.items.map((item) => (
          <li key={item.id}>
            <button onClick={() => queue.select(item.id)}>{item.name}</button>
            <button aria-pressed={queue.markOf(item.id) === 'apply'} onClick={() => queue.mark(item, 'apply')}>{`同意 ${item.name}`}</button>
            <button aria-pressed={queue.markOf(item.id) === 'reject'} onClick={() => queue.mark(item, 'reject')}>{`拒绝 ${item.name}`}</button>
          </li>
        ))}
        <li ref={queue.sentinelRef} />
      </ul>
      <button disabled={queue.executing} onClick={() => void queue.execute()}>执行标记</button>
      <button onClick={queue.reload}>重新加载</button>
      {queue.active && (
        <button onClick={() => void queue.writeItem(queue.active!.id, rename(queue.active!.id, '改过的名字'), {
          replace: (_current, reply) => reply,
          invalidates: { areas: ['collections'] },
          onSuccess: (reply) => setWritten(`已改名：${reply.name}`),
        })}>改名</button>
      )}
      <p>{written}</p>
    </>
  );
}

// 会话连接用的 EventSource 桩：这里只需要它能建起来。
class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

// 渲染时记下目录水位：页面上看得到的那次提交里，它已经是最新的。
let catalogWatermark = 0;
function CatalogWatcher() {
  catalogWatermark = useLibraryRefresh();
  return null;
}

let collectionsWatermark = 0;
let reviewsWatermark = 0;
function AreaWatcher() {
  collectionsWatermark = useLibraryRefresh({ area: 'collections' });
  reviewsWatermark = useLibraryRefresh({ area: 'reviews' });
  return null;
}

let invalidate: (change?: LibraryChange) => void = () => {};
function Invalidator() {
  invalidate = useLibraryInvalidation();
  return null;
}

function Session({ inbox }: { inbox: ReactElement }) {
  return (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <ApplicationSessionProvider identity="1:admin" isAdmin>
          <CatalogWatcher />
          <AreaWatcher />
          <Invalidator />
          {inbox}
        </ApplicationSessionProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}

/** renderInbox 在应用会话里渲染收件箱；换筛选用返回的 show 重新渲染。 */
function renderInbox(inbox: ReactElement) {
  const view = render(<Session inbox={inbox} />);
  return { ...view, show: (next: ReactElement) => view.rerender(<Session inbox={next} />) };
}

/** deferred 是由用例决定何时失败的应答：旧筛选那份什么时候失败不看机器快慢。 */
function deferred() {
  let fail!: (error: unknown) => void;
  const promise = new Promise<never>((_resolve, reject) => { fail = reject; });
  return { promise, fail };
}

/** deferredReply 是由用例决定何时答复的应答。 */
function deferredReply<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

/** summary 是执行标记后的汇总提示。 */
function summary(counts: { applied?: number; rejected?: number; partial?: number; skipped?: number; conflict?: number; failed?: number }, reason?: string) {
  const text = Object.entries({ applied: 0, rejected: 0, partial: 0, skipped: 0, conflict: 0, failed: 0, ...counts })
    .reduce((message, [bucket, count]) => message.replace(`{{${bucket}}}`, String(count)), zhCN['reviewInbox.toast.markedApplied']);
  return reason === undefined ? text : zhCN['reviewInbox.toast.firstFailure'].replace('{{summary}}', text).replace('{{reason}}', reason);
}

function batch(fields: Partial<BatchResult>): BatchResult {
  return { applied: [], rejected: [], partial: [], skipped: [], conflict: [], failed: [], ...fields };
}

function pressed(name: string) {
  return screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';
}

/** serveRows 让 GET /api/rows 按 offset 与 limit 从 rows 里切一页。 */
function serveRows(rows: () => Row[]) {
  return fetchStub().on('GET', '/api/rows', (req) => {
    const offset = Number(req.query.get('offset'));
    const all = rows();
    return { items: all.slice(offset, offset + Number(req.query.get('limit'))), total: all.length };
  });
}

beforeEach(() => {
  catalogWatermark = 0;
  collectionsWatermark = 0;
  reviewsWatermark = 0;
  vi.stubGlobal('EventSource', Source);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('无限滚动', () => {
  it('哨兵一直在视口里时一页接一页加载到底，每页只取一次', async () => {
    const viewport = fakeIntersectionObserver();
    viewport.visible = true;
    const stub = serveRows(() => [1, 2, 3, 4, 5].map((id) => row(id)));

    renderInbox(<Inbox />);

    await screen.findByText('已加载 5 / 5');
    expect(stub.requests('GET', '/api/rows').map((req) => req.query.get('offset'))).toEqual(['0', '2', '4']);
  });
});

describe('标记', () => {
  it('标完跳到下一条待处理的；已加载的里没有，就加载下一页接着找', async () => {
    fakeIntersectionObserver();
    serveRows(() => [row(1), row(2, { status: 'done' }), row(3), row(4)]);
    renderInbox(<Inbox />);
    await screen.findByText('当前：条目1');

    fireEvent.click(screen.getByText('同意 条目1'));

    await screen.findByText('当前：条目3');
    expect(screen.getByText('已加载 4 / 4')).toBeTruthy();
    expect(screen.getByRole('button', { name: '同意 条目1' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('跳过已标记的条目；已处理的条目标不上；再点一次同一个标记就取消，不跳', async () => {
    const viewport = fakeIntersectionObserver();
    serveRows(() => [row(1), row(2, { status: 'done' }), row(3), row(4)]);
    renderInbox(<Inbox />);
    await screen.findByText('已加载 2 / 4');
    await viewport.scrollIntoView();
    await screen.findByText('已加载 4 / 4');

    fireEvent.click(screen.getByText('拒绝 条目3'));
    expect(screen.getByText('当前：条目4')).toBeTruthy();
    fireEvent.click(screen.getByText('条目1'));
    fireEvent.click(screen.getByText('同意 条目1'));
    expect(screen.getByText('当前：条目4')).toBeTruthy();

    fireEvent.click(screen.getByText('同意 条目2'));
    expect(screen.getByRole('button', { name: '同意 条目2' }).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByText('条目1'));
    fireEvent.click(screen.getByText('同意 条目1'));
    expect(screen.getByRole('button', { name: '同意 条目1' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('当前：条目1')).toBeTruthy();
  });
});

describe('执行标记', () => {
  /** loadAll 渲染收件箱并让哨兵一直在视口里，等 count 条都加载出来。 */
  async function loadAll(count: number, inbox = <Inbox />) {
    const viewport = fakeIntersectionObserver();
    viewport.visible = true;
    renderInbox(inbox);
    await screen.findByText(`已加载 ${count} / ${count}`);
  }

  it('一批失败不拦后面的批次：成功的清掉标记，失败的留着，汇总带上第一个失败的原因，最后回到第一页', async () => {
    let rows = [1, 2, 3, 4, 5].map((id) => row(id));
    const stub = serveRows(() => rows)
      .on('POST', '/api/rows/apply', (req) => {
        const { ids } = req.body as { ids: number[] };
        if (ids.includes(1)) return jsonResponse({ code: 'internal', error: '数据库正忙' }, { status: 500 });
        rows = rows.filter((item) => item.id !== 3 && item.id !== 4);
        return batch({ applied: [3], conflict: [4] });
      })
      .on('POST', '/api/rows/reject', jsonResponse({ code: 'internal', error: '另一个原因' }, { status: 500 }));
    await loadAll(5);
    for (const id of [1, 2, 3, 4]) fireEvent.click(screen.getByText(`同意 条目${id}`));
    fireEvent.click(screen.getByText('拒绝 条目5'));

    fireEvent.click(screen.getByText('执行标记'));

    await screen.findByText(summary({ applied: 1, conflict: 1, failed: 3 }, '数据库正忙'));
    expect(stub.requests('POST', /^\/api\/rows\//).map((req) => [req.path, req.body])).toEqual([
      ['/api/rows/apply', { ids: [1, 2] }],
      ['/api/rows/apply', { ids: [3, 4] }],
      ['/api/rows/reject', { ids: [5] }],
    ]);
    await screen.findByText('已加载 3 / 3');
    const afterSubmit = stub.calls.slice(stub.calls.map((req) => req.method).lastIndexOf('POST') + 1);
    expect(afterSubmit.map((req) => req.query.get('offset'))).toEqual(['0', '2']);
    expect([pressed('同意 条目1'), pressed('同意 条目2'), pressed('拒绝 条目5')]).toEqual([true, true, true]);
  });

  it('汇总按 6 个桶各报一个数；服务端判为失败的条目也留着标记', async () => {
    serveRows(() => [1, 2, 3, 4, 5, 6].map((id) => row(id)))
      .on('POST', '/api/rows/apply', (req) => {
        const { ids } = req.body as { ids: number[] };
        if (ids.includes(1)) return batch({ applied: [1], partial: [2] });
        if (ids.includes(3)) return batch({ skipped: [3], conflict: [4] });
        return batch({ failed: [5] });
      })
      .on('POST', '/api/rows/reject', batch({ rejected: [6] }));
    await loadAll(6);
    for (const id of [1, 2, 3, 4, 5]) fireEvent.click(screen.getByText(`同意 条目${id}`));
    fireEvent.click(screen.getByText('拒绝 条目6'));

    fireEvent.click(screen.getByText('执行标记'));

    await screen.findByText(summary({ applied: 1, rejected: 1, partial: 1, skipped: 1, conflict: 1, failed: 1 }));
    // 汇总与回到第一页同一次渲染出现；等重取的几页都落地再看标记。
    await screen.findByText('已加载 6 / 6');
    expect([1, 2, 3, 4, 5].map((id) => pressed(`同意 条目${id}`))).toEqual([false, false, false, false, true]);
    expect(pressed('拒绝 条目6')).toBe(false);
  });

  it('拿不到服务端原因时，汇总说这个收件箱自己的失败文案', async () => {
    serveRows(() => [row(1)]).on('POST', '/api/rows/apply', networkError());
    await loadAll(1);
    fireEvent.click(screen.getByText('同意 条目1'));

    fireEvent.click(screen.getByText('执行标记'));

    await screen.findByText(summary({ failed: 1 }, '执行失败'));
  });

  it('有条目应用或部分应用的批次声明失效，别的批次不声明', async () => {
    serveRows(() => [1, 2, 3, 4, 5].map((id) => row(id))).on('POST', '/api/rows/apply', (req) => {
      const { ids } = req.body as { ids: number[] };
      if (ids.includes(1)) return batch({ applied: [1], skipped: [2] });
      if (ids.includes(3)) return batch({ skipped: [3, 4] });
      return batch({ partial: [5] });
    });
    await loadAll(5);
    for (const id of [1, 2, 3, 4, 5]) fireEvent.click(screen.getByText(`同意 条目${id}`));

    fireEvent.click(screen.getByText('执行标记'));

    await screen.findByText(summary({ applied: 1, partial: 1, skipped: 3 }));
    // 三批里第一批与第三批声明了目录改动：第二批若也声明，目录水位会走到第三次推进。
    expect(catalogWatermark).toBe(2);
  });
  it('执行期间审核区的刷新不打断执行：已提交的批次声明了审核区的失效，后面的批次还在提交时不重取列表', async () => {
    const secondBatch = deferredReply<BatchResult>();
    const stub = serveRows(() => [1, 2, 3, 4].map((id) => row(id)))
      .on('POST', '/api/rows/apply', (req) => {
        const { ids } = req.body as { ids: number[] };
        return ids.includes(1) ? batch({ applied: ids }) : secondBatch.promise;
      });
    await loadAll(4, <Inbox appliedChange={{ areas: ['reviews'] }} />);
    for (const id of [1, 2, 3, 4]) fireEvent.click(screen.getByText(`同意 条目${id}`));
    const loadedBefore = stub.requests('GET', '/api/rows').length;

    fireEvent.click(screen.getByText('执行标记'));

    // 第一批的失效已经渲染到会话里：队列若要因它重取，此刻已经发出了。
    await waitFor(() => expect(reviewsWatermark).toBe(1));
    await act(async () => {});
    expect(stub.requests('POST', '/api/rows/apply')).toHaveLength(2);
    expect(stub.requests('GET', '/api/rows')).toHaveLength(loadedBefore);
    expect(screen.getByText('已加载 4 / 4')).toBeTruthy();

    await act(async () => { secondBatch.resolve(batch({ applied: [3, 4] })); });
    await screen.findByText(summary({ applied: 4 }));
  });
});

describe('最新者胜', () => {
  it('换了筛选就放下旧筛选那份请求，只列新筛选的条目', async () => {
    fakeIntersectionObserver();
    const stub = fetchStub().on('GET', '/api/rows', (req) =>
      req.query.get('filter') === 'b' ? { items: [row(9, { name: '新筛选的条目' })], total: 1 } : hang()(req));
    const { show } = renderInbox(<Inbox filter="a" />);
    await waitFor(() => expect(stub.requests('GET', '/api/rows')).toHaveLength(1));

    show(<Inbox filter="b" />);

    await screen.findByText('新筛选的条目');
    expect(stub.requests('GET', '/api/rows')[0].signal?.aborted).toBe(true);
  });

  it('旧筛选那份迟到失败，不清空新筛选已经列出来的条目', async () => {
    fakeIntersectionObserver();
    const stale = deferred();
    fetchStub().on('GET', '/api/rows', (req) =>
      req.query.get('filter') === 'b' ? { items: [row(9, { name: '新筛选的条目' })], total: 1 } : stale.promise);
    const { show } = renderInbox(<Inbox filter="a" />);
    show(<Inbox filter="b" />);
    await screen.findByText('新筛选的条目');

    await act(async () => { stale.fail(new TypeError('Failed to fetch')); });

    expect(screen.getByText('新筛选的条目')).toBeTruthy();
    expect(screen.getByText('已加载 1 / 1')).toBeTruthy();
    expect(screen.queryByText('加载失败')).toBeNull();
  });

  it('换了筛选，旧筛选的标记清空，换回来也不复活', async () => {
    fakeIntersectionObserver();
    serveRows(() => [row(1), row(2)]);
    const { show } = renderInbox(<Inbox filter="a" />);
    fireEvent.click(await screen.findByText('同意 条目1'));
    expect(pressed('同意 条目1')).toBe(true);

    show(<Inbox filter="b" />);
    await screen.findByText('已加载 2 / 2');
    expect(pressed('同意 条目1')).toBe(false);
    show(<Inbox filter="a" />);
    await screen.findByText('已加载 2 / 2');

    expect(pressed('同意 条目1')).toBe(false);
  });

  it('重新加载回到第一页，标记留着', async () => {
    const viewport = fakeIntersectionObserver();
    let name = '重新加载前的条目';
    const stub = serveRows(() => [row(1, { name }), row(2), row(3)]);
    renderInbox(<Inbox />);
    await screen.findByText('已加载 2 / 3');
    await viewport.scrollIntoView();
    await screen.findByText('已加载 3 / 3');
    fireEvent.click(screen.getByText('同意 条目3'));

    name = '重新加载后的条目';
    fireEvent.click(screen.getByText('重新加载'));

    await screen.findByText('重新加载后的条目');
    expect(screen.getByText('已加载 2 / 3')).toBeTruthy();
    expect(stub.requests('GET', '/api/rows').map((req) => req.query.get('offset'))).toEqual(['0', '2', '0']);
    await viewport.scrollIntoView();
    await screen.findByText('已加载 3 / 3');
    expect(pressed('同意 条目3')).toBe(true);
  });

  it('审核区的刷新重取第一页，目录的刷新不重取', async () => {
    fakeIntersectionObserver();
    let name = '刷新前的条目';
    const stub = serveRows(() => [row(1, { name })]);
    renderInbox(<Inbox />);
    await screen.findByText('刷新前的条目');

    act(() => invalidate({ areas: ['catalog'] }));
    expect(stub.requests('GET', '/api/rows')).toHaveLength(1);

    name = '刷新后的条目';
    act(() => invalidate({ areas: ['reviews'] }));
    await screen.findByText('刷新后的条目');
    expect(stub.requests('GET', '/api/rows')).toHaveLength(2);
  });
});

describe('单条写', () => {
  it('答复算出的权威条目就地替换同 id 那一条：已加载的条数、位置与活动项都不变，也不重取', async () => {
    const viewport = fakeIntersectionObserver();
    const stub = serveRows(() => [1, 2, 3, 4].map((id) => row(id)))
      .on('PUT', '/api/rows/3', (req) => row(3, { name: (req.body as { name: string }).name, status: 'done' }));
    renderInbox(<Inbox />);
    await screen.findByText('已加载 2 / 4');
    await viewport.scrollIntoView();
    await screen.findByText('已加载 4 / 4');
    fireEvent.click(screen.getByText('条目3'));

    fireEvent.click(screen.getByText('改名'));

    await screen.findByText('已改名：改过的名字');
    expect(screen.getByText('当前：改过的名字')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent?.split('同意')[0])).toEqual(['条目1', '条目2', '改过的名字', '条目4', '']);
    expect(stub.requests('GET', '/api/rows')).toHaveLength(2);
  });

  it('写提交后广播它声明的失效', async () => {
    fakeIntersectionObserver();
    serveRows(() => [row(1)]).on('PUT', '/api/rows/1', row(1, { name: '改过的名字' }));
    renderInbox(<Inbox />);
    await screen.findByText('当前：条目1');

    fireEvent.click(screen.getByText('改名'));

    await screen.findByText('已改名：改过的名字');
    expect(collectionsWatermark).toBe(1);
  });

  it('换了筛选之后才答复的写不碰新筛选的列表', async () => {
    fakeIntersectionObserver();
    const reply = deferredReply<Row>();
    fetchStub()
      .on('GET', '/api/rows', (req) => ({ items: [row(1, { name: req.query.get('filter') === 'b' ? '新筛选的条目' : '条目1' })], total: 1 }))
      .on('PUT', '/api/rows/1', () => reply.promise);
    const { show } = renderInbox(<Inbox filter="a" />);
    fireEvent.click(await screen.findByText('改名'));
    show(<Inbox filter="b" />);
    await screen.findByText('当前：新筛选的条目');

    await act(async () => { reply.resolve(row(1, { name: '改过的名字' })); });

    expect(screen.getByText('当前：新筛选的条目')).toBeTruthy();
    expect(screen.queryByText('已改名：改过的名字')).toBeNull();
  });
});
