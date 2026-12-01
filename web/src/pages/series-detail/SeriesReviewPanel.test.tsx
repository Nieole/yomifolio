/**
 * @vitest-environment jsdom
 *
 * 守个人短评的读写：读出自己的评分与短评，保存时带上去掉首尾空白的短评，读写失败各提示原因；
 * 换系列时中止上一个系列的读取，它迟到的短评不画到新系列上。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { fetchStub, jsonResponse, networkError } from '../../test/fetchStub';
import { SeriesReviewPanel } from './SeriesReviewPanel';

function renderPanel(seriesId = 6) {
  const ui = (id: number) => (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <SeriesReviewPanel seriesId={id} />
      </ToastProvider>
    </LocaleProvider>
  );
  const view = render(ui(seriesId));
  return { switchTo: (id: number) => view.rerender(ui(id)) };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SeriesReviewPanel', () => {
  it('shows my saved review and saves the edited one', async () => {
    const stub = fetchStub()
      .on('GET', '/api/series/6/review', { exists: true, rating: 4, review: '好看' })
      .on('PUT', '/api/series/6/review', {});
    renderPanel();
    const note = await screen.findByPlaceholderText(zhCN['seriesReview.notePlaceholder']);
    expect((note as HTMLTextAreaElement).value).toBe('好看');
    expect(screen.getByText('4/5')).toBeTruthy();

    fireEvent.change(note, { target: { value: '  越看越好看  ' } });
    fireEvent.click(screen.getByRole('button', { name: zhCN['seriesReview.save'] }));

    expect(await screen.findByText(zhCN['seriesReview.saved'])).toBeTruthy();
    const [req] = stub.requests('PUT', '/api/series/6/review');
    expect(req.headers.get('Content-Type')).toBe('application/json');
    expect(req.body).toEqual({ rating: 4, review: '越看越好看' });
  });

  it('reports the localized failure when the review cannot be read', async () => {
    fetchStub().on('GET', '/api/series/6/review', networkError());
    renderPanel();

    expect(await screen.findByText(zhCN['seriesReview.loadFailed'])).toBeTruthy();
    expect(((await screen.findByPlaceholderText(zhCN['seriesReview.notePlaceholder'])) as HTMLTextAreaElement).value).toBe('');
  });

  it('switching series aborts the previous read and never draws its late review on the new series', async () => {
    const late = Promise.withResolvers<unknown>();
    const stub = fetchStub()
      .on('GET', '/api/series/6/review', () => late.promise)
      .on('GET', '/api/series/7/review', { exists: true, rating: 2, review: '新系列的短评' });
    const panel = renderPanel(6);
    panel.switchTo(7);

    const note = await screen.findByPlaceholderText(zhCN['seriesReview.notePlaceholder']);
    expect((note as HTMLTextAreaElement).value).toBe('新系列的短评');
    const [old] = stub.requests('GET', '/api/series/6/review');
    expect(old.signal?.aborted).toBe(true);
    await act(async () => {
      late.resolve({ exists: true, rating: 5, review: '旧系列的短评' });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect((note as HTMLTextAreaElement).value).toBe('新系列的短评');
  });

  it('reports why the save was refused', async () => {
    fetchStub()
      .on('GET', '/api/series/6/review', { exists: false, rating: null, review: '' })
      .on('PUT', '/api/series/6/review', jsonResponse({ error: '短评过长' }, { status: 400 }));
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: zhCN['seriesReview.save'] }));

    expect(await screen.findByText('短评过长')).toBeTruthy();
  });
});
