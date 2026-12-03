/**
 * @vitest-environment jsdom
 *
 * 守快捷动作条上的重扫与打开目录：各打对应的端点，成功与失败各给一句提示；失败时服务端给了原因就说原因，
 * 没给就说这个动作自己的失败文案。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, screen } from '@testing-library/react';
import type { PropsWithChildren } from 'react';

import { LocaleProvider } from '../../../i18n/LocaleProvider';
import { messages as zhCN } from '../../../i18n/locales/zh-CN';
import { ToastProvider } from '../../../components/ToastProvider';
import { fetchStub, jsonResponse, networkError } from '../../../test/fetchStub';
import { useSeriesActions } from './useSeriesActions';

function wrapper({ children }: PropsWithChildren) {
  return (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>{children}</ToastProvider>
    </LocaleProvider>
  );
}

function setup() {
  return renderHook(() => useSeriesActions({ seriesId: '4' }), { wrapper });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useSeriesActions', () => {
  it.each([
    ['rescan', '/api/series/4/rescan', 'series.toast.rescanQueued'],
    ['openDirectory', '/api/series/4/open-dir', 'series.toast.openDirSuccess'],
  ] as const)('%s posts to %s and confirms', async (name, path, toast) => {
    const stub = fetchStub().on('POST', path, {});
    const { result } = setup();

    await act(async () => result.current[name]());

    expect(stub.requests('POST', path)).toHaveLength(1);
    expect(screen.getByText(zhCN[toast])).toBeTruthy();
  });

  it('reports why the server refused the rescan', async () => {
    fetchStub().on('POST', '/api/series/4/rescan', jsonResponse({ error: '资料库正在扫描' }, { status: 409 }));
    const { result } = setup();

    await act(async () => result.current.rescan());

    expect(screen.getByText('资料库正在扫描')).toBeTruthy();
    expect(result.current.isRescanning).toBe(false);
  });

  it('falls back to the localized failure when opening the directory never reaches the server', async () => {
    fetchStub().on('POST', '/api/series/4/open-dir', networkError());
    const { result } = setup();

    await act(async () => result.current.openDirectory());

    expect(screen.getByText(zhCN['series.toast.openDirFailed'])).toBeTruthy();
    expect(result.current.isOpeningDirectory).toBe(false);
  });
});
