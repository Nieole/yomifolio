/**
 * @vitest-environment jsdom
 *
 * 守侧栏「系列关系」的候选搜索：只在本系列所在的资料库里找，去掉自己与已关联的系列，改了关键词就作废在飞的那次。
 * 关系的增删改是工作区上的命令，见 useSeriesWorkspace.test。
 */

import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';

import { ApplicationSessionProvider } from '../../../session/ApplicationSessionProvider';
import { LocaleProvider } from '../../../i18n/LocaleProvider';
import { messages as zhCN } from '../../../i18n/locales/zh-CN';
import { fetchStub, hang, jsonResponse } from '../../../test/fetchStub';
import { seriesContext, seriesListItem, seriesPage, seriesRelation } from '../../../test/fixtures';
import { useSeriesWorkspace } from '../../../features/series-workspace/useSeriesWorkspace';
import { useSeriesRelations } from './useSeriesRelations';

const EXISTING = seriesRelation(5, 2, { target_series_name: '续作' });

function SessionWrapper({ children }: PropsWithChildren) {
  return (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider>
    </LocaleProvider>
  );
}

// 系列 1 在资料库 3 里，已经关联了系列 2。
beforeEach(() => {
  vi.stubGlobal('EventSource', class { close() {} });
  fetchStub().on('GET', '/api/series/1/context', seriesContext(1, { series: { library_id: 3 }, relations: [EXISTING] }));
});

async function setup() {
  const view = renderHook(() => {
    const workspace = useSeriesWorkspace({ seriesId: '1' });
    return { loaded: workspace.series !== null, ...useSeriesRelations(workspace) };
  }, { wrapper: SessionWrapper });
  // 候选搜索要等上下文落地才知道资料库。
  await waitFor(() => expect(view.result.current.loaded).toBe(true));
  return view;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useSeriesRelations', () => {
  it('searches candidates in this library and leaves out the series itself and existing relations', async () => {
    const stub = fetchStub().on('GET', '/api/series/search', seriesPage([
      seriesListItem(1, { name: '自己' }), seriesListItem(2, { name: '续作' }), seriesListItem(7, { name: '外传' }),
    ]));
    const { result } = await setup();

    act(() => result.current.onSearchChange(' 外传 '));

    await waitFor(() => expect(result.current.relationCandidates.map((c) => c.id)).toEqual([7]));
    const [req] = stub.requests('GET', '/api/series/search');
    expect(Object.fromEntries(req.query)).toEqual({ libraryId: '3', q: '外传', limit: '20', page: '1', sortBy: 'name_asc' });
    expect(result.current.isLoadingCandidates).toBe(false);
  });

  it('abandons the previous candidate search once the query changes', async () => {
    const stub = fetchStub().on('GET', '/api/series/search', (req) =>
      req.query.get('q') === '外' ? hang()(req) : seriesPage([seriesListItem(7, { name: '外传' })]));
    const { result } = await setup();

    act(() => result.current.onSearchChange('外'));
    await waitFor(() => expect(stub.requests('GET', '/api/series/search')).toHaveLength(1));
    const [stale] = stub.requests('GET', '/api/series/search');
    act(() => result.current.onSearchChange('外传'));

    expect(stale.signal?.aborted).toBe(true);
    await waitFor(() => expect(result.current.relationCandidates.map((c) => c.id)).toEqual([7]));
    expect(result.current.isLoadingCandidates).toBe(false);
  });

  it('stops loading when the query is cleared mid-search', async () => {
    const stub = fetchStub().on('GET', '/api/series/search', hang());
    const { result } = await setup();

    act(() => result.current.onSearchChange('外'));
    await waitFor(() => expect(result.current.isLoadingCandidates).toBe(true));
    act(() => result.current.onSearchChange(''));

    expect(stub.requests('GET', '/api/series/search')[0].signal?.aborted).toBe(true);
    expect(result.current.isLoadingCandidates).toBe(false);
  });

  it('shows no candidates when the search fails', async () => {
    const stub = fetchStub().on('GET', '/api/series/search', jsonResponse({ error: 'boom' }, { status: 500 }));
    const { result } = await setup();

    act(() => result.current.onSearchChange('外传'));

    await waitFor(() => expect(stub.requests('GET', '/api/series/search')).toHaveLength(1));
    await waitFor(() => expect(result.current.isLoadingCandidates).toBe(false));
    expect(result.current.relationCandidates).toEqual([]);
  });

  it('fills the search box with the picked candidate\'s display name', async () => {
    fetchStub().on('GET', '/api/series/search', seriesPage([seriesListItem(7, { name: 'gaiden-folder', title: '外传' })]));
    const { result } = await setup();
    act(() => result.current.onSearchChange('外传'));
    await waitFor(() => expect(result.current.relationCandidates).toHaveLength(1));

    act(() => result.current.onSelectTarget(7));

    expect(result.current.relationSearch).toBe('外传');
    expect(result.current.selectedTargetId).toBe(7);
  });
});
