import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REQUEST_TIMEOUT_MS } from '../../api/http';
import { fetchStub, hang, jsonResponse, STUB_CSRF_TOKEN, STUB_LOCALE, type FetchStub } from '../../test/fetchStub';
import {
  buildBulkSyncItems,
  buildFallbackProgressBody,
  clearQueuedOfflineProgress,
  deleteQueuedOfflineProgress,
  getQueuedOfflineProgress,
  listQueuedOfflineProgress,
  queueOfflineProgress,
  reconcileOfflineOwner,
  releaseOfflineOwner,
  syncQueuedOfflineProgress,
} from '../../features/offline/offlineReader';

describe('offline progress payload builders', () => {
  it('bulk items carry updated_at and drop invalid book ids', () => {
    expect(
      buildBulkSyncItems([
        { bookId: '42', page: 5, updatedAt: 'T1' },
        { bookId: 'not-a-number', page: 1, updatedAt: 'T2' },
      ]),
    ).toEqual([{ book_id: 42, page: 5, updated_at: 'T1' }]);
  });

  // 回归：单本回退必须带 updated_at，否则 bulk 端点不可用时会把服务端较新的跨设备进度覆盖回退。
  it('per-book fallback body carries updated_at', () => {
    expect(buildFallbackProgressBody({ bookId: '42', page: 5, updatedAt: 'T1' })).toEqual({
      page: 5,
      updated_at: 'T1',
    });
  });

  it('bulk builder returns an empty list for an empty queue', () => {
    expect(buildBulkSyncItems([])).toEqual([]);
  });

  it('bulk builder drops non-positive and non-finite book ids', () => {
    expect(
      buildBulkSyncItems([
        { bookId: '0', page: 1, updatedAt: 'T0' },
        { bookId: '-3', page: 2, updatedAt: 'Tn' },
        { bookId: '', page: 3, updatedAt: 'Te' },
        { bookId: '7', page: 4, updatedAt: 'T7' },
      ]),
    ).toEqual([{ book_id: 7, page: 4, updated_at: 'T7' }]);
  });

  it('bulk builder preserves page 0 and does not leak the title field', () => {
    expect(
      buildBulkSyncItems([{ bookId: '9', page: 0, updatedAt: 'T9', title: 'Nine' }]),
    ).toEqual([{ book_id: 9, page: 0, updated_at: 'T9' }]);
  });

  it('fallback body preserves page 0 and omits the title', () => {
    expect(buildFallbackProgressBody({ bookId: '9', page: 0, updatedAt: 'T9', title: 'Nine' })).toEqual({
      page: 0,
      updated_at: 'T9',
    });
  });
});

function memStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
}

const KEY = 'manga-manager:offline-progress';

