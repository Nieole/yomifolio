/**
 * @vitest-environment jsdom
 *
 * 守详情页手动搜索的「挑中即识别」：目录来源的条目挑中后交给识别接口、按服务端结果提示并让识别区重读，
 * 不进审核队列；破了的话挑中的条目只变成一条待审提案，系列仍是未处理。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { fetchStub, jsonResponse, networkError, responseHandled, type FetchStub } from '../../../test/fetchStub';
import type { OwnerIdentification, SeriesIdentification } from '../../../api/generated';
import { scrapeCandidates, scrapeResult, seriesMetadata, seriesView } from '../../../test/fixtures';
import { refusal } from '../../../test/libraryFixtures';
import { useSeriesScrape } from './useSeriesScrape';

const SERIES = seriesView(5, { name: 'Title 1' });

const RESULT = seriesMetadata('怪物', 7, { SourceURL: 'https://bgm.tv/subject/7' });

const IDENTIFIED: SeriesIdentification = {
  series_id: 5, library_id: 1, status: 'identified', excluded_candidates: [],
  conclusions: [{
    source: 'bangumi', entry_id: '1', entry_url: 'https://bgm.tv/subject/1', title: '错的作品', original_title: '', aliases: [],
    confirmer: { kind: 'agent', user_id: 1, user_name: 'admin', credential_id: 'c', credential_name: 'agent' },
    confirmed_at: '2026-03-01T09:00:00Z', reason: 'titles match', proposal_id: 0,
  }],
};

function setup() {
  const reload = vi.fn().mockResolvedValue(undefined);
  const showToast = vi.fn();
  const t = (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key);
  const view = renderHook(() => useSeriesScrape({ seriesId: '5', series: SERIES, reload, showToast, t }));
  return { ...view, reload, showToast };
}

let stub: FetchStub;

// 识别的读写（ownerPick）在 fetchStub 上应答。
function stubIdentification(identification: SeriesIdentification | null, pick: OwnerIdentification | Error) {
  stub
    .on('GET', '/api/identification/series/5', identification ?? jsonResponse({ error: 'forbidden' }, { status: 403 }))
    .on('PUT', /^\/api\/identification\/series\/5\/conclusions\/\w+$/,
      pick instanceof Error ? jsonResponse({ error: pick.message }, { status: 403 }) : pick);
  return () => stub.requests('PUT', /^\/api\/identification\//).map((req) => ({ path: req.path, body: req.body }));
}

beforeEach(() => {
  stub = fetchStub().on('GET', '/api/series/5/scrape-search', scrapeCandidates([RESULT]));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSeriesScrape 挑中即识别', () => {
  it('records the pick as the owner identification and has the identification reread', async () => {
    const answer: OwnerIdentification = { identification: { ...IDENTIFIED, conclusions: [] }, replaced: IDENTIFIED.conclusions[0], retraction_id: 'r', operation_id: 'o' };
    const picks = stubIdentification(IDENTIFIED, answer);
    const { result, reload, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape('bangumi');
    });
    expect(result.current.searchIdentification?.conclusions[0].entry_id).toBe('1');
    const before = result.current.identificationRevision;
    await act(async () => {
      await result.current.handleApplyMetadata(RESULT);
    });

    expect(picks()).toEqual([{ path: '/api/identification/series/5/conclusions/bangumi', body: { result: RESULT } }]);
    expect(stub.requests('POST', /^\/api\/series\/5\//)).toHaveLength(0);
    expect(showToast).toHaveBeenCalledWith('identification.pick.replaced {"title":"错的作品"}', 'success');
    expect(reload).toHaveBeenCalled();
    expect(result.current.identificationRevision).toBe(before + 1);
  });

  it('reports a refused pick and leaves the identification as it was', async () => {
    stubIdentification(null, new Error('Identification unavailable'));
    const { result, reload, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape('anilist');
    });
    expect(result.current.searchIdentification).toBeNull();
    const before = result.current.identificationRevision;
    await act(async () => {
      await result.current.handleApplyMetadata(RESULT);
    });

    expect(showToast).toHaveBeenCalledWith('Identification unavailable', 'error');
    expect(reload).not.toHaveBeenCalled();
    expect(result.current.identificationRevision).toBe(before);
  });
});

// 不能记为识别的来源（老后端或自定义来源）：搜索与应用走 scrape-search / scrape-apply，不读识别。
const PLAIN_PROVIDER = 'legacy';

describe('useSeriesScrape 搜索与刮削', () => {
  it('opens the search with the provider and series title, then re-searches the typed query from an offset', async () => {
    const { result, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape(PLAIN_PROVIDER);
    });
    const [first] = stub.requests('GET', '/api/series/5/scrape-search');
    expect(Object.fromEntries(first.query)).toEqual({ provider: PLAIN_PROVIDER });
    expect(result.current.showSearchModal).toBe(true);
    expect(result.current.modalSearchQuery).toBe('Title 1');
    expect(result.current.selectedSearchResult).toEqual(RESULT);

    act(() => result.current.setModalSearchQuery('怪物 & 续'));
    await act(async () => {
      await result.current.handleModalReSearch(20);
    });
    const [, again] = stub.requests('GET', '/api/series/5/scrape-search');
    expect(Object.fromEntries(again.query)).toEqual({ provider: PLAIN_PROVIDER, q: '怪物 & 续', offset: '20' });
    expect(result.current.searchTotal).toBe(1);
    expect(showToast).toHaveBeenLastCalledWith('series.toast.searchFound {"count":1}', 'success');
  });

  it('keeps the latest re-search when an earlier one answers after it', async () => {
    const { result, showToast } = setup();
    await act(async () => {
      await result.current.handleScrape(PLAIN_PROVIDER);
    });
    const late = Promise.withResolvers<Response>();
    const LATEST = seriesMetadata('怪物 续篇', 8);
    stub.on('GET', '/api/series/5/scrape-search', (req) => (req.query.get('q') === '旧的关键词' ? late.promise : scrapeCandidates([LATEST])));

    act(() => result.current.setModalSearchQuery('旧的关键词'));
    let earlier!: Promise<void>;
    act(() => {
      earlier = result.current.handleModalReSearch(0);
    });
    act(() => result.current.setModalSearchQuery('新的关键词'));
    await act(async () => {
      await result.current.handleModalReSearch(0);
    });
    expect(result.current.selectedSearchResult).toEqual(LATEST);
    showToast.mockClear();

    const [stale] = stub.requests('GET', '/api/series/5/scrape-search').filter((req) => req.query.get('q') === '旧的关键词');
    await act(async () => {
      late.resolve(jsonResponse(scrapeCandidates([RESULT, RESULT])));
      await responseHandled(stale);
      await earlier;
    });

    expect(result.current.searchResults).toEqual([LATEST]);
    expect(result.current.selectedSearchResult).toEqual(LATEST);
    expect(result.current.isScraping).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('reports the server reason when the search is refused', async () => {
    stub.on('GET', '/api/series/5/scrape-search', jsonResponse({ error: '来源未配置' }, { status: 400 }));
    const { result, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape(PLAIN_PROVIDER);
    });

    expect(result.current.showSearchModal).toBe(false);
    expect(showToast).toHaveBeenCalledWith('来源未配置', 'error');
  });

  it('applies a result from a non-identification source through scrape-apply and reports the queued review', async () => {
    stub.on('POST', '/api/series/5/scrape-apply', scrapeResult('queued', { field_count: 3 }));
    const { result, reload, showToast } = setup();
    await act(async () => {
      await result.current.handleScrape(PLAIN_PROVIDER);
    });

    await act(async () => {
      await result.current.handleApplyMetadata(RESULT);
    });

    const [req] = stub.requests('POST', '/api/series/5/scrape-apply');
    expect(req.query.get('provider')).toBe(PLAIN_PROVIDER);
    expect(req.headers.get('Content-Type')).toBe('application/json');
    expect(req.body).toEqual(RESULT);
    expect(showToast).toHaveBeenLastCalledWith('series.toast.metadataReviewQueued {"count":3}', 'success');
    expect(reload).toHaveBeenCalled();
  });

  it('runs the LLM scrape directly and localizes its outcome', async () => {
    stub.on('POST', '/api/series/5/scrape', scrapeResult('all_locked'));
    const { result, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape('llm');
    });

    const [req] = stub.requests('POST', '/api/series/5/scrape');
    expect(req.body).toEqual({ provider: 'llm' });
    expect(showToast).toHaveBeenCalledWith('series.toast.scrapeAllLocked', 'success');
  });

  it('tells apart a source that found nothing from one whose entry was already reviewed', async () => {
    stub.on('POST', '/api/series/5/scrape', scrapeResult('not_found'));
    const { result, reload, showToast } = setup();
    await act(async () => {
      await result.current.handleScrape('llm');
    });
    expect(showToast).toHaveBeenLastCalledWith('series.toast.metadataNotFound', 'error');

    stub.on('POST', '/api/series/5/scrape', scrapeResult('rejected_before'));
    await act(async () => {
      await result.current.handleScrape('llm');
    });
    expect(showToast).toHaveBeenLastCalledWith('series.toast.scrapeRejectedBefore', 'success');
    expect(reload).not.toHaveBeenCalled();
  });

  it('says why the source failed, in the words the server chose for the interface language', async () => {
    const throttled = refusal('metadata_source_rate_limited', '元数据来源限制了请求频率：请过一会再试。');
    stub.on('POST', '/api/series/5/scrape', jsonResponse(throttled, { status: 500 }));
    stub.on('GET', '/api/series/5/scrape-search', jsonResponse(refusal('metadata_source_unreachable', '连不上元数据来源，或等它答复超时：请检查服务器的网络，稍后重试。'), { status: 500 }));
    const { result, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape('llm');
    });
    expect(showToast).toHaveBeenLastCalledWith('元数据来源限制了请求频率：请过一会再试。', 'error');

    await act(async () => {
      await result.current.handleScrape(PLAIN_PROVIDER);
    });
    expect(showToast).toHaveBeenLastCalledWith('连不上元数据来源，或等它答复超时：请检查服务器的网络，稍后重试。', 'error');
  });

  it('shows the localized fallback when the LLM scrape never reaches the server', async () => {
    stub.on('POST', '/api/series/5/scrape', networkError());
    const { result, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape('llm');
    });

    expect(showToast).toHaveBeenCalledWith('series.toast.scrapeFailed', 'error');
    expect(result.current.isScraping).toBe(false);
  });
});
