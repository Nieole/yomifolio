/**
 * @vitest-environment jsdom
 *
 * 本文件守卫「刮削弹窗里的候选与对比列，永远属于弹窗此刻指向的那个系列」。
 * 资料库页只禁用发起刮削的那张卡片，用户可以在 A 的请求在飞时再对 B 点一次；破了的话
 * 弹窗指向 B、候选却是 A 的，用户挑一条应用就给 B 生成了一条属于 A 的提案。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { fetchStub, jsonResponse, networkError, responseHandled, type FetchStub, type StubHandler, type StubRequest } from '../../../test/fetchStub';
import { refusal } from '../../../test/libraryFixtures';
import type { ScrapeCandidates, SeriesListItem, SeriesMetadata, SeriesView, TagView } from '../../../api/generated';
import { scrapeCandidates, scrapeResult, seriesListItem, seriesMetadata, seriesView } from '../../../test/fixtures';
import { useSeriesScraping } from './useSeriesScraping';

// 提示文案按键名原样交回，好断言拼出来的那句话。
vi.mock('../../../i18n/LocaleProvider', () => {
  const t = (key: string) => key;
  return { useI18n: () => ({ t }) };
});

function makeCard(id: number): SeriesListItem {
  return seriesListItem(id);
}

/** 系列详情锁着的字段按 id 取，没登记的系列什么都不锁。 */
let lockedBySeries: Record<number, string> = {};

function makeDetail(id: number): SeriesView {
  return seriesView(id, { locked_fields: lockedBySeries[id] ?? null });
}

function makeCandidate(title: string): SeriesMetadata {
  return seriesMetadata(title, 1, { OriginalTitle: title });
}

function bodyFor(url: string): SeriesView | TagView[] | ScrapeCandidates {
  const id = Number(/^\/api\/series\/(?:info\/)?(\d+)/.exec(url)?.[1]);
  if (url.includes('/scrape-search')) return scrapeCandidates([makeCandidate(`系列${id}候选`)]);
  if (url.includes('/tags')) return [{ id, name: `标签${id}` }];
  return makeDetail(id);
}

// 每个 GET 都挂起，由用例决定哪个系列的响应先到——这就是本文件要复现的那个顺序。
interface PendingRequest {
  url: string;
  req: StubRequest;
  settle: () => void;
}

let pending: PendingRequest[] = [];
let stub: FetchStub;

const SERIES_READS = [/^\/api\/series\/info\/\d+$/, /^\/api\/series\/\d+\/tags$/, /^\/api\/series\/\d+\/scrape-search$/];
const SCRAPE_APPLY = /^\/api\/series\/\d+\/scrape-apply$/;
const IDENTIFICATION = /^\/api\/identification\//;

function onSeriesReads(reply: StubHandler) {
  for (const path of SERIES_READS) stub.on('GET', path, reply);
}

function mockGet() {
  onSeriesReads((req) => new Promise((resolve) => {
    pending.push({ url: req.path, req, settle: () => resolve(bodyFor(req.path)) });
  }));
}

/** 放行某个系列此刻在飞的全部请求，模拟它的响应到达。 */
async function deliver(seriesId: number) {
  const matcher = new RegExp(`^/api/series/(info/)?${seriesId}(?![0-9])`);
  const hits = pending.filter((p) => matcher.test(p.url));
  pending = pending.filter((p) => !matcher.test(p.url));
  await act(async () => {
    hits.forEach((p) => p.settle());
    await Promise.all(hits.map((p) => responseHandled(p.req)));
  });
}

function renderScraping() {
  const onError = vi.fn();
  const onApplied = vi.fn();
  const view = renderHook(() => useSeriesScraping({ onApplied, onError, onIdentified: vi.fn() }));
  return { ...view, onError, onApplied };
}

beforeEach(() => {
  stub = fetchStub();
});

afterEach(() => {
  pending = [];
  lockedBySeries = {};
});

/** 发出的刮削应用请求：路径带查询串，连同请求体。 */
function scrapeApplies() {
  return stub.requests('POST', SCRAPE_APPLY).map((req) => [`${req.path}${req.url.search}`, req.body]);
}

