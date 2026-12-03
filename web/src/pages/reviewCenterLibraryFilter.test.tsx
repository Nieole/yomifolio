/**
 * @vitest-environment jsdom
 *
 * 守审核中心两个收件箱的资料库筛选：下拉列出 Layout 交给子路由的全部资料库，选中一个就只取那个资料库的审核。
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { fetchStub } from '../test/fetchStub';
import { aiGroupingReviewPage, metadataReviewInboxPage, reviewInboxSummary } from '../test/fixtures';
import { libraryView } from '../test/libraryFixtures';
import { LayoutOutlet } from '../test/layoutOutlet';
import ReviewCenter from './ReviewCenter';

const LIBRARIES = [libraryView({ id: 3, name: '漫画' }), libraryView({ id: 8, name: '轻小说' })];

// 标签页是懒加载的，先把模块载好：等待只该覆盖列表请求，不替测试环境等 Vite 现场转换整个标签页。
beforeAll(async () => {
  await Promise.all([import('./MetadataReviews'), import('./AIGroupingReviews')]);
});

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  ['metadata', '/api/metadata/reviews', 'metadataReviews.allLibraries'],
  ['ai-grouping', '/api/ai-grouping/reviews', 'aiGroupingReviews.allLibraries'],
] as const)('the %s tab lists every library the layout provides and filters by the one chosen', async (tab, path, allKey) => {
  const stub = fetchStub()
    .on('GET', '/api/reviews/inbox/summary', reviewInboxSummary(0, 0))
    .on('GET', '/api/identification/pending', { items: [], total: 0, categories: [] })
    .on('GET', '/api/metadata/reviews', metadataReviewInboxPage([]))
    .on('GET', '/api/ai-grouping/reviews', aiGroupingReviewPage([]));
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/reviews?tab=${tab}`]}>
          <LayoutOutlet libraries={LIBRARIES}>
            <ReviewCenter />
          </LayoutOutlet>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );

  const select = await screen.findByDisplayValue(zhCN[allKey]);
  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([zhCN[allKey], '漫画', '轻小说']);

  fireEvent.change(select, { target: { value: '8' } });

  await waitFor(() => expect(stub.requests('GET', path).at(-1)?.query.get('library_id')).toBe('8'));
});
