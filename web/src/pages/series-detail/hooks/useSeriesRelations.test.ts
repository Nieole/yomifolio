/**
 * @vitest-environment jsdom
 *
 * 守侧栏「系列关系」的请求：候选搜索只在本资料库里找、去掉自己与已关联的系列，增删改各打对应的端点。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { fetchStub, hang, jsonResponse } from '../../../test/fetchStub';
import type { SeriesRelation } from '../../../api/generated';
import { seriesListItem, seriesPage, seriesRelation } from '../../../test/fixtures';
import { refusal } from '../../../test/libraryFixtures';
import { useSeriesRelations } from './useSeriesRelations';

const EXISTING = seriesRelation(5, 2, { target_series_name: '续作' });

function setup(relations: SeriesRelation[] = [EXISTING]) {
  const setRelations = vi.fn();
  const showToast = vi.fn();
  const view = renderHook(() => useSeriesRelations({
    seriesId: '1', libraryId: 3, relations, setRelations, showToast, t: (key: string) => key,
  }));
  return { ...view, setRelations, showToast };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSeriesRelations', () => {
  it('searches candidates in this library and leaves out the series itself and existing relations', async () => {
    const stub = fetchStub().on('GET', '/api/series/search', seriesPage([
      seriesListItem(1, { name: '自己' }), seriesListItem(2, { name: '续作' }), seriesListItem(7, { name: '外传' }),
    ]));
    const { result } = setup();

    act(() => result.current.onSearchChange(' 外传 '));

    await waitFor(() => expect(result.current.relationCandidates.map((c) => c.id)).toEqual([7]));
    const [req] = stub.requests('GET', '/api/series/search');
    expect(Object.fromEntries(req.query)).toEqual({ libraryId: '3', q: '外传', limit: '20', page: '1', sortBy: 'name_asc' });
    expect(result.current.isLoadingCandidates).toBe(false);
  });

  it('abandons the previous candidate search once the query changes', async () => {
    const stub = fetchStub().on('GET', '/api/series/search', (req) =>
      req.query.get('q') === '外' ? hang()() : seriesPage([seriesListItem(7, { name: '外传' })]));
    const { result } = setup();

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
    const { result } = setup();

    act(() => result.current.onSearchChange('外'));
    await waitFor(() => expect(result.current.isLoadingCandidates).toBe(true));
    act(() => result.current.onSearchChange(''));

    expect(stub.requests('GET', '/api/series/search')[0].signal?.aborted).toBe(true);
    expect(result.current.isLoadingCandidates).toBe(false);
  });

  it('shows no candidates when the search fails', async () => {
    const stub = fetchStub().on('GET', '/api/series/search', jsonResponse({ error: 'boom' }, { status: 500 }));
    const { result } = setup();

    act(() => result.current.onSearchChange('外传'));

    await waitFor(() => expect(stub.requests('GET', '/api/series/search')).toHaveLength(1));
    await waitFor(() => expect(result.current.isLoadingCandidates).toBe(false));
    expect(result.current.relationCandidates).toEqual([]);
  });

  it('fills the search box with the picked candidate\'s display name', async () => {
    fetchStub().on('GET', '/api/series/search', seriesPage([seriesListItem(7, { name: 'gaiden-folder', title: '外传' })]));
    const { result } = setup();
    act(() => result.current.onSearchChange('外传'));
    await waitFor(() => expect(result.current.relationCandidates).toHaveLength(1));

    act(() => result.current.onSelectTarget(7));

    expect(result.current.relationSearch).toBe('外传');
    expect(result.current.selectedTargetId).toBe(7);
  });

  it('adds the selected relation, then rereads the relation list', async () => {
    const reread = [EXISTING, seriesRelation(6, 7, { target_series_name: '外传', relation_type: 'spinoff' })];
    const stub = fetchStub()
      .on('GET', '/api/series/search', seriesPage([seriesListItem(7, { name: '外传' })]))
      .on('POST', '/api/series/1/relations', jsonResponse({ outcome: 'created', id: 6 }, { status: 201 }))
      .on('GET', '/api/series/1/relations', reread);
    const { result, setRelations, showToast } = setup();
    act(() => result.current.onSearchChange('外传'));
    await waitFor(() => expect(result.current.relationCandidates).toHaveLength(1));
    act(() => result.current.onSelectTarget(7));
    act(() => result.current.setRelationType('spinoff'));

    await act(async () => result.current.addRelation());

    const [req] = stub.requests('POST', '/api/series/1/relations');
    expect(req.headers.get('Content-Type')).toBe('application/json');
    expect(req.body).toEqual({ target_series_id: 7, relation_type: 'spinoff' });
    expect(setRelations).toHaveBeenCalledWith(reread);
    expect(showToast).toHaveBeenCalledWith('series.toast.relationAdded', 'success');
    expect(result.current.selectedTargetId).toBeNull();
  });

  it('reports the server reason when adding is refused and keeps the selection', async () => {
    const stub = fetchStub()
      .on('GET', '/api/series/search', seriesPage([seriesListItem(7, { name: '外传' })]))
      .on('POST', '/api/series/1/relations', jsonResponse(refusal('series_not_found', '系列不存在。'), { status: 404 }));
    const { result, setRelations, showToast } = setup();
    act(() => result.current.onSearchChange('外传'));
    await waitFor(() => expect(result.current.relationCandidates).toHaveLength(1));
    act(() => result.current.onSelectTarget(7));

    await act(async () => result.current.addRelation());

    expect(showToast).toHaveBeenCalledWith('系列不存在。', 'error');
    expect(stub.requests('GET', '/api/series/1/relations')).toHaveLength(0);
    expect(setRelations).not.toHaveBeenCalled();
    expect(result.current.selectedTargetId).toBe(7);
  });

  it('deletes and retypes a relation through its own endpoint', async () => {
    const stub = fetchStub()
      .on('DELETE', '/api/relations/5', { id: 5 })
      .on('PUT', '/api/relations/5', { id: 5 });
    const { result, setRelations, showToast } = setup();

    await act(async () => result.current.updateRelation(EXISTING, 'prequel'));
    await act(async () => result.current.deleteRelation(EXISTING));

    expect(stub.requests('PUT', '/api/relations/5')[0].body).toEqual({ relation_type: 'prequel' });
    expect(stub.requests('DELETE', '/api/relations/5')).toHaveLength(1);
    const [[retype], [drop]] = setRelations.mock.calls as [[(prev: SeriesRelation[]) => SeriesRelation[]], [(prev: SeriesRelation[]) => SeriesRelation[]]];
    expect(retype([EXISTING])).toEqual([{ ...EXISTING, relation_type: 'prequel' }]);
    expect(drop([EXISTING])).toEqual([]);
    expect(showToast.mock.calls).toEqual([['series.toast.relationUpdated', 'success'], ['series.toast.relationDeleted', 'success']]);
  });

  it('keeps the relation when deleting fails', async () => {
    fetchStub().on('DELETE', '/api/relations/5', jsonResponse(refusal('relation_not_found', '这条关联不存在，可能已被删除。'), { status: 404 }));
    const { result, setRelations, showToast } = setup();

    await act(async () => result.current.deleteRelation(EXISTING));

    expect(setRelations).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('这条关联不存在，可能已被删除。', 'error');
  });
});