describe('useSeriesScraping 并发刮削', () => {
  it('A 的响应晚于 B 到达时，弹窗里的候选与对比列仍属于 B', async () => {
    mockGet();
    stub.on('POST', SCRAPE_APPLY, scrapeResult('queued'));
    const { result } = renderScraping();

    await act(async () => {
      void result.current.startScrape(makeCard(1), 'p1');
    });
    await act(async () => {
      void result.current.startScrape(makeCard(2), 'p2');
    });

    await deliver(2);
    await deliver(1);

    expect(result.current.scrapingSeries?.id).toBe(2);
    expect(result.current.scrapeSeriesDetail?.id).toBe(2);
    expect(result.current.scrapeSearchResults.map((r) => r.Title)).toEqual(['系列2候选']);
    expect(result.current.scrapeCurrentTags.map((tag) => tag.name)).toEqual(['标签2']);

    // 用户在弹窗里挑一条应用：提案必须由 B 的候选生成，并且落在 B 上。
    await act(async () => {
      await result.current.applyScrape(result.current.scrapeSearchResults[0]);
    });
    expect(scrapeApplies()).toEqual([['/api/series/2/scrape-apply?provider=p2', makeCandidate('系列2候选')]]);
  });

  it('重搜的响应晚于新一次刮削到达时，不覆盖新目标的候选', async () => {
    mockGet();
    const { result } = renderScraping();

    await act(async () => {
      void result.current.startScrape(makeCard(2), 'p2');
    });
    await deliver(2);

    await act(async () => {
      void result.current.reSearch();
    });
    await act(async () => {
      void result.current.startScrape(makeCard(3), 'p3');
    });
    await deliver(3);
    await deliver(2);

    expect(result.current.scrapingSeries?.id).toBe(3);
    expect(result.current.scrapeSearchResults.map((r) => r.Title)).toEqual(['系列3候选']);
  });

  it('陈旧响应到达时不清掉加载态，也不提前打开弹窗', async () => {
    mockGet();
    const { result } = renderScraping();

    await act(async () => {
      void result.current.startScrape(makeCard(1), 'p1');
    });
    await act(async () => {
      void result.current.startScrape(makeCard(2), 'p2');
    });

    await deliver(1);

    // B 还在飞：加载态必须继续转，弹窗不得带着 A 的内容先开出来。
    expect(result.current.isScraping).toBe(true);
    expect(result.current.showScrapeModal).toBe(false);
    expect(result.current.scrapeSeriesDetail).toBeNull();
  });
});

describe('useSeriesScraping 挑中即识别', () => {
  function mockResolvedGet(identification: unknown) {
    stub.on('GET', /^\/api\/identification\/series\/\d+$/, identification as object | null);
    onSeriesReads((req) => bodyFor(req.path));
  }

  /** 发出的识别写入：路径连同请求体。 */
  function identificationPuts() {
    return stub.requests('PUT', IDENTIFICATION).map((req) => [req.path, req.body]);
  }

  it('挑中目录来源的条目时记为人工确认的识别，不再生成提案', async () => {
    mockResolvedGet({ series_id: 2, status: 'unprocessed', conclusions: [], excluded_candidates: [] });
    const answer = { identification: { series_id: 2, status: 'identified', conclusions: [], excluded_candidates: [] }, operation_id: 'op-1' };
    stub.on('PUT', IDENTIFICATION, answer);
    const onIdentified = vi.fn();
    const { result } = renderHook(() => useSeriesScraping({ onApplied: vi.fn(), onError: vi.fn(), onIdentified }));

    await act(async () => {
      await result.current.startScrape(makeCard(2), 'bangumi');
    });
    expect(result.current.scrapeIdentification?.status).toBe('unprocessed');
    const picked = result.current.scrapeSearchResults[0];
    await act(async () => {
      await result.current.applyScrape(picked);
    });

    expect(identificationPuts()).toEqual([['/api/identification/series/2/conclusions/bangumi', { result: picked }]]);
    expect(scrapeApplies()).toEqual([]);
    expect(onIdentified).toHaveBeenCalledWith(2, answer);
    expect(result.current.showScrapeModal).toBe(false);
  });

  it('记不下识别时报告失败，弹窗保持打开', async () => {
    mockResolvedGet(null);
    stub.on('PUT', IDENTIFICATION, networkError());
    const onError = vi.fn();
    const onIdentified = vi.fn();
    const { result } = renderHook(() => useSeriesScraping({ onApplied: vi.fn(), onError, onIdentified }));

    await act(async () => {
      await result.current.startScrape(makeCard(2), 'bangumi');
    });
    await act(async () => {
      await result.current.applyScrape(result.current.scrapeSearchResults[0]);
    });

    expect(onError).toHaveBeenCalledWith('identification.pick.failed');
    expect(onIdentified).not.toHaveBeenCalled();
    expect(result.current.showScrapeModal).toBe(true);
  });

  it('LLM 的结果不指向来源条目，仍按原样加入审核队列', async () => {
    mockResolvedGet(null);
    stub.on('POST', SCRAPE_APPLY, scrapeResult('queued'));
    const { result } = renderHook(() => useSeriesScraping({ onApplied: vi.fn(), onError: vi.fn(), onIdentified: vi.fn() }));

    await act(async () => {
      await result.current.startScrape(makeCard(2), 'llm');
    });
    await act(async () => {
      await result.current.applyScrape(makeCandidate('模型推断'));
    });

    expect(scrapeApplies()).toEqual([['/api/series/2/scrape-apply?provider=llm', makeCandidate('模型推断')]]);
    expect(identificationPuts()).toEqual([]);
  });
});

