/**
 * @vitest-environment jsdom
 *
 * 守 AI 分组批量裁决的汇总提示：每条审核的结局都落进与元数据提案同一套的计数，提示里每个数都有值。
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import type { AIGroupingReviewApplication } from '../api/generated';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { LayoutOutlet } from '../test/layoutOutlet';
import { aiGroupingReview, aiGroupingReviewPage } from '../test/fixtures';
import { refusal } from '../test/libraryFixtures';
import AIGroupingReviews from './AIGroupingReviews';

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function application(id: number, applied: number, skipped: number): AIGroupingReviewApplication {
  return { review: aiGroupingReview(id, { status: skipped > 0 ? 'pending' : 'applied' }), applied, skipped };
}

it('counts every review of a marked batch in the summary, each count with its value', async () => {
  const reviews = [1, 2, 3, 4, 5, 6].map((id) => aiGroupingReview(id));
  const stub = fetchStub()
    .on('GET', '/api/ai-grouping/reviews', aiGroupingReviewPage(reviews))
    // 1 全部建成合集；2 建了一部分，另一条候选的系列都已删除，审核还留着；3 候选的系列都已删除；
    // 4 在别处已处理过；5 服务端意外出错；6 驳回。
    .on('POST', '/api/ai-grouping/reviews/1/apply', application(1, 2, 0))
    .on('POST', '/api/ai-grouping/reviews/2/apply', application(2, 1, 1))
    .on('POST', '/api/ai-grouping/reviews/3/apply', jsonResponse(refusal('ai_grouping_series_gone', '候选里的系列都已删除。'), { status: 409 }))
    .on('POST', '/api/ai-grouping/reviews/4/apply', jsonResponse(refusal('ai_grouping_not_pending', '这条审核已处理过。'), { status: 409 }))
    .on('POST', '/api/ai-grouping/reviews/5/apply', jsonResponse(refusal('internal'), { status: 500 }))
    .on('POST', '/api/ai-grouping/reviews/6/reject', { review: aiGroupingReview(6, { status: 'rejected' }) });
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>
          <LayoutOutlet><AIGroupingReviews /></LayoutOutlet>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
  await screen.findByText('审核单 #6');

  const applyMarks = screen.getAllByTitle(zhCN['reviewInbox.markApply']);
  const rejectMarks = screen.getAllByTitle(zhCN['reviewInbox.markReject']);
  for (const index of [0, 1, 2, 3, 4]) fireEvent.click(applyMarks[index]);
  fireEvent.click(rejectMarks[5]);
  fireEvent.click(screen.getByText(zhCN['reviewInbox.applyMarked']));

  expect(await screen.findByText('已同意 1 项，已拒绝 1 项，部分应用 1 项，跳过 1 项，已被处理 1 项，失败 1 项')).toBeTruthy();
  expect(stub.requests('POST', /^\/api\/ai-grouping\/reviews\//).map((req) => req.path)).toEqual([
    '/api/ai-grouping/reviews/1/apply',
    '/api/ai-grouping/reviews/2/apply',
    '/api/ai-grouping/reviews/3/apply',
    '/api/ai-grouping/reviews/4/apply',
    '/api/ai-grouping/reviews/5/apply',
    '/api/ai-grouping/reviews/6/reject',
  ]);
});
