/**
 * @vitest-environment jsdom
 *
 * 守两个审阅收件箱的失败路径也认世代号：换筛选条件后旧条件那份请求失败时，只准清空它自己那一代，
 * 不能把新条件已经取回并渲染出来的列表整份抹掉——界面会毫无征兆地退回「当前没有待审核的…」。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import AIGroupingReviews from './AIGroupingReviews';
import MetadataReviews from './MetadataReviews';
import { fetchStub } from '../test/fetchStub';
import { LayoutOutlet } from '../test/layoutOutlet';
import { aiGroupingCollection, aiGroupingReview, aiGroupingReviewPage, metadataReviewInboxItem, metadataReviewInboxPage } from '../test/fixtures';

class FakeIntersectionObserver implements IntersectionObserver {
  root: Element | null = null;
  rootMargin = '';
  thresholds: number[] = [];
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] { return []; }
}

/** 受控 promise：旧条件那份请求什么时候失败由用例说了算，不看机器快慢。 */
function deferred<T>() {
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((_resolve, reject) => { fail = reject; });
  return { promise, fail };
}

function metadataItem(id: number, seriesName: string) {
  return metadataReviewInboxItem(id, { provider: 'anilist', series_name: seriesName });
}

function aiReview(id: number) {
  return aiGroupingReview(id, { status: 'applied', collections: [aiGroupingCollection(id * 100, id, { status: 'applied' })] });
}

function renderPage(node: React.ReactElement) {
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>{node}</MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('审阅收件箱换筛选条件后旧请求失败', () => {
  it('元数据提案：旧关键词那份失败，不清空新关键词已经列出来的提案', async () => {
    const stale = deferred<never>();
    const stub = fetchStub().on('GET', '/api/metadata/reviews', (req) => {
      if (!req.query.get('q')) return stale.promise;
      return metadataReviewInboxPage([metadataItem(9, '新关键词的系列')]);
    });

    renderPage(<LayoutOutlet><MetadataReviews /></LayoutOutlet>);

    // 首屏那份挂着不回；用户改关键词再查，新条件这份先落地。
    fireEvent.change(screen.getByPlaceholderText(zhCN['metadataReviews.searchPlaceholder']), { target: { value: '新关键词' } });
    fireEvent.click(screen.getByText('搜索'));
    // 左栏与右栏各列一次，取全部。
    await screen.findAllByText('新关键词的系列');

    expect(stub.requests('GET', '/api/metadata/reviews').map((req) => Object.fromEntries(req.query))).toEqual([
      { library_id: '0', provider: '', q: '', limit: '30', offset: '0' },
      { library_id: '0', provider: '', q: '新关键词', limit: '30', offset: '0' },
    ]);

    await act(async () => { stale.fail(new TypeError('Failed to fetch')); });

    expect(screen.getAllByText('新关键词的系列').length).toBeGreaterThan(0);
    expect(screen.queryByText(zhCN['metadataReviews.empty'])).toBeNull();
    expect(screen.getByText('已加载 1 / 1')).toBeTruthy();
  });

  it('分组提案：旧筛选那份失败，不清空新筛选已经列出来的提案', async () => {
    const stale = deferred<never>();
    const stub = fetchStub().on('GET', '/api/ai-grouping/reviews', (req) => {
      if (req.query.get('status') === 'pending') return stale.promise;
      return aiGroupingReviewPage([aiReview(9)]);
    });

    const { container } = renderPage(<LayoutOutlet><AIGroupingReviews /></LayoutOutlet>);

    // 首屏的「待审核」挂着不回；用户改看「已应用」，这一份先落地。
    const statusSelect = container.querySelectorAll('select')[1] as HTMLSelectElement;
    fireEvent.change(statusSelect, { target: { value: 'applied' } });
    await screen.findAllByText('审核单 #9');

    expect(stub.requests('GET', '/api/ai-grouping/reviews').map((req) => Object.fromEntries(req.query))).toEqual([
      { library_id: '0', status: 'pending', limit: '20', offset: '0' },
      { library_id: '0', status: 'applied', limit: '20', offset: '0' },
    ]);

    await act(async () => { stale.fail(new TypeError('Failed to fetch')); });

    expect(screen.getAllByText('审核单 #9').length).toBeGreaterThan(0);
    expect(screen.queryByText(zhCN['aiGroupingReviews.empty'])).toBeNull();
    expect(screen.getByText('已加载 1 / 1')).toBeTruthy();
  });
});
