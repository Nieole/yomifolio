/**
 * @vitest-environment jsdom
 *
 * 守资料库卡片上的收藏与重扫：收藏写成功才改卡片；重扫失败时服务端给了原因就提示原因，没给就提示重扫自己的失败文案。
 * 离开资料库页之后才答复的写不改卡片、不提示，但已提交的收藏照样失效目录。
 */

import { useEffect, type MouseEvent } from 'react';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ApplicationSessionProvider, useLibraryRefresh } from '../../../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse, networkError } from '../../../test/fetchStub';
import { seriesListItem } from '../../../test/fixtures';
import { useLibraryCardActions } from './useLibraryCardActions';

const SERIES = seriesListItem(5, { name: '系列五', volume_count: 1, book_count: 1, total_pages: 1 });

const click = { preventDefault() {}, stopPropagation() {} } as MouseEvent;

function renderActions() {
  const patchSeries = vi.fn();
  const showToast = vi.fn();
  const view = renderHook(() =>
    useLibraryCardActions({ toggleSelectSeries: vi.fn(), patchSeries, showToast, t: (key) => key }),
  );
  return { ...view, patchSeries, showToast };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('收藏一张卡片：把系列与新状态发给批量更新，成功后卡片随之改', async () => {
  const stub = fetchStub().on('POST', '/api/series/bulk-update', { updated: 1 });
  const { result, patchSeries, showToast } = renderActions();

  await act(() => result.current.handleToggleFavorite(click, SERIES));

  expect(stub.requests('POST', '/api/series/bulk-update').map((req) => req.body)).toEqual([
    { series_ids: [5], is_favorite: true },
  ]);
  expect(patchSeries).toHaveBeenCalledWith(5, { is_favorite: true });
  expect(showToast).not.toHaveBeenCalled();
});

// 失败提示照 web/SPEC.md：服务端给了原因就只显示原因，拿不到响应时显示收藏失败。
it.each([
  ['服务端说明了原因', () => jsonResponse({ error: 'forbidden' }, { status: 403 }), 'forbidden'],
  ['断网', () => networkError(), 'home.bulkFavoriteFailed'],
] as const)('收藏写失败且%s时卡片不变，提示只说一遍', async (_name, reply, shown) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fetchStub().on('POST', '/api/series/bulk-update', reply());
  const { result, patchSeries, showToast } = renderActions();

  await act(() => result.current.handleToggleFavorite(click, SERIES));

  expect(patchSeries).not.toHaveBeenCalled();
  expect(showToast.mock.calls).toEqual([[shown, 'error']]);
});

it('重扫一个系列：强制重扫入队后提示已入队', async () => {
  const stub = fetchStub().on('POST', '/api/series/5/rescan', { queued: true });
  const { result, showToast } = renderActions();

  await act(() => result.current.handleRescanSeries(click, SERIES));

  expect(stub.requests('POST', '/api/series/5/rescan')[0].query.get('force')).toBe('true');
  expect(showToast).toHaveBeenCalledWith('home.seriesRescanQueued', 'success');
  expect(result.current.rescanningId).toBeNull();
});

it.each([
  ['重扫被拒时提示服务端给的原因', jsonResponse({ error: '资料库正在扫描' }, { status: 409 }), '资料库正在扫描'],
  ['重扫没到服务端时提示重扫自己的失败文案', networkError(), 'home.seriesRescanFailed'],
])('%s', async (_name, reply, toast) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fetchStub().on('POST', '/api/series/5/rescan', reply);
  const { result, showToast } = renderActions();

  await act(() => result.current.handleRescanSeries(click, SERIES));

  expect(showToast.mock.calls).toEqual([[toast, 'error']]);
  expect(result.current.rescanningId).toBeNull();
});

it.each([
  ['收藏', '/api/series/bulk-update', { updated: 1 }, 1],
  ['重扫', '/api/series/5/rescan', { queued: true }, 0],
] as const)('%s在离开资料库页之后才答复：卡片不改、不提示，失效只看写本身', async (name, path, reply, refreshes) => {
  vi.stubGlobal('EventSource', class { close() {} });
  const write = Promise.withResolvers<Response>();
  fetchStub().on('POST', path, () => write.promise);
  const patchSeries = vi.fn();
  const showToast = vi.fn();
  const shown: { current?: ReturnType<typeof useLibraryCardActions> } = {};
  // 卡片动作挂在一个能单独卸下的页面里，旁边一直挂着这个库的刷新水位读数。
  function LibraryPage() {
    const actions = useLibraryCardActions({ toggleSelectSeries: vi.fn(), patchSeries, showToast, t: (key) => key });
    useEffect(() => { shown.current = actions; });
    return null;
  }
  function Revision() { return <output data-testid="revision">{useLibraryRefresh({ libraryId: '1' })}</output>; }
  function Harness({ open }: { open: boolean }) {
    return <ApplicationSessionProvider identity="1:admin" isAdmin><Revision />{open && <LibraryPage />}</ApplicationSessionProvider>;
  }
  const view = render(<Harness open />);
  let action!: Promise<void>;
  act(() => { action = name === '收藏' ? shown.current!.handleToggleFavorite(click, SERIES) : shown.current!.handleRescanSeries(click, SERIES); });
  view.rerender(<Harness open={false} />);
  await act(async () => { write.resolve(jsonResponse(reply)); await action; });

  expect(Number(screen.getByTestId('revision').textContent)).toBe(refreshes);
  expect(patchSeries).not.toHaveBeenCalled();
  expect(showToast).not.toHaveBeenCalled();
});
