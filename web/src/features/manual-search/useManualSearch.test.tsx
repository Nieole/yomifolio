/**
 * @vitest-environment jsdom
 *
 * 守手动搜索会话的统一行为表：空关键词不发请求；初次搜索与重搜都默认选中第一条；没有候选时弹窗显示空状态、
 * 不弹提示；offset 只在成功后写入；只在成功后关弹窗，失败时弹窗与选中项保留；LLM 来源直接生成提案。
 * 另守两条应用路径（目录来源记为识别、其它来源形成提案）、最新者胜与失败文案。
 */

import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, screen } from '@testing-library/react';

import type { OwnerIdentification, SeriesIdentification, TagView } from '../../api/generated';
import { ToastProvider } from '../../components/ToastProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ApplicationSessionProvider, useLibraryRefresh } from '../../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse, networkError, responseHandled, type FetchStub, type StubReply } from '../../test/fetchStub';
import { scrapeCandidates, scrapeResult, seriesMetadata, seriesView } from '../../test/fixtures';
import { refusal } from '../../test/libraryFixtures';
import { useManualSearch, type ManualSearch, type ManualSearchOutcome } from './useManualSearch';

// 应用会话连推送流用的 EventSource 桩：这里只需要它能建起来。
class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

// reviews 区域的刷新水位：声明的失效广播出去，它就前进。
let reviewsWatermark = 0;
function ReviewsObserver() {
  reviewsWatermark = useLibraryRefresh({ area: 'reviews' });
  return null;
}

