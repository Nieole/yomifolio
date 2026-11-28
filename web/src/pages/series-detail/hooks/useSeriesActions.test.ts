/**
 * @vitest-environment jsdom
 *
 * 守快捷动作条上的重扫与打开目录：各打对应的端点，成功与失败各给一句提示。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { fetchStub, jsonResponse, networkError } from '../../../test/fetchStub';
import { useSeriesActions } from './useSeriesActions';

function setup() {
  const showToast = vi.fn();
  const view = renderHook(() => useSeriesActions({ seriesId: '4', showToast, t: (key: string) => key }));
  return { ...view, showToast };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSeriesActions', () => {
  it.each([
    ['rescan', '/api/series/4/rescan', 'series.toast.rescanQueued'],
    ['openDirectory', '/api/series/4/open-dir', 'series.toast.openDirSuccess'],
  ] as const)('%s posts to %s and confirms', async (name, path, toast) => {
    const stub = fetchStub().on('POST', path, {});
    const { result, showToast } = setup();

    await act(async () => result.current[name]());

    expect(stub.requests('POST', path)).toHaveLength(1);
    expect(showToast).toHaveBeenCalledWith(toast, 'success');
  });

  it('reports why the server refused the rescan', async () => {
    fetchStub().on('POST', '/api/series/4/rescan', jsonResponse({ error: '资料库正在扫描' }, { status: 409 }));
    const { result, showToast } = setup();

    await act(async () => result.current.rescan());

    expect(showToast).toHaveBeenCalledWith('series.toast.rescanFailed: 资料库正在扫描', 'error');
    expect(result.current.isRescanning).toBe(false);
  });

  it('falls back to the localized failure when opening the directory never reaches the server', async () => {
    fetchStub().on('POST', '/api/series/4/open-dir', networkError());
    const { result, showToast } = setup();

    await act(async () => result.current.openDirectory());

    expect(showToast).toHaveBeenCalledWith('series.toast.openDirFailed: series.toast.openDirFailed', 'error');
    expect(result.current.isOpeningDirectory).toBe(false);
  });
});
