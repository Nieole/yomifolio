/**
 * @vitest-environment jsdom
 *
 * 守书卡「复制识别码」失败时告诉用户为什么：局域网 HTTP 访问时浏览器不给剪贴板，只说「复制识别码
 * 失败」的话用户不知道该换 HTTPS 或 localhost。安全上下文里被拒绝时原因不确定，沿用原有文案。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { apiClient } from '../../api/client';
import { fetchStub } from '../../test/fetchStub';
import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import type { SeriesContextResponse } from './types';
import SeriesDetailPage from './index';

const CONTEXT: SeriesContextResponse = {
  series: { id: 1, name: '测试系列', library_id: 1, path: '/lib/1', book_count: 1, locked_fields: { String: '', Valid: false } },
  books: [{ id: 11, name: '书11', library_id: 1, volume: '', page_count: 10, last_read_page: { Valid: false, Int64: 0 } }],
  tags: [],
  authors: [],
  links: [],
  relations: [],
  metadata_review: { reviews: [], provenance: [] },
  failed_tasks: [],
};

// 鉴权探测与刮削源迁到 fetch 之前仍走 axios：两边都桩同样的应答。
function mockApi() {
  const status = {
    setup_required: false,
    authenticated: true,
    csrf_token: 'csrf',
    user: { id: 1, username: 'reader', role: 'regular', display_name: 'reader', must_change_password: false },
  };
  vi.spyOn(apiClient, 'get').mockImplementation(((url: string) =>
    Promise.resolve({ data: url.startsWith('/api/auth/status') ? status : [] })) as never);
  fetchStub()
    .on('GET', '/api/auth/status', status)
    .on('GET', '/api/metadata/providers', [])
    .on('GET', '/api/series/1/context', CONTEXT)
    .on('GET', '/api/series/1/franchise', []);
}

async function clickCopyBookPath() {
  mockApi();
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/series/1']}>
          <AuthProvider>
            <Routes>
              <Route path="/series/:seriesId" element={<SeriesDetailPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
  // 书卡的更多操作是锚定浮层；jsdom 不做布局，给它一个可见的锚点即可。
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 320, bottom: 300, width: 320, height: 300,
    toJSON: () => ({}),
  });
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
    unobserve() {}
  });
  fireEvent.click(await screen.findByRole('button', { name: '更多操作' }));
  fireEvent.click(screen.getByRole('button', { name: '复制识别码' }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'isSecureContext');
  Reflect.deleteProperty(navigator, 'clipboard');
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

describe('书卡的复制识别码', () => {
  it('非安全上下文里说明复制需要 HTTPS 或 localhost', async () => {
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });

    await clickCopyBookPath();

    expect(await screen.findByText('复制需要 HTTPS 或 localhost')).toBeTruthy();
    expect(screen.queryByText('复制识别码失败')).toBeNull();
  });

  it('安全上下文里被拒绝时沿用原有失败文案', async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      configurable: true,
    });

    await clickCopyBookPath();

    expect(await screen.findByText('复制识别码失败')).toBeTruthy();
    expect(screen.queryByText('复制需要 HTTPS 或 localhost')).toBeNull();
  });
});