describe('useSeriesScraping 应用的结局', () => {
  it('把服务端的结局交给书架：入队了带上字段数，没入队带上原因', async () => {
    onSeriesReads((req) => bodyFor(req.path));
    const { result, onApplied, onError } = renderScraping();
    await act(async () => {
      await result.current.startScrape(makeCard(2), 'legacy');
    });

    stub.on('POST', SCRAPE_APPLY, scrapeResult('queued', { field_count: 4 }));
    await act(async () => {
      await result.current.applyScrape(result.current.scrapeSearchResults[0]);
    });
    expect(onApplied).toHaveBeenLastCalledWith(2, scrapeResult('queued', { field_count: 4 }));

    await act(async () => {
      await result.current.startScrape(makeCard(2), 'legacy');
    });
    stub.on('POST', SCRAPE_APPLY, scrapeResult('rejected_before'));
    await act(async () => {
      await result.current.applyScrape(result.current.scrapeSearchResults[0]);
    });
    expect(onApplied).toHaveBeenLastCalledWith(2, scrapeResult('rejected_before'));
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.showScrapeModal).toBe(false);
  });
});

describe('useSeriesScraping 失败的原因', () => {
  it('取候选失败时说出服务端给的原因，与系列页一样', async () => {
    onSeriesReads((req) => req.path.endsWith('/scrape-search')
      ? jsonResponse(refusal('metadata_source_auth_failed', '元数据来源拒绝了密钥。'), { status: 500 })
      : bodyFor(req.path));
    const { result, onError } = renderScraping();

    await act(async () => {
      await result.current.startScrape(makeCard(2), 'legacy');
    });

    expect(onError).toHaveBeenCalledWith('series.toast.scrapeFailed: 元数据来源拒绝了密钥。');
    expect(result.current.showScrapeModal).toBe(false);
  });

  it('应用失败时说出服务端给的原因；服务端没给原因时只说哪项操作失败', async () => {
    onSeriesReads((req) => bodyFor(req.path));
    const { result, onError } = renderScraping();
    await act(async () => {
      await result.current.startScrape(makeCard(2), 'legacy');
    });

    stub.on('POST', SCRAPE_APPLY, jsonResponse(refusal('series_not_found', '系列不存在。'), { status: 404 }));
    await act(async () => {
      await result.current.applyScrape(result.current.scrapeSearchResults[0]);
    });
    expect(onError).toHaveBeenLastCalledWith('series.toast.applyMetadataFailed: 系列不存在。');

    stub.on('POST', SCRAPE_APPLY, jsonResponse(refusal('internal'), { status: 500 }));
    await act(async () => {
      await result.current.applyScrape(result.current.scrapeSearchResults[0]);
    });
    expect(onError).toHaveBeenLastCalledWith('series.toast.applyMetadataFailed');
  });
});

describe('useSeriesScraping 系列详情', () => {
  it('从书架刮削时读这个系列的详情，弹窗按它锁着的字段', async () => {
    lockedBySeries = { 4: 'title,summary' };
    onSeriesReads((req) => bodyFor(req.path));
    const { result } = renderScraping();

    await act(async () => {
      await result.current.startScrape(makeCard(4), 'legacy');
    });

    expect(stub.requests('GET', /^\/api\/series\/info\//).map((req) => req.path)).toEqual(['/api/series/info/4']);
    expect([...result.current.scrapeLockedFields].sort()).toEqual(['summary', 'title']);
    expect(result.current.scrapeSubject?.name).toBe('系列4');
  });
});

describe('useSeriesScraping 搜候选', () => {
  it('按系列名搜第一页，重搜带上改过的关键词与偏移', async () => {
    onSeriesReads((req) => bodyFor(req.path));
    const { result } = renderScraping();

    await act(async () => {
      await result.current.startScrape(makeCard(3), 'legacy');
    });
    act(() => result.current.setScrapeModalSearchQuery('怪物 & 续'));
    await act(async () => {
      await result.current.reSearch(20);
    });

    expect(stub.requests('GET', /\/scrape-search$/).map((req) => [req.path, Object.fromEntries(req.query)])).toEqual([
      ['/api/series/3/scrape-search', { provider: 'legacy', q: '系列3', offset: '0' }],
      ['/api/series/3/scrape-search', { provider: 'legacy', q: '怪物 & 续', offset: '20' }],
    ]);
    expect(result.current.scrapeOffset).toBe(20);
    expect(result.current.scrapeSearchResults.map((item) => item.Title)).toEqual(['系列3候选']);
  });
});
