/**
 * @vitest-environment jsdom
 *
 * 守审核中心标签上的待办计数：元数据与分组的计数取自收件箱汇总，待人工的取自待人工列表的总数；
 * 取不到时留着上一次的计数，不清零冒充「已处理完」。
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { fetchStub, networkError } from '../test/fetchStub';
import ReviewCenter from './ReviewCenter';

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>
          <ReviewCenter />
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
    .on('GET', '/api/reviews/inbox/summary', { counts: { metadata: 3, ai_grouping: 2, total: 5 } })
    .on('GET', '/api/identification/pending', { items: [], total: 4, categories: [] })
    .on('GET', '/api/metadata/reviews', { items: [], total: 0, limit: 30, offset: 0 });
  renderPage();

  await waitFor(() => expect(within(tab('reviewCenter.tab.identification')).getByText('4')).toBeTruthy());
  expect(within(tab('reviewCenter.tab.metadata')).getByText('3')).toBeTruthy();
  expect(within(tab('reviewCenter.tab.aiGrouping')).getByText('2')).toBeTruthy();
  expect(stub.requests('GET', '/api/identification/pending').map((req) => Object.fromEntries(req.query))).toEqual([{ limit: '0' }]);
});

it('shows no made-up count when the counts cannot be read', async () => {
  const stub = fetchStub()
    .on('GET', '/api/reviews/inbox/summary', networkError())
    .on('GET', '/api/identification/pending', networkError())
    .on('GET', '/api/metadata/reviews', { items: [], total: 0, limit: 30, offset: 0 });
  renderPage();

  await screen.findByText(zhCN['metadataReviews.empty']);
  expect(stub.requests('GET', '/api/reviews/inbox/summary')).toHaveLength(1);
  expect(stub.requests('GET', '/api/identification/pending')).toHaveLength(1);
  for (const key of ['reviewCenter.tab.metadata', 'reviewCenter.tab.aiGrouping', 'reviewCenter.tab.identification']) {
    expect(tab(key).textContent).toBe(zhCN[key]);
  }
});
