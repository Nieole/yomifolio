/**
 * @vitest-environment jsdom
 *
 * 守 AI 分组收件箱的取数生命周期：换了筛选条件就放下上一份列表请求；审核区的刷新重取列表，别的区域的刷新不碰它。
 * 提案收件箱的同一组承诺由审阅队列守（features/review-queue）。
 */

import type { PropsWithChildren, ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { ApplicationSessionProvider, useLibraryInvalidation } from '../session/ApplicationSessionProvider';
import type { LibraryChange } from '../session/refreshHits';
import AIGroupingReviews from './AIGroupingReviews';
import { fetchStub, hang } from '../test/fetchStub';
import { LayoutOutlet } from '../test/layoutOutlet';
import { aiGroupingCollection, aiGroupingReview, aiGroupingReviewPage } from '../test/fixtures';

class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

function aiReview(id: number) {
  return aiGroupingReview(id, { status: 'applied', collections: [aiGroupingCollection(id * 100, id, { status: 'applied' })] });
}

let invalidate: (change?: LibraryChange) => void = () => {};
function Invalidator() {
  invalidate = useLibraryInvalidation();
  return null;
}

function Session({ children }: PropsWithChildren) {
  return (
    <ApplicationSessionProvider identity="1:admin" isAdmin>
      <Invalidator />
      {children}
    </ApplicationSessionProvider>
  );
}

function renderPage(node: ReactElement) {
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>
          <Session>{node}</Session>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal('EventSource', Source);
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('审阅收件箱换筛选条件', () => {
  it('分组提案：换了状态就放下旧状态那份请求', async () => {
    const stub = fetchStub().on('GET', '/api/ai-grouping/reviews', (req) =>
      req.query.get('status') === 'pending' ? hang()() : aiGroupingReviewPage([aiReview(9)]));
    const { container } = renderPage(<LayoutOutlet><AIGroupingReviews /></LayoutOutlet>);
    await waitFor(() => expect(stub.requests('GET', '/api/ai-grouping/reviews')).toHaveLength(1));

    fireEvent.change(container.querySelectorAll('select')[1] as HTMLSelectElement, { target: { value: 'applied' } });

    await screen.findAllByText('审核单 #9');
    expect(stub.requests('GET', '/api/ai-grouping/reviews')[0].signal?.aborted).toBe(true);
  });
});

describe('审阅收件箱跟随审核区的刷新', () => {
  it('分组提案：审核区刷新就重取，目录刷新不重取', async () => {
    let id = 9;
    const stub = fetchStub().on('GET', '/api/ai-grouping/reviews', () => (aiGroupingReviewPage([aiReview(id)])));
    renderPage(<LayoutOutlet><AIGroupingReviews /></LayoutOutlet>);
    await screen.findAllByText('审核单 #9');

    act(() => invalidate({ areas: ['catalog'] }));
    expect(stub.requests('GET', '/api/ai-grouping/reviews')).toHaveLength(1);

    id = 10;
    act(() => invalidate({ areas: ['reviews'] }));
    await screen.findAllByText('审核单 #10');
    expect(stub.requests('GET', '/api/ai-grouping/reviews')).toHaveLength(2);
  });
});
