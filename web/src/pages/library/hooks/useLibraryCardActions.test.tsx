/**
 * @vitest-environment jsdom
 *
 * 守资料库卡片上的收藏与重扫：收藏写成功才改卡片，重扫失败时提示里带上服务端给的原因。
 */

import type { MouseEvent } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { fetchStub, jsonResponse } from '../../../test/fetchStub';
import type { Series } from '../types';
import { useLibraryCardActions } from './useLibraryCardActions';

const SERIES: Series = {
  id: 5,
  name: '系列五',
  volume_count: 1,
  actual_book_count: 1,
  read_count: 0,
  total_pages: { Float64: 1, Valid: true },
  is_favorite: false,
};

const click = { preventDefault() {}, stopPropagation() {} } as MouseEvent;

function renderActions() {
  const patchSeries = vi.fn();
  const showError = vi.fn();
  const showToast = vi.fn();
  const view = renderHook(() =>
    useLibraryCardActions({ toggleSelectSeries: vi.fn(), patchSeries, showError, showToast, t: (key) => key }),
  );
  return { ...view, patchSeries, showError, showToast };
}

afterEach(cleanup);

it('收藏一张卡片：把系列与新状态发给批量更新，成功后卡片随之改', async () => {
  const stub = fetchStub().on('POST', '/api/series/bulk-update', { updated: 1 });
  const { result, patchSeries, showError } = renderActions();

  await act(() => result.current.handleToggleFavorite(click, SERIES));

  expect(stub.requests('POST', '/api/series/bulk-update').map((req) => req.body)).toEqual([
    { series_ids: [5], is_favorite: true },
  ]);
  expect(patchSeries).toHaveBeenCalledWith(5, { is_favorite: true });
  expect(showError).not.toHaveBeenCalled();
});

it('收藏写失败时卡片不变，提示收藏失败', async () => {
  fetchStub().on('POST', '/api/series/bulk-update', jsonResponse({ error: 'forbidden' }, { status: 403 }));
  const { result, patchSeries, showError } = renderActions();

  await act(() => result.current.handleToggleFavorite(click, SERIES));

  expect(patchSeries).not.toHaveBeenCalled();
  expect(showError).toHaveBeenCalledWith('home.bulkFavoriteFailed');
});

it('重扫一个系列：强制重扫入队后提示已入队', async () => {
  const stub = fetchStub().on('POST', '/api/series/5/rescan', { queued: true });
  const { result, showToast } = renderActions();

  await act(() => result.current.handleRescanSeries(click, SERIES));

  expect(stub.requests('POST', '/api/series/5/rescan')[0].query.get('force')).toBe('true');
  expect(showToast).toHaveBeenCalledWith('home.seriesRescanQueued', 'success');
  expect(result.current.rescanningId).toBeNull();
});

it('重扫被拒时提示里带上服务端给的原因', async () => {
  fetchStub().on('POST', '/api/series/5/rescan', jsonResponse({ error: '资料库正在扫描' }, { status: 409 }));
  const { result, showToast } = renderActions();

  await act(() => result.current.handleRescanSeries(click, SERIES));

  expect(showToast).toHaveBeenCalledWith('home.seriesRescanFailed: 资料库正在扫描', 'error');
});
