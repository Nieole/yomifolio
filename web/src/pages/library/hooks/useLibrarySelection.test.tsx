/**
 * @vitest-environment jsdom
 *
 * 守资料库的批量收藏：选中的系列一次发出，写成功才清空选择并重取列表；失败时选择留着，方便重试。
 */

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { fetchStub, jsonResponse } from '../../../test/fetchStub';
import { refusal } from '../../../test/libraryFixtures';
import { useLibrarySelection } from './useLibrarySelection';

function renderSelection() {
  const onChanged = vi.fn();
  const onError = vi.fn();
  const view = renderHook(() => useLibrarySelection({ libId: '1', allSeries: [], onChanged, onError }));
  act(() => {
    view.result.current.toggleSelectionMode();
    view.result.current.toggleSelectSeries(8);
    view.result.current.toggleSelectSeries(9);
  });
  return { ...view, onChanged, onError };
}

afterEach(cleanup);

it('批量收藏把选中的系列一次发出，成功后清空选择并重取列表', async () => {
  const stub = fetchStub().on('POST', '/api/series/bulk-update', { updated: 2 });
  const { result, onChanged, onError } = renderSelection();

  await act(() => result.current.bulkFavorite(true));

  expect(stub.requests('POST', '/api/series/bulk-update').map((req) => req.body)).toEqual([
    { series_ids: [8, 9], is_favorite: true },
  ]);
  expect(result.current.selectedSeries).toEqual([]);
  expect(result.current.isSelectionMode).toBe(false);
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(onError).not.toHaveBeenCalled();
});

it('批量收藏失败时保留选择并提示', async () => {
  fetchStub().on('POST', '/api/series/bulk-update', jsonResponse(refusal('internal'), { status: 500 }));
  const { result, onChanged, onError } = renderSelection();

  await act(() => result.current.bulkFavorite(false));

  expect(result.current.selectedSeries).toEqual([8, 9]);
  expect(onChanged).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith('home.bulkFavoriteFailed');
});
