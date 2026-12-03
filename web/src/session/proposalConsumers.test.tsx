/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useEffect, type PropsWithChildren } from 'react';
import { fetchStub, jsonResponse, type FetchStub } from '../test/fetchStub';
import { ApplicationSessionProvider, useLibraryRefresh } from './ApplicationSessionProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { useSeriesWorkspace } from '../features/series-workspace/useSeriesWorkspace';
import { metadataReviewApplication, seriesContext } from '../test/fixtures';
import { refusal } from '../test/libraryFixtures';
import type { MetadataReviewOutcome } from '../api/generated';
import { useSeriesMetadataReview } from '../pages/series-detail/hooks/useSeriesMetadataReview';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function wrapper({ children }: PropsWithChildren) {
  return (
    <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></ToastProvider>
    </LocaleProvider>
  );
}
// toasts 读出提示出口里此刻的提示文字（读数用的 <output> 也是 status，按 aria-live 区分）。
function toasts() { return Array.from(document.querySelectorAll('[role="status"][aria-live] span'), (el) => el.textContent); }
const applied = (actionName: 'apply' | 'reject') => messages[actionName === 'apply' ? 'series.toast.metadataReviewApplied' : 'series.toast.metadataReviewRejected'];
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
// serve 挂上裁决与上下文：第一次裁决等 write，之后的等 nextWrite；写进去之后系列 8 的上下文重读等 refresh。
function serve(outcome: MetadataReviewOutcome, refused?: Response) {
  vi.stubGlobal('EventSource', class { close() {} });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const write = deferred();
  const refresh = deferred();
  const nextWrite = deferred();
  let committed = false;
  let refreshing = false;
  let writes = 0;
  const stub: FetchStub = fetchStub()
    .on('POST', /^\/api\/metadata\/reviews\/\d+\/(apply|reject)$/, async (req) => {
      writes++;
      await (writes === 1 ? write.promise : nextWrite.promise);
      if (refused) return refused;
      committed = true;
      const review = Number(/reviews\/(\d+)\//.exec(req.path)?.[1]);
      return req.path.endsWith('/apply') ? metadataReviewApplication(review, outcome) : { review_id: review };
    })
    .on('GET', /^\/api\/series\/\d+\/context$/, async (req) => {
      const id = Number(/series\/(\d+)\/context/.exec(req.path)?.[1]);
      if (committed && id === 8) { refreshing = true; await refresh.promise; }
      return seriesContext(id, { series: { name: `Series ${id}` }, metadata_version: committed ? 'v2' : 'v1' });
    });
  return { stub, write, nextWrite, refresh, writes: () => writes, refreshing: () => refreshing };
}
function setup(outcome: MetadataReviewOutcome = 'applied', refused?: Response) {
  const server = serve(outcome, refused);
  const view = renderHook(() => {
    const ctx = useSeriesWorkspace({ seriesId: '8' });
    return { ctx, review: useSeriesMetadataReview(ctx), catalog: useLibraryRefresh(), reviews: useLibraryRefresh({ area: 'reviews' }) };
  }, { wrapper });
  return { ...view, ...server };
}

it.each(['apply', 'reject'] as const)('%s posts to the review it was given', async actionName => {
  const view = setup();
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  let action!: Promise<void>;
  act(() => { action = view.result.current.review[actionName](34); });
  await act(async () => { view.write.resolve(); view.refresh.resolve(); await action; });
  expect(view.stub.requests('POST', /^\/api\/metadata\/reviews\//).map(req => req.path)).toEqual([`/api/metadata/reviews/34/${actionName}`]);
});

it.each(['apply', 'reject'] as const)('announces committed %s at once, warns when the authoritative refresh fails, then retries only the query', async actionName => {
  const view = setup();
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  let action!: Promise<void>;
  act(() => { action = view.result.current.review[actionName](34); });
  await act(async () => view.write.resolve());
  await waitFor(() => expect(view.refreshing()).toBe(true));
  // 写一提交就宣告改动，不等自家的重读。
  expect(view.result.current.catalog > 0).toBe(actionName === 'apply');
  expect(view.result.current.reviews).toBeGreaterThan(0);
  expect(toasts()).toEqual([]);
  await act(async () => { view.refresh.reject(new Error('context unavailable')); await action; });
  expect(toasts()).toEqual([messages[actionName === 'apply' ? 'series.toast.savedRefreshFailed' : 'series.toast.metadataReviewRejectedRefreshFailed']]);
  expect(view.result.current.ctx.error).not.toBeNull();
  act(() => view.result.current.ctx.retry());
  await waitFor(() => expect(view.result.current.ctx.loading).toBe(false));
  expect(view.writes()).toBe(1);
});

// renderLeavablePage 把系列页的工作区与提案裁决挂进一个能单独卸下的页面，旁边另挂一直在的刷新水位读数：
// 离开页面之后，已经提交的裁决照样要宣告，读数就是看它的地方。
function renderLeavablePage() {
  const server = serve('applied');
  const shown: { current?: ReturnType<typeof useSeriesMetadataReview> & { loaded: boolean } } = {};
  function SeriesPage() {
    const ctx = useSeriesWorkspace({ seriesId: '8' });
    const review = useSeriesMetadataReview(ctx);
    useEffect(() => { shown.current = { ...review, loaded: ctx.series !== null }; });
    return null;
  }
  function Revisions() {
    return <><output data-testid="catalog">{useLibraryRefresh()}</output><output data-testid="reviews">{useLibraryRefresh({ area: 'reviews' })}</output></>;
  }
  function Harness({ open }: { open: boolean }) { return <><Revisions />{open && <SeriesPage />}</>; }
  const view = render(<Harness open />, { wrapper });
  return {
    ...server,
    page: () => shown.current!,
    leave: () => view.rerender(<Harness open={false} />),
    revision: (area: 'catalog' | 'reviews') => Number(screen.getByTestId(area).textContent),
  };
}

for (const actionName of ['apply', 'reject'] as const) {
  for (const phase of ['write', 'refresh'] as const) {
    for (const outcome of ['success', 'write failure', 'refresh failure'] as const) {
      if ((phase === 'refresh' && outcome === 'write failure') || (phase === 'write' && outcome === 'refresh failure')) continue;
      it(`a ${actionName} ${outcome} that lands after leaving the series page during ${phase} still announces what it committed and says nothing`, async () => {
        const view = renderLeavablePage();
        await waitFor(() => expect(view.page().loaded).toBe(true));
        let action!: Promise<void>;
        act(() => { action = view.page()[actionName](34); });
        if (phase === 'refresh') {
          await act(async () => view.write.resolve());
          await waitFor(() => expect(view.refreshing()).toBe(true));
        }
        view.leave();
        const contextReads = view.stub.requests('GET', '/api/series/8/context').length;
        await act(async () => {
          if (outcome === 'write failure') view.write.reject(new Error('write unavailable'));
          else view.write.resolve();
          if (outcome === 'refresh failure') view.refresh.reject(new Error('context unavailable'));
          else view.refresh.resolve();
          await action;
        });
        expect(toasts()).toEqual([]);
        expect(view.stub.requests('GET', '/api/series/8/context')).toHaveLength(contextReads);
        expect(view.revision('catalog') > 0).toBe(outcome !== 'write failure' && actionName === 'apply');
        expect(view.revision('reviews') > 0).toBe(outcome !== 'write failure');
      });
    }
  }
}

for (const actionName of ['apply', 'reject'] as const) {
  it(`${actionName} write that never reaches the server says its own failure, invalidates nothing; an explicit write retry can succeed`, async () => {
    const view = setup();
    await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
    let action!: Promise<void>;
    act(() => { action = view.result.current.review[actionName](34); });
    await act(async () => { view.write.reject(new TypeError('Failed to fetch')); await action; });
    expect(view.result.current.catalog).toBe(0);
    expect(view.result.current.reviews).toBe(0);
    expect(view.refreshing()).toBe(false);
    expect(toasts()).toEqual([messages[actionName === 'apply' ? 'series.toast.metadataReviewApplyFailed' : 'series.toast.metadataReviewRejectFailed']]);
    expect(view.result.current.review.busyMetadataReviewId).toBeNull();
    act(() => { action = view.result.current.review[actionName](34); });
    await act(async () => view.nextWrite.resolve());
    await waitFor(() => expect(view.refreshing()).toBe(true));
    await act(async () => { view.refresh.resolve(); await action; });
    expect(view.result.current.ctx.metadataVersion).toBe('v2');
    expect(toasts().at(-1)).toBe(applied(actionName));
    expect(view.result.current.catalog > 0).toBe(actionName === 'apply');
    expect(view.result.current.reviews).toBeGreaterThan(0);
    expect(view.writes()).toBe(2);
  });

  it(`${actionName} cannot duplicate a pending decision, and stays busy on it until the reread lands`, async () => {
    const view = setup();
    await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
    let action!: Promise<void>;
    act(() => { action = view.result.current.review[actionName](34); });
    await act(async () => view.result.current.review[actionName](35));
    expect(view.writes()).toBe(1);
    expect(view.result.current.review.busyMetadataReviewId).toBe(34);
    await act(async () => view.write.resolve());
    await waitFor(() => expect(view.refreshing()).toBe(true));
    expect(view.result.current.review.busyMetadataReviewId).toBe(34);
    await act(async () => { view.refresh.resolve(); await action; });
    expect(view.result.current.review.busyMetadataReviewId).toBeNull();
    expect(toasts()).toEqual([applied(actionName)]);
  });
}

it('does not declare a metadata commit when apply reports no changes and the query fails', async () => {
  const view = setup('no_changes');
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  let action!: Promise<void>;
  act(() => { action = view.result.current.review.apply(34); });
  await act(async () => view.write.resolve());
  await waitFor(() => expect(view.refreshing()).toBe(true));
  await act(async () => { view.refresh.reject(new Error('context unavailable')); await action; });
  expect(toasts()).toEqual([messages['series.content.loadFailed']]);
  expect(view.result.current.catalog).toBe(0);
  expect(view.result.current.reviews).toBe(0);
  expect(view.writes()).toBe(1);
});

it('a failed real context GET after apply must not be swallowed into an ordinary success toast', async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  let action!: Promise<void>;
  act(() => { action = view.result.current.review.apply(34); });
  await act(async () => view.write.resolve());
  await waitFor(() => expect(view.refreshing()).toBe(true));
  await act(async () => { view.refresh.reject(new Error('context unavailable')); await action; });
  expect(view.writes()).toBe(1);
  expect(view.result.current.ctx.error).not.toBeNull();
  expect(toasts()).toEqual([messages['series.toast.savedRefreshFailed']]);
});

it.each(['apply', 'reject'] as const)('%s decided elsewhere first says so in the server\'s words, and changes nothing here', async actionName => {
  const view = setup('applied', jsonResponse(refusal('metadata_review_not_pending', '这条元数据提案已经处理过了（可能在另一个标签页），刷新后再看。'), { status: 409 }));
  await waitFor(() => expect(view.result.current.ctx.series?.id).toBe(8));
  let action!: Promise<void>;
  act(() => { action = view.result.current.review[actionName](34); });
  await act(async () => { view.write.resolve(); await action; });
  expect(toasts()).toEqual(['这条元数据提案已经处理过了（可能在另一个标签页），刷新后再看。']);
  expect(view.result.current.catalog).toBe(0);
  expect(view.result.current.reviews).toBe(0);
  expect(view.refreshing()).toBe(false);
});
