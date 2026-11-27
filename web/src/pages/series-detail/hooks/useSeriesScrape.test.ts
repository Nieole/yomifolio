/**
 * @vitest-environment jsdom
 *
 * 守详情页手动搜索的「挑中即识别」：目录来源的条目挑中后交给识别接口、按服务端结果提示并让识别区重读，
 * 不进审核队列；破了的话挑中的条目只变成一条待审提案，系列仍是未处理。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { apiClient } from '../../../api/client';
import { fetchStub, jsonResponse, networkError, type FetchStub } from '../../../test/fetchStub';
import type { OwnerIdentification, SeriesIdentification } from '../../../api/generated';
import type { SearchResult, Series } from '../types';
import { useSeriesScrape } from './useSeriesScrape';

const SERIES: Series = { id: 5, name: 'Title 1', library_id: 1, path: '/lib/Title 1', book_count: 1, locked_fields: { String: '', Valid: false } };

const RESULT: SearchResult = {
  Title: '怪物', OriginalTitle: '', Summary: '', Publisher: '', CoverURL: '', Rating: 0, Tags: [], SourceID: 7,
  SourceURL: 'https://bgm.tv/subject/7', ReleaseDate: '', VolumeCount: 0,
};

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

// 识别的读写归 ownerPick，它迁到 fetch 之前仍走 axios：两边都桩同样的应答，断言时两边合起来看。
function stubIdentification(identification: SeriesIdentification | null, pick: OwnerIdentification | Error) {
  vi.spyOn(apiClient, 'get').mockImplementation(((url: string) => {
    if (url === '/api/identification/series/5') return identification ? Promise.resolve({ data: identification }) : Promise.reject(new Error('forbidden'));
    return Promise.reject(new Error(`unexpected axios GET ${url}`));
  }) as never);
  const put = vi.spyOn(apiClient, 'put').mockImplementation((() =>
    pick instanceof Error ? Promise.reject(pick) : Promise.resolve({ data: pick })) as never);
  stub
    .on('GET', '/api/identification/series/5', identification ?? jsonResponse({ error: 'forbidden' }, { status: 403 }))
    .on('PUT', /^\/api\/identification\/series\/5\/conclusions\/\w+$/,
      pick instanceof Error ? jsonResponse({ error: pick.message }, { status: 403 }) : pick);
  return () => [
    ...put.mock.calls.map(([url, body]) => ({ path: url, body })),
    ...stub.requests('PUT', /^\/api\/identification\//).map((req) => ({ path: req.path, body: req.body })),
  ];
}

beforeEach(() => {
  stub = fetchStub().on('GET', '/api/series/5/scrape-search', { results: [RESULT], total: 1 });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSeriesScrape 挑中即识别', () => {
  it('records the pick as the owner identification and has the identification reread', async () => {
    const answer: OwnerIdentification = { identification: { ...IDENTIFIED, conclusions: [] }, replaced: IDENTIFIED.conclusions[0], retraction_id: 'r', operation_id: 'o' };
    const picks = stubIdentification(IDENTIFIED, answer);
    const post = vi.spyOn(apiClient, 'post');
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
    expect(post).not.toHaveBeenCalled();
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

  it('reports the server reason when the search is refused', async () => {
    stub.on('GET', '/api/series/5/scrape-search', jsonResponse({ error: '来源未配置' }, { status: 400 }));
    const { result, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape(PLAIN_PROVIDER);
    });

    expect(result.current.showSearchModal).toBe(false);
    expect(showToast).toHaveBeenCalledWith('series.toast.searchFailed: 来源未配置', 'error');
  });

  it('applies a result from a non-identification source through scrape-apply and reports the queued review', async () => {
    stub.on('POST', '/api/series/5/scrape-apply', { success: true, outcome: 'queued', field_count: 3 });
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
    stub.on('POST', '/api/series/5/scrape', { outcome: 'all_locked' });
    const { result, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape('llm');
    });

    const [req] = stub.requests('POST', '/api/series/5/scrape');
    expect(req.body).toEqual({ provider: 'llm' });
    expect(showToast).toHaveBeenCalledWith('series.toast.scrapeAllLocked', 'success');
  });

  it('shows the localized fallback when the LLM scrape never reaches the server', async () => {
    stub.on('POST', '/api/series/5/scrape', networkError());
    const { result, showToast } = setup();

    await act(async () => {
      await result.current.handleScrape('llm');
    });

    expect(showToast).toHaveBeenCalledWith('series.toast.scrapeFailed: series.toast.scrapeFailed', 'error');
    expect(result.current.isScraping).toBe(false);
  });
});
