/**
 * @vitest-environment jsdom
 *
 * 守 AI 分组收件箱交给审阅队列的 adapter：按所选资料库与状态取页；每条审核单独提交，结局归进与提案审核同一套的
 * 6 个桶；已处理的审核标不上；应用了的审核刷新合集与审核区。破了的话，汇总把被抢先的算成失败，或应用了分组后
 * 合集页与审核计数还是旧的。
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import type { AIGroupingReviewApplication } from '../api/generated';
import { ApplicationSessionProvider, useLibraryRefresh } from '../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { fakeIntersectionObserver } from '../test/intersectionObserver';
import { LayoutOutlet } from '../test/layoutOutlet';
import { aiGroupingReview, aiGroupingReviewPage, reviewInboxSummary } from '../test/fixtures';
import { libraryView, refusal } from '../test/libraryFixtures';
import AIGroupingReviews from './AIGroupingReviews';
import ReviewCenter from './ReviewCenter';

// 会话连接用的 EventSource 桩：这里只需要它能建起来。
class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

// 渲染时记下两个区域的水位：页面上看得到的那次提交里，它们已经是最新的。
const watermarks = { collections: 0, reviews: 0 };
function AreaWatcher() {
  watermarks.collections = useLibraryRefresh({ area: 'collections' });
  watermarks.reviews = useLibraryRefresh({ area: 'reviews' });
  return null;
}

function renderInSession(page: React.ReactElement, path = '/') {
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <ApplicationSessionProvider identity="1:admin" isAdmin>
            <AreaWatcher />
            <LayoutOutlet libraries={[libraryView({ id: 1, name: '主库' }), libraryView({ id: 2, name: '副库' })]}>{page}</LayoutOutlet>
          </ApplicationSessionProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

function application(id: number, applied: number, skipped: number): AIGroupingReviewApplication {
  return { review: aiGroupingReview(id, { status: skipped > 0 ? 'pending' : 'applied' }), applied, skipped };
}

function summary(counts: Partial<Record<'applied' | 'rejected' | 'partial' | 'skipped' | 'conflict' | 'failed', number>>, reason?: string) {
  const text = Object.entries({ applied: 0, rejected: 0, partial: 0, skipped: 0, conflict: 0, failed: 0, ...counts })
    .reduce((message, [bucket, count]) => message.replace(`{{${bucket}}}`, String(count)), zhCN['reviewInbox.toast.markedApplied']);
  return reason === undefined ? text : zhCN['reviewInbox.toast.firstFailure'].replace('{{summary}}', text).replace('{{reason}}', reason);
}

function markedSummary(apply: number, reject: number) {
  return zhCN['reviewInbox.markedSummary'].replace('{{apply}}', String(apply)).replace('{{reject}}', String(reject));
}

/** mark 在左栏给第 index 条审核打上标记。 */
function mark(action: 'apply' | 'reject', index: number) {
  fireEvent.click(screen.getAllByTitle(zhCN[action === 'apply' ? 'reviewInbox.markApply' : 'reviewInbox.markReject'])[index]);
}

beforeAll(async () => {
  // 审核中心的标签页是懒加载的，先把模块载好，等待期限只覆盖请求。
  await import('./AIGroupingReviews');
});

