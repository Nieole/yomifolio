/**
 * @vitest-environment jsdom
 *
 * 守提案收件箱交给审阅队列的 adapter：标记经批量端点、带上选的应用模式提交，批量结果的各桶原样进汇总，有应用的批次
 * 刷新目录。破了的话，汇总把被抢先的算成失败，或应用了提案的书架与系列页不刷新。
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider, useLibraryRefresh } from '../session/ApplicationSessionProvider';
import { fetchStub } from '../test/fetchStub';
import { fakeIntersectionObserver } from '../test/intersectionObserver';
import { LayoutOutlet } from '../test/layoutOutlet';
import { metadataReviewBatch, metadataReviewInboxItem, metadataReviewInboxPage } from '../test/fixtures';
import MetadataReviews from './MetadataReviews';

// 会话连接用的 EventSource 桩：这里只需要它能建起来。
class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

// 渲染时记下目录水位：页面上看得到的那次提交里，它已经是最新的。
let catalogWatermark = 0;
function CatalogWatcher() {
  catalogWatermark = useLibraryRefresh();
  return null;
}

function renderPage() {
  return render(
    <MemoryRouter>
      <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
        <ToastProvider>
          <ApplicationSessionProvider identity="1:admin" isAdmin>
            <CatalogWatcher />
            <LayoutOutlet><MetadataReviews /></LayoutOutlet>
          </ApplicationSessionProvider>
        </ToastProvider>
      </LocaleProvider>
    </MemoryRouter>,
  );
}

function summary(counts: Record<'applied' | 'rejected' | 'partial' | 'skipped' | 'conflict' | 'failed', number>) {
  return Object.entries(counts).reduce((text, [bucket, count]) => text.replace(`{{${bucket}}}`, String(count)), messages['reviewInbox.toast.markedApplied']);
}

beforeEach(() => {
  catalogWatermark = 0;
  vi.stubGlobal('EventSource', Source);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows conflicts, no changes and faults separately after a partial-apply request', async () => {
  fakeIntersectionObserver();
  let submitted = false;
  const item = (id: number) => metadataReviewInboxItem(id, { series_name: `Series ${id}` });
  const stub = fetchStub()
    .on('POST', '/api/metadata/reviews/bulk-apply', () => {
      submitted = true;
      return metadataReviewBatch({ mode: 'fill_empty', conflict: [1], skipped: [2], failed: [3] });
    })
    .on('GET', '/api/metadata/reviews', () => metadataReviewInboxPage(submitted ? [item(2), item(3)] : [item(1), item(2), item(3)]));
  renderPage();
  await screen.findAllByText('Series 1');
  screen.getAllByTitle(messages['reviewInbox.markApply']).forEach(mark => fireEvent.click(mark));
  fireEvent.click(screen.getByText(messages['reviewInbox.applyMarked']));
  expect(await screen.findByText(summary({ applied: 0, rejected: 0, partial: 0, skipped: 1, conflict: 1, failed: 1 }))).toBeTruthy();
  expect(stub.requests('POST', '/api/metadata/reviews/bulk-apply').map(req => req.body)).toEqual([{ review_ids: [1, 2, 3], mode: 'fill_empty' }]);
  await screen.findAllByText('Series 2');
  expect(screen.queryAllByText('Series 1')).toHaveLength(0);
  expect(catalogWatermark).toBe(0);
});

it('submits apply and reject marks to their bulk endpoints with the chosen mode, and a batch that applied refreshes the catalog', async () => {
  fakeIntersectionObserver();
  const stub = fetchStub()
    .on('GET', '/api/metadata/reviews', metadataReviewInboxPage([1, 2, 3].map((id) => metadataReviewInboxItem(id))))
    .on('POST', '/api/metadata/reviews/bulk-apply', (req) => metadataReviewBatch({ mode: 'all', applied: (req.body as { review_ids: number[] }).review_ids }))
    .on('POST', '/api/metadata/reviews/bulk-reject', (req) => metadataReviewBatch({ mode: 'all', rejected: (req.body as { review_ids: number[] }).review_ids }));
  renderPage();
  await screen.findByText('已加载 3 / 3');
  expect(screen.getByText(/应用.*数据库.*锁定.*模型.*原文件/)).toBeTruthy();
  const applyMarks = screen.getAllByTitle(messages['reviewInbox.markApply']);
  fireEvent.click(applyMarks[0]);
  fireEvent.click(applyMarks[1]);
  fireEvent.click(screen.getAllByTitle(messages['reviewInbox.markReject'])[2]);
  fireEvent.change(screen.getByDisplayValue(messages['metadataReviews.mode.fillEmpty']), { target: { value: 'all' } });

  fireEvent.click(screen.getByText(messages['reviewInbox.applyMarked']));

  await screen.findByText(summary({ applied: 2, rejected: 1, partial: 0, skipped: 0, conflict: 0, failed: 0 }));
  expect(stub.requests('POST', /^\/api\/metadata\/reviews\/bulk-/).map((req) => [req.path, req.body])).toEqual([
    ['/api/metadata/reviews/bulk-apply', { review_ids: [1, 2], mode: 'all' }],
    ['/api/metadata/reviews/bulk-reject', { review_ids: [3], mode: 'all' }],
  ]);
  expect(catalogWatermark).toBeGreaterThan(0);
});