describe('syncQueuedOfflineProgress', () => {
  const BULK = '/api/books/bulk-progress/sync';
  const PER_BOOK = /^\/api\/books\/\d+\/progress$/;
  let ls: ReturnType<typeof memStorage>;
  let stub: FetchStub;
  beforeEach(() => {
    ls = memStorage();
    vi.stubGlobal('window', { localStorage: ls });
    vi.stubGlobal('localStorage', ls);
    vi.stubGlobal('navigator', { onLine: true });
    stub = fetchStub();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const queue = (entries: Record<string, unknown>) => ls.setItem(KEY, JSON.stringify(entries));
  const remaining = () => Object.keys(JSON.parse(ls.getItem(KEY) || '{}'));
  const failure = () => jsonResponse({ error: 'unavailable' }, { status: 503 });
  // gated 让一条路由的应答由测试决定何时给出，用来制造「回执迟到」。
  const gated = () => {
    const gate = Promise.withResolvers<Response>();
    return { gate, reply: () => gate.promise };
  };

  // 这两个端点是 POST，服务端 authGate 强制校验 X-CSRF-Token，缺了它离线进度会全部 403、永远同步不回去；
  // 语言头让服务端按界面语言答复。
  it('sends the CSRF and locale headers on both the bulk and the per-book sync requests', async () => {
    queue({ '42': { bookId: '42', page: 5, updatedAt: '2020-01-01T00:00:00Z' } });
    stub.on('POST', BULK, {}).on('POST', PER_BOOK, {}); // bulk：结果为空 → 逐本回退

    await syncQueuedOfflineProgress();

    expect(stub.calls.map((req) => req.path)).toEqual([BULK, '/api/books/42/progress']);
    for (const req of stub.calls) {
      expect(req.headers.get('X-CSRF-Token')).toBe(STUB_CSRF_TOKEN);
      expect(req.headers.get('X-App-Locale')).toBe(STUB_LOCALE);
      expect(req.headers.get('Content-Type')).toBe('application/json');
    }
  });

  it('gives up on a server that never answers after the request timeout, and keeps the queue', async () => {
    vi.useFakeTimers();
    queue({ '42': { bookId: '42', page: 5, updatedAt: '2020-01-01T00:00:00Z' } });
    stub.on('POST', BULK, hang()).on('POST', PER_BOOK, hang());

    const syncing = syncQueuedOfflineProgress();
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS); // bulk 超时 → 逐本回退
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS); // 逐本也超时

    await expect(syncing).resolves.toEqual({ synced: 0, failed: 1, remaining: 1 });
    expect(stub.calls.map((req) => req.signal?.aborted)).toEqual([true, true]);
    expect(remaining()).toEqual(['42']);
  });

  // 回归 (bug: results 为空即清空队列)：bulk 返回 200 但结果不可解析时不能删队列，应逐本回退。
  it('does not drop the queue when bulk returns 200 with an unparseable body; falls back per-book', async () => {
    queue({ '42': { bookId: '42', page: 5, updatedAt: '2020-01-01T00:00:00Z' } });
    stub.on('POST', BULK, new Response('blank', { status: 200 })).on('POST', PER_BOOK, {});

    const res = await syncQueuedOfflineProgress();

    const [fallback] = stub.requests('POST', PER_BOOK);
    expect(fallback.path).toBe('/api/books/42/progress');
    expect(fallback.body).toEqual({ page: 5, updated_at: '2020-01-01T00:00:00Z' });
    expect(res.synced).toBe(1);
    expect(remaining()).toEqual([]);
  });

  it('keeps the queue when bulk is unconfirmed AND the per-book fallback fails (no data loss)', async () => {
    queue({ '42': { bookId: '42', page: 5, updatedAt: '2020-01-01T00:00:00Z' } });
    stub.on('POST', BULK, null).on('POST', PER_BOOK, jsonResponse({ error: 'boom' }, { status: 500 }));

    const res = await syncQueuedOfflineProgress();

    expect(res.synced).toBe(0);
    expect(res.remaining).toBe(1);
    expect(remaining()).toEqual(['42']); // NOT dropped
  });

  it('drains only per-book successes reported by the bulk endpoint', async () => {
    queue({
      '42': { bookId: '42', page: 5, updatedAt: 'T1' },
      '43': { bookId: '43', page: 9, updatedAt: 'T2' },
    });
    stub.on('POST', BULK, { results: [{ book_id: 42, status: 'updated' }] }); // 43 not reported => kept

    const res = await syncQueuedOfflineProgress();

    expect(stub.calls).toHaveLength(1); // bulk confirmed, no fallback
    expect(res.synced).toBe(1);
    expect(remaining()).toEqual(['43']);
  });

  it('does not touch the network when offline and reports what is still queued', async () => {
    queue({
      '42': { bookId: '42', page: 5, updatedAt: 'T1' },
      '43': { bookId: '43', page: 9, updatedAt: 'T2' },
    });
    vi.stubGlobal('navigator', { onLine: false });

    const res = await syncQueuedOfflineProgress();

    expect(stub.calls).toHaveLength(0);
    expect(res).toEqual({ synced: 0, failed: 0, remaining: 2 });
    expect(remaining().sort()).toEqual(['42', '43']);
  });

  it.each(['bulk', 'fallback', 'bulk-failure', 'fallback-failure'])('keeps newer queued facts when a late %s response confirms the old fact', async (transport) => {
    queueOfflineProgress('42', 5, 'Book', '2026-10-20T10:00:00Z');
    const late = gated();
    if (transport.startsWith('fallback')) stub.on('POST', BULK, failure()).on('POST', PER_BOOK, late.reply);
    else stub.on('POST', BULK, late.reply).on('POST', PER_BOOK, failure());
    const syncing = syncQueuedOfflineProgress();
    await vi.waitFor(() => expect(stub.calls).toHaveLength(transport.startsWith('fallback') ? 2 : 1));
    queueOfflineProgress('42', 9, 'Book', '2026-10-20T11:00:00Z');
    queueOfflineProgress('43', 3, 'Other', '2026-10-20T11:30:00Z');
    late.gate.resolve(transport.endsWith('failure') ? failure() : jsonResponse({ results: [{ book_id: 42, status: 'updated' }] }));
    const result = await syncing;
    expect(getQueuedOfflineProgress('42')?.page).toBe(9);
    expect(getQueuedOfflineProgress('43')?.page).toBe(3);
    expect(result.remaining).toBe(2);
  });
  it.each(['bulk-success', 'bulk-failure', 'fallback-failure', 'logout'])('stops the old owner sync after %s returns late', async (scenario) => {
    reconcileOfflineOwner(1);
    queueOfflineProgress('42', 5, 'Old', '2026-10-20T10:00:00Z');
    queueOfflineProgress('43', 6, 'Old second', '2026-10-20T10:01:00Z');
    const late = gated();
    if (scenario === 'fallback-failure') stub.on('POST', BULK, failure()).on('POST', PER_BOOK, late.reply);
    else stub.on('POST', BULK, late.reply);
    const syncing = syncQueuedOfflineProgress();
    await vi.waitFor(() => expect(stub.calls).toHaveLength(scenario === 'fallback-failure' ? 2 : 1));
    if (scenario === 'logout') releaseOfflineOwner();
    else {
      reconcileOfflineOwner(2);
      queueOfflineProgress('42', 9, 'New', '2026-10-20T11:00:00Z');
    }
    late.gate.resolve(scenario === 'bulk-success' ? jsonResponse({ results: [{ book_id: 42, status: 'updated' }] }) : failure());
    await syncing;
    expect(stub.calls).toHaveLength(scenario === 'fallback-failure' ? 2 : 1);
    expect(listQueuedOfflineProgress().map((item) => item.page)).toEqual(scenario === 'logout' ? [] : [9]);
  });
  it('retains a new same-tick queue fact and sends one stable identity through fallback and retry', async () => {
    queueOfflineProgress('42', 5, 'Book', '2026-10-20T10:00:00Z');
    const late = gated();
    stub.on('POST', BULK, failure()).on('POST', PER_BOOK, late.reply);
    const syncing = syncQueuedOfflineProgress();
    await vi.waitFor(() => expect(stub.calls).toHaveLength(2));
    const fact = (index: number) => {
      const body = stub.calls[index].body as { items?: { fact_id?: string }[]; fact_id?: string };
      return body.items ? body.items[0].fact_id : body.fact_id;
    };
    expect(fact(0)).toEqual(expect.any(String));
    expect(fact(1)).toBe(fact(0));
    queueOfflineProgress('42', 5, 'Book', '2026-10-20T10:00:00Z');
    late.gate.resolve(jsonResponse({}));
    await syncing;
    expect(getQueuedOfflineProgress('42')).not.toBeNull();
    stub.on('POST', PER_BOOK, failure());
    await syncQueuedOfflineProgress();
    expect(fact(2)).not.toBe(fact(0));
    expect(fact(3)).toBe(fact(2));
  });
  it('short-circuits without fetching when the queue is empty', async () => {
    const res = await syncQueuedOfflineProgress();

    expect(stub.calls).toHaveLength(0);
    expect(res).toEqual({ synced: 0, failed: 0, remaining: 0 });
  });
});