function wrapper({ children }: PropsWithChildren) {
  return (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <ApplicationSessionProvider identity="1:admin" isAdmin>
          <ReviewsObserver />
          {children}
        </ApplicationSessionProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}

const SERIES = seriesView(5, { name: 'monster-dir', title: 'Monster', summary: '已有简介', locked_fields: 'summary,tags' });
const TAGS: TagView[] = [{ id: 1, name: '悬疑' }];
const SUBJECT = { series: SERIES, tags: TAGS };

const FIRST = seriesMetadata('怪物', 7, { SourceURL: 'https://bgm.tv/subject/7' });
const SECOND = seriesMetadata('怪物 完全版', 8);

const IDENTIFICATION: SeriesIdentification = { series_id: 5, library_id: 1, status: 'unidentified', conclusions: [], excluded_candidates: [] };

const SEARCH = '/api/series/5/scrape-search';
const SCRAPE_APPLY = '/api/series/5/scrape-apply';
const SCRAPE = '/api/series/5/scrape';
const PICK = '/api/identification/series/5/conclusions/bangumi';
const TAGS_READ = '/api/series/5/tags';

// 不能记为识别的来源（老后端或自定义来源）：挑中的条目形成提案。
const PLAIN_SOURCE = 'legacy';

const PICKED: OwnerIdentification = { identification: { ...IDENTIFICATION, status: 'identified' }, operation_id: 'op-1' };

/** 页面上此刻显示的提示文案。 */
function toasts(): string[] {
  return Array.from(screen.getByRole('status').querySelectorAll('span'), (span) => span.textContent ?? '');
}

let stub: FetchStub;

function setup() {
  const onOutcome = vi.fn<(outcome: ManualSearchOutcome) => void>();
  const view = renderHook(() => useManualSearch({ onOutcome }), { wrapper });
  return { ...view, onOutcome };
}

beforeEach(() => {
  vi.stubGlobal('EventSource', Source);
  stub = fetchStub()
    .on('GET', SEARCH, scrapeCandidates([FIRST, SECOND], { total: 25, next_offset: 20 }))
    .on('GET', '/api/identification/series/5', IDENTIFICATION);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('打开', () => {
  it('searches the source for the series title and opens on the first page with the first candidate selected', async () => {
    const { result } = setup();

    await act(() => result.current.start(SUBJECT, 'bangumi'));

    const [req] = stub.requests('GET', SEARCH);
    expect(Object.fromEntries(req.query)).toEqual({ provider: 'bangumi', q: 'Monster', offset: '0' });
    expect(result.current).toMatchObject({
      open: true,
      source: 'bangumi',
      series: SERIES,
      tags: TAGS,
      identification: IDENTIFICATION,
      query: 'Monster',
      results: [FIRST, SECOND],
      selected: FIRST,
      offset: 0,
      total: 25,
      nextOffset: 20,
      busy: false,
    });
    // 锁定字段取系列已保存的值。
    expect([...result.current.lockedFields]).toEqual(['summary', 'tags']);
  });

  it('reads the series tags alongside the candidates when the caller has none', async () => {
    stub.on('GET', TAGS_READ, TAGS);
    const { result } = setup();

    await act(() => result.current.start({ series: SERIES }, PLAIN_SOURCE));

    expect(stub.requests('GET', TAGS_READ)).toHaveLength(1);
    expect(result.current).toMatchObject({ open: true, series: SERIES, tags: TAGS, results: [FIRST, SECOND], selected: FIRST });
  });

  it('still opens, comparing against no tags, when the tags cannot be read', async () => {
    stub.on('GET', TAGS_READ, networkError());
    const { result } = setup();

    await act(() => result.current.start({ series: SERIES }, PLAIN_SOURCE));

    expect(result.current).toMatchObject({ open: true, tags: [], results: [FIRST, SECOND] });
    expect(toasts()).toEqual([]);
  });

  it('searches by the series name when the series has no title', async () => {
    const { result } = setup();

    await act(() => result.current.start({ series: { ...SERIES, title: null }, tags: [] }, PLAIN_SOURCE));

    expect(stub.requests('GET', SEARCH)[0].query.get('q')).toBe('monster-dir');
    expect(result.current.query).toBe('monster-dir');
    // 不是目录来源：不读识别。
    expect(stub.requests('GET', '/api/identification/series/5')).toHaveLength(0);
  });

  it('opens on its empty state, without a toast, when the source has no candidates', async () => {
    stub.on('GET', SEARCH, scrapeCandidates([]));
    const { result } = setup();

    await act(() => result.current.start(SUBJECT, 'bangumi'));

    expect(result.current).toMatchObject({ open: true, results: [], selected: null, total: 0, nextOffset: null });
    expect(toasts()).toEqual([]);
  });

  it('stays closed when the first search fails', async () => {
    stub.on('GET', SEARCH, jsonResponse(refusal('metadata_source_unreachable', '连不上元数据来源'), { status: 500 }));
    const { result } = setup();

    await act(() => result.current.start(SUBJECT, 'bangumi'));

    expect(result.current.open).toBe(false);
    expect(result.current.busy).toBe(false);
  });
});

describe('重搜', () => {
  async function opened() {
    const view = setup();
    await act(() => view.result.current.start(SUBJECT, 'bangumi'));
    return view;
  }

  it('sends no request for a blank keyword', async () => {
    const { result } = await opened();

    act(() => result.current.setQuery('   '));
    await act(() => result.current.search(0));

    expect(stub.requests('GET', SEARCH)).toHaveLength(1);
    expect(result.current.results).toEqual([FIRST, SECOND]);
  });

  it('selects the first candidate of the new page and writes the offset only once the page answers', async () => {
    const { result } = await opened();
    act(() => result.current.select(SECOND));
    const pending = Promise.withResolvers<Response>();
    stub.on('GET', SEARCH, () => pending.promise);
    const NEXT = seriesMetadata('怪物 续篇', 9);

    act(() => result.current.setQuery('怪物 & 续'));
    let searching!: Promise<void>;
    act(() => {
      searching = result.current.search(20);
    });
    const [, req] = stub.requests('GET', SEARCH);
    expect(Object.fromEntries(req.query)).toEqual({ provider: 'bangumi', q: '怪物 & 续', offset: '20' });
    expect(result.current).toMatchObject({ busy: true, offset: 0, selected: SECOND });

    await act(async () => {
      pending.resolve(jsonResponse(scrapeCandidates([NEXT], { offset: 20, total: 21 })));
      await searching;
    });

    expect(result.current).toMatchObject({ busy: false, results: [NEXT], selected: NEXT, offset: 20, total: 21, nextOffset: null });
    expect(toasts()).toEqual([]);
  });

  it('keeps the page, the offset and the selection when a re-search fails', async () => {
    const { result } = await opened();
    act(() => result.current.select(SECOND));
    stub.on('GET', SEARCH, networkError());

    await act(() => result.current.search(20));

    expect(result.current).toMatchObject({ open: true, busy: false, results: [FIRST, SECOND], selected: SECOND, offset: 0, nextOffset: 20 });
  });

  it('keeps the latest re-search when an earlier one answers after it', async () => {
    const { result } = await opened();
    const late = Promise.withResolvers<Response>();
    const LATEST = seriesMetadata('怪物 续篇', 9);
    stub.on('GET', SEARCH, (req) => (req.query.get('q') === '旧的关键词' ? late.promise : scrapeCandidates([LATEST])));

    act(() => result.current.setQuery('旧的关键词'));
    let earlier!: Promise<void>;
    act(() => {
      earlier = result.current.search(0);
    });
    act(() => result.current.setQuery('新的关键词'));
    await act(() => result.current.search(0));
    expect(result.current.selected).toEqual(LATEST);

    const [stale] = stub.requests('GET', SEARCH).filter((req) => req.query.get('q') === '旧的关键词');
    await act(async () => {
      late.resolve(jsonResponse(scrapeCandidates([FIRST, SECOND])));
      await responseHandled(stale);
      await earlier;
    });

    expect(result.current).toMatchObject({ results: [LATEST], selected: LATEST, busy: false });
    expect(toasts()).toEqual([]);
  });

  it('drops a re-search still in flight when the dialog closes', async () => {
    const { result } = await opened();
    stub.on('GET', SEARCH, () => new Promise(() => {}));
    act(() => {
      void result.current.search(20);
    });
    const [, req] = stub.requests('GET', SEARCH);

    act(() => result.current.close());

    expect(req.signal?.aborted).toBe(true);
    expect(result.current).toMatchObject({ open: false, busy: false, results: [], selected: null });
  });
});

describe('应用', () => {
  async function opened(source: string) {
    const view = setup();
    await act(() => view.result.current.start(SUBJECT, source));
    return view;
  }

  it('records a pick from a catalogue source as the owner identification, then closes and hands over the outcome', async () => {
    stub.on('PUT', PICK, PICKED);
    const { result, onOutcome } = await opened('bangumi');
    const watermark = reviewsWatermark;

    await act(() => result.current.apply(SECOND));

    expect(stub.requests('PUT', PICK).map((req) => req.body)).toEqual([{ result: SECOND }]);
    expect(stub.requests('POST', /^\/api\/series\//)).toHaveLength(0);
    expect(result.current.open).toBe(false);
    expect(toasts()).toEqual([zhCN['identification.pick.identified']]);
    expect(onOutcome).toHaveBeenCalledWith({ kind: 'identified', seriesId: 5, result: PICKED });
    expect(reviewsWatermark).toBeGreaterThan(watermark);
  });

  it('turns a pick from another source into a proposal, then closes and hands over the outcome', async () => {
    stub.on('POST', SCRAPE_APPLY, scrapeResult('queued', { field_count: 3 }));
    const { result, onOutcome } = await opened(PLAIN_SOURCE);
    const watermark = reviewsWatermark;

    await act(() => result.current.apply(FIRST));

    const [req] = stub.requests('POST', SCRAPE_APPLY);
    expect(req.query.get('provider')).toBe(PLAIN_SOURCE);
    expect(req.body).toEqual(FIRST);
    expect(stub.requests('PUT', /^\/api\/identification\//)).toHaveLength(0);
    expect(result.current.open).toBe(false);
    expect(toasts()).toEqual(['已加入元数据审核队列，待确认字段 3 项']);
    expect(onOutcome).toHaveBeenCalledWith({ kind: 'proposed', seriesId: 5, result: scrapeResult('queued', { field_count: 3 }) });
    expect(reviewsWatermark).toBeGreaterThan(watermark);
  });

  it('leaves the review queue alone when nothing was queued', async () => {
    stub.on('POST', SCRAPE_APPLY, scrapeResult('all_locked'));
    const { result, onOutcome } = await opened(PLAIN_SOURCE);
    const watermark = reviewsWatermark;

    await act(() => result.current.apply(FIRST));

    expect(toasts()).toEqual([zhCN['series.toast.scrapeAllLocked']]);
    expect(onOutcome).toHaveBeenCalledWith({ kind: 'proposed', seriesId: 5, result: scrapeResult('all_locked') });
    expect(reviewsWatermark).toBe(watermark);
  });

  it.each([
    ['an identification', 'bangumi', 'PUT', PICK],
    ['a proposal', PLAIN_SOURCE, 'POST', SCRAPE_APPLY],
  ])('keeps the dialog and the selection when %s fails', async (_name, source, method, path) => {
    stub.on(method, path, networkError());
    const { result, onOutcome } = await opened(source);
    act(() => result.current.select(SECOND));
    const watermark = reviewsWatermark;

    await act(() => result.current.apply(SECOND));

    expect(result.current).toMatchObject({ open: true, busy: false, results: [FIRST, SECOND], selected: SECOND });
    expect(onOutcome).not.toHaveBeenCalled();
    expect(reviewsWatermark).toBe(watermark);
  });
});

describe('LLM', () => {
  it('generates a proposal directly without opening the dialog', async () => {
    stub.on('POST', SCRAPE, scrapeResult('queued', { field_count: 2 }));
    const { result, onOutcome } = setup();
    const watermark = reviewsWatermark;

    await act(() => result.current.start(SUBJECT, 'llm'));

    expect(stub.requests('POST', SCRAPE).map((req) => req.body)).toEqual([{ provider: 'llm' }]);
    expect(stub.requests('GET', SEARCH)).toHaveLength(0);
    expect(result.current.open).toBe(false);
    expect(toasts()).toEqual(['已加入元数据审核队列，待确认字段 2 项']);
    expect(onOutcome).toHaveBeenCalledWith({ kind: 'proposed', seriesId: 5, result: scrapeResult('queued', { field_count: 2 }) });
    expect(reviewsWatermark).toBeGreaterThan(watermark);
  });
});

// 失败文案照 web/SPEC.md：服务端给了原因就只显示原因，拿不到答复就显示这项操作自己的失败文案。
describe('失败文案', () => {
  interface Operation {
    name: string;
    method: string;
    path: string;
    fallback: string;
    run: (session: () => ManualSearch) => Promise<void>;
  }

  const startThen = (source: string, next: (session: ManualSearch) => Promise<void>) => async (session: () => ManualSearch) => {
    await act(() => session().start(SUBJECT, source));
    await act(() => next(session()));
  };

  const OPERATIONS: Operation[] = [
    { name: 'the first search', method: 'GET', path: SEARCH, fallback: zhCN['series.toast.searchFailed'], run: async (session) => act(() => session().start(SUBJECT, 'bangumi')) },
    { name: 'a re-search', method: 'GET', path: SEARCH, fallback: zhCN['series.toast.searchFailed'], run: startThen('bangumi', (session) => session.search(20)) },
    { name: 'the LLM proposal', method: 'POST', path: SCRAPE, fallback: zhCN['series.toast.scrapeFailed'], run: async (session) => act(() => session().start(SUBJECT, 'llm')) },
    { name: 'a proposal', method: 'POST', path: SCRAPE_APPLY, fallback: zhCN['series.toast.applyMetadataFailed'], run: startThen(PLAIN_SOURCE, (session) => session.apply(FIRST)) },
    { name: 'an identification', method: 'PUT', path: PICK, fallback: zhCN['identification.pick.failed'], run: startThen('bangumi', (session) => session.apply(FIRST)) },
  ];

  const REASON = '元数据来源限制了请求频率：请过一会再试。';
  const ANSWERS: Array<[string, () => StubReply, (op: Operation) => string]> = [
    ['the server reason', () => jsonResponse(refusal('metadata_source_rate_limited', REASON), { status: 500 }), () => REASON],
    ['the operation fallback when no answer arrives', () => networkError(), (op) => op.fallback],
  ];

  describe.each(OPERATIONS)('$name', (op) => {
    it.each(ANSWERS)('says %s, once', async (_name, reply, expected) => {
      const { result } = setup();
      // 先让它之前的那一步成功，再让这一步失败：重搜的路由与打开时同一条，后注册的优先。
      let calls = 0;
      stub.on(op.method, op.path, (req) => {
        calls += 1;
        const failing = op.name === 'a re-search' ? req.query.get('offset') === '20' : true;
        if (!failing) return scrapeCandidates([FIRST, SECOND]);
        const answer = reply();
        return typeof answer === 'function' ? answer(req) : answer;
      });

      await op.run(() => result.current);

      expect(calls).toBeGreaterThan(0);
      expect(toasts()).toEqual([expected(op)]);
    });
  });
});
