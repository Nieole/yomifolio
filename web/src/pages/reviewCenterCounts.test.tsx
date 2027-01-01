/**
 * @vitest-environment jsdom
 *
 * 守审核中心标签上的待办计数：元数据的计数取自收件箱汇总，待人工的取自待人工列表的总数；
 * 取不到时留着上一次的计数，不清零冒充「已处理完」；离开审核中心时中止还在途的计数读取。
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { fetchStub, networkError } from '../test/fetchStub';
import { LayoutOutlet } from '../test/layoutOutlet';
import ReviewCenter from './ReviewCenter';
import { ReviewRoute } from './ReviewRoute';
import { metadataReviewInboxPage, reviewInboxSummary } from '../test/fixtures';

// 两个标签页都是懒加载的，渲染前先把模块载好：等待期限只该覆盖计数与列表的请求，不该替测试环境等 Vite
// 现场转换并执行整个标签页——机器一忙，单这一步就耗光 findBy 的期限，页面一直停在加载中。
beforeAll(async () => {
  await Promise.all([import('./MetadataReviews'), import('./identification-pending')]);
});

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage(path = '/reviews') {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <ReviewRoute><LayoutOutlet><ReviewCenter /></LayoutOutlet></ReviewRoute>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

function tab(key: string) {
  return screen.getByRole('button', { name: new RegExp(zhCN[key]) });
}

it('shows the pending count of each tab', async () => {
  const stub = fetchStub()
    .on('GET', '/api/reviews/inbox/summary', reviewInboxSummary(3))
    .on('GET', '/api/identification/pending', { items: [], total: 4, categories: [] })
    .on('GET', '/api/metadata/reviews', metadataReviewInboxPage([]));
  renderPage();

  // 等计数落地按文本找：tab() 按角色找，要给整页每个按钮算可访问名，机器一忙，单次落空的检查就能耗光
  // 期限。计数落在哪个标签上由随后的 tab() 同步再认。
  await screen.findByText('4');
  expect(within(tab('reviewCenter.tab.identification')).getByText('4')).toBeTruthy();
  expect(within(tab('reviewCenter.tab.metadata')).getByText('3')).toBeTruthy();
  expect(stub.requests('GET', '/api/identification/pending').map((req) => Object.fromEntries(req.query))).toEqual([{ limit: '0' }]);
});

it('shows no made-up count when the counts cannot be read', async () => {
  const stub = fetchStub()
    .on('GET', '/api/reviews/inbox/summary', networkError())
    .on('GET', '/api/identification/pending', networkError())
    .on('GET', '/api/metadata/reviews', metadataReviewInboxPage([]));
  renderPage();

  await screen.findByText(zhCN['metadataReviews.empty']);
  expect(stub.requests('GET', '/api/reviews/inbox/summary')).toHaveLength(1);
  expect(stub.requests('GET', '/api/identification/pending')).toHaveLength(1);
  for (const key of ['reviewCenter.tab.metadata', 'reviewCenter.tab.identification']) {
    expect(tab(key).textContent).toBe(zhCN[key]);
  }
});

it('aborts the count reads still in flight when the review center is left', async () => {
  const stub = fetchStub()
    .on('GET', '/api/reviews/inbox/summary', () => new Promise(() => {}))
    .on('GET', '/api/identification/pending', () => new Promise(() => {}))
    .on('GET', '/api/metadata/reviews', metadataReviewInboxPage([]));
  const page = (show: boolean) => (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>{show ? <LayoutOutlet><ReviewCenter /></LayoutOutlet> : null}</MemoryRouter>
      </ToastProvider>
    </LocaleProvider>
  );
  const view = render(page(true));
  await waitFor(() => expect(stub.requests('GET', '/api/identification/pending')).toHaveLength(1));

  view.rerender(page(false));

  const counts = [...stub.requests('GET', '/api/reviews/inbox/summary'), ...stub.requests('GET', '/api/identification/pending')];
  expect(counts.map((req) => req.signal?.aborted)).toEqual([true, true]);
});

it('explains the retired tab and links to collections', () => {
  fetchStub()
    .on('GET', '/api/reviews/inbox/summary', reviewInboxSummary(0))
    .on('GET', '/api/identification/pending', { items: [], total: 0, categories: [] });
  renderPage('/reviews?tab=ai-grouping');
  expect(screen.getByText(/AI 智能分组已移除/)).toBeTruthy();
  expect(screen.getByRole('link', { name: '查看合集' }).getAttribute('href')).toBe('/collections');
});