beforeEach(() => {
  watermarks.collections = 0;
  watermarks.reviews = 0;
  vi.stubGlobal('EventSource', Source);
  fakeIntersectionObserver();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('取页', () => {
  it('按所选的资料库与状态取页，换了状态就取新状态的第一页', async () => {
    const stub = fetchStub().on('GET', '/api/ai-grouping/reviews', (req) =>
      aiGroupingReviewPage([aiGroupingReview(req.query.get('status') === 'applied' ? 9 : 1)]));
    const { container } = renderInSession(<AIGroupingReviews />);
    await screen.findAllByText('审核单 #1');

    const [library, status] = container.querySelectorAll('select');
    fireEvent.change(library, { target: { value: '2' } });
    await waitFor(() => expect(stub.requests('GET', '/api/ai-grouping/reviews')).toHaveLength(2));
    fireEvent.change(status, { target: { value: 'applied' } });

    await screen.findAllByText('审核单 #9');
    expect(stub.requests('GET', '/api/ai-grouping/reviews').map((req) => Object.fromEntries(req.query))).toEqual([
      { library_id: '0', status: 'pending', limit: '20', offset: '0' },
      { library_id: '2', status: 'pending', limit: '20', offset: '0' },
      { library_id: '2', status: 'applied', limit: '20', offset: '0' },
    ]);
  });
});

describe('执行标记', () => {
  it('每条审核单独提交，结局归进 6 个桶；一条失败不拦后面的，汇总带上第一个失败的原因，失败的标记留着', async () => {
    const stub = fetchStub()
      .on('GET', '/api/ai-grouping/reviews', aiGroupingReviewPage([1, 2, 3, 4, 5, 6].map((id) => aiGroupingReview(id))))
      // 1 全部建成合集；2 建了一部分，另一条候选的系列都已删除，审核还留着；3 候选的系列都已删除；
      // 4 在别处已处理过；5 服务端出错；6 驳回。
      .on('POST', '/api/ai-grouping/reviews/1/apply', application(1, 2, 0))
      .on('POST', '/api/ai-grouping/reviews/2/apply', application(2, 1, 1))
      .on('POST', '/api/ai-grouping/reviews/3/apply', jsonResponse(refusal('ai_grouping_series_gone', '候选里的系列都已删除。'), { status: 409 }))
      .on('POST', '/api/ai-grouping/reviews/4/apply', jsonResponse(refusal('ai_grouping_not_pending', '这条审核已处理过。'), { status: 409 }))
      .on('POST', '/api/ai-grouping/reviews/5/apply', jsonResponse(refusal('internal', '数据库正忙'), { status: 500 }))
      .on('POST', '/api/ai-grouping/reviews/6/reject', { review: aiGroupingReview(6, { status: 'rejected' }) });
    renderInSession(<AIGroupingReviews />);
    await screen.findByText('审核单 #6');
    for (const index of [0, 1, 2, 3, 4]) mark('apply', index);
    mark('reject', 5);

    fireEvent.click(screen.getByText(zhCN['reviewInbox.applyMarked']));

    await screen.findByText(summary({ applied: 1, rejected: 1, partial: 1, skipped: 1, conflict: 1, failed: 1 }, '数据库正忙'));
    expect(stub.requests('POST', /^\/api\/ai-grouping\/reviews\//).map((req) => req.path)).toEqual([
      '/api/ai-grouping/reviews/1/apply',
      '/api/ai-grouping/reviews/2/apply',
      '/api/ai-grouping/reviews/3/apply',
      '/api/ai-grouping/reviews/4/apply',
      '/api/ai-grouping/reviews/5/apply',
      '/api/ai-grouping/reviews/6/reject',
    ]);
    expect(screen.getAllByText(markedSummary(1, 0)).length).toBeGreaterThan(0);
  });

  it('已处理的审核标不上', async () => {
    fetchStub().on('GET', '/api/ai-grouping/reviews', aiGroupingReviewPage([aiGroupingReview(1, { status: 'applied' }), aiGroupingReview(2)]));
    renderInSession(<AIGroupingReviews />);
    await screen.findByText('审核单 #2');

    mark('apply', 0);
    expect(screen.queryByText(zhCN['reviewInbox.applyMarked'])).toBeNull();

    mark('apply', 1);
    expect(screen.getAllByText(markedSummary(1, 0)).length).toBeGreaterThan(0);
  });

  it('应用了审核就刷新合集与审核区，只驳回或什么也没建的不刷新', async () => {
    fetchStub()
      .on('GET', '/api/ai-grouping/reviews', aiGroupingReviewPage([1, 2, 3].map((id) => aiGroupingReview(id))))
      .on('POST', '/api/ai-grouping/reviews/1/apply', jsonResponse(refusal('ai_grouping_series_gone', '候选里的系列都已删除。'), { status: 409 }))
      .on('POST', '/api/ai-grouping/reviews/2/reject', { review: aiGroupingReview(2, { status: 'rejected' }) })
      .on('POST', '/api/ai-grouping/reviews/3/apply', application(3, 1, 0));
    renderInSession(<AIGroupingReviews />);
    await screen.findByText('审核单 #3');
    mark('apply', 0);
    mark('reject', 1);

    fireEvent.click(screen.getByText(zhCN['reviewInbox.applyMarked']));

    await screen.findByText(summary({ rejected: 1, skipped: 1 }));
    expect(watermarks).toEqual({ collections: 0, reviews: 0 });

    mark('apply', 2);
    fireEvent.click(screen.getByText(zhCN['reviewInbox.applyMarked']));

    await screen.findByText(summary({ applied: 1 }));
    expect(watermarks).toEqual({ collections: 1, reviews: 1 });
  });

  it('在审核中心里应用后，标签上的待办计数跟着刷新', async () => {
    let pending = 2;
    fetchStub()
      .on('GET', '/api/reviews/inbox/summary', () => reviewInboxSummary(0, pending))
      .on('GET', '/api/identification/pending', { items: [], total: 0, categories: [] })
      .on('GET', '/api/ai-grouping/reviews', aiGroupingReviewPage([1, 2].map((id) => aiGroupingReview(id))))
      .on('POST', '/api/ai-grouping/reviews/1/apply', () => {
        pending = 1;
        return application(1, 1, 0);
      });
    renderInSession(<ReviewCenter />, '/?tab=ai-grouping');
    const tab = () => screen.getByRole('button', { name: new RegExp(zhCN['reviewCenter.tab.aiGrouping']) });
    await screen.findByText('审核单 #2');
    await waitFor(() => expect(within(tab()).getByText('2')).toBeTruthy());
    mark('apply', 0);

    fireEvent.click(screen.getByText(zhCN['reviewInbox.applyMarked']));

    await waitFor(() => expect(within(tab()).getByText('1')).toBeTruthy());
  });
});