describe('offline progress queue read/write/list', () => {
  let ls: ReturnType<typeof memStorage>;
  beforeEach(() => {
    ls = memStorage();
    vi.stubGlobal('window', { localStorage: ls });
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const PROGRESS = 'manga-manager:offline-progress';
  const BOOKS = 'manga-manager:offline-books';
  const readQueue = () => JSON.parse(ls.getItem(PROGRESS) || '{}') as Record<string, { page: number }>;

  it('round-trips a queued entry and reads it back by book id', () => {
    queueOfflineProgress('42', 5, 'Book 42');
    const got = getQueuedOfflineProgress('42');
    expect(got?.bookId).toBe('42');
    expect(got?.page).toBe(5);
    expect(got?.title).toBe('Book 42');
    expect(typeof got?.updatedAt).toBe('string');
  });

  it('returns null for a book id that was never queued', () => {
    expect(getQueuedOfflineProgress('nope')).toBeNull();
  });

  // 去重：同一 bookId 多次入队只保留一条，页码被最新写入覆盖。
  it('dedupes by book id, keeping only the latest page for that book', () => {
    queueOfflineProgress('42', 5);
    queueOfflineProgress('42', 12);
    queueOfflineProgress('43', 1);
    const q = readQueue();
    expect(Object.keys(q).sort()).toEqual(['42', '43']);
    expect(q['42'].page).toBe(12);
    expect(getQueuedOfflineProgress('42')?.page).toBe(12);
  });

  // listQueuedOfflineProgress 按 updatedAt 倒序，并在缺省 title 时回填离线书目元数据里的标题。
  it('lists newest-first and backfills missing titles from cached book meta', () => {
    ls.setItem(
      PROGRESS,
      JSON.stringify({
        '42': { bookId: '42', page: 5, updatedAt: '2020-01-01T00:00:00Z' },
        '43': { bookId: '43', page: 9, updatedAt: '2020-03-01T00:00:00Z', title: 'Explicit' },
      }),
    );
    ls.setItem(BOOKS, JSON.stringify({ '42': { title: 'From Meta' } }));

    const list = listQueuedOfflineProgress();

    expect(list.map((i) => i.bookId)).toEqual(['43', '42']); // 43 is newer -> first
    expect(list[0].title).toBe('Explicit'); // own title wins over meta
    expect(list[1].title).toBe('From Meta'); // missing title backfilled from meta
  });

  it('deletes a single queued entry and clears the whole queue', () => {
    queueOfflineProgress('42', 5);
    queueOfflineProgress('43', 9);

    deleteQueuedOfflineProgress('42');
    expect(Object.keys(readQueue())).toEqual(['43']);

    clearQueuedOfflineProgress();
    expect(readQueue()).toEqual({});
  });
});
