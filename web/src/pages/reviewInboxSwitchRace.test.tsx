/**
 * @vitest-environment jsdom
 *
 * 守两个审阅收件箱的取数生命周期：换了筛选条件就放下上一份列表请求；审核区的刷新重取列表，别的区域的刷新不碰它。
 */

import type { PropsWithChildren, ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { ApplicationSessionProvider, useLibraryInvalidation, type LibraryChange } from '../session/ApplicationSessionProvider';
import AIGroupingReviews from './AIGroupingReviews';
import MetadataReviews from './MetadataReviews';
import { fetchStub, hang } from '../test/fetchStub';

class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

function metadataItem(id: number, seriesName: string) {
  return {
    id, series_id: id, provider: 'anilist', source_url: '', source_id: 0, source_query: '', summary: '', confidence: 0.9,
    status: 'pending', raw_payload: '', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    fields: [{ field_name: 'title', label: '标题', current: '旧', proposed: '新', locked: false }],
    library_id: 1, library_name: '主库', series_name: seriesName, series_title: '', cover_book_id: 0, field_count: 1, locked_field_count: 0,
  };
}

function aiReview(id: number) {
  return {
    id, library_id: 1, library_name: '主库', provider: 'ollama', status: 'applied', summary: '', candidate_count: 1, collection_count: 1,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    collections: [{ id: id * 100, review_id: id, name: `候选合集 ${id}`, description: '', series_ids: [1], series: [{ id: 1, name: '系列一', title: '' }], series_count: 1, status: 'applied' }],
  };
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
  it('元数据提案：换了关键词就放下旧关键词那份请求', async () => {
    const stub = fetchStub().on('GET', '/api/metadata/reviews', (req) =>
      req.query.get('q') ? { items: [metadataItem(9, '新关键词的系列')], total: 1, limit: 30, offset: 0 } : hang()());
    renderPage(<MetadataReviews embedded />);
    await waitFor(() => expect(stub.requests('GET', '/api/metadata/reviews')).toHaveLength(1));

    fireEvent.change(screen.getByPlaceholderText(zhCN['metadataReviews.searchPlaceholder']), { target: { value: '新关键词' } });
    fireEvent.click(screen.getByText('搜索'));

    await screen.findAllByText('新关键词的系列');
    expect(stub.requests('GET', '/api/metadata/reviews')[0].signal?.aborted).toBe(true);
  });

  it('分组提案：换了状态就放下旧状态那份请求', async () => {
    const stub = fetchStub().on('GET', '/api/ai-grouping/reviews', (req) =>
      req.query.get('status') === 'pending' ? hang()() : { items: [aiReview(9)], total: 1, limit: 20, offset: 0 });
    const { container } = renderPage(<AIGroupingReviews embedded />);
    await waitFor(() => expect(stub.requests('GET', '/api/ai-grouping/reviews')).toHaveLength(1));

    fireEvent.change(container.querySelectorAll('select')[1] as HTMLSelectElement, { target: { value: 'applied' } });

    await screen.findAllByText('审核单 #9');
    expect(stub.requests('GET', '/api/ai-grouping/reviews')[0].signal?.aborted).toBe(true);
  });
});

describe('审阅收件箱跟随审核区的刷新', () => {
  it('元数据提案：审核区刷新就重取，目录刷新不重取', async () => {
    let name = '刷新前的系列';
    const stub = fetchStub().on('GET', '/api/metadata/reviews', () => ({ items: [metadataItem(9, name)], total: 1, limit: 30, offset: 0 }));
    renderPage(<MetadataReviews embedded />);
    await screen.findAllByText('刷新前的系列');

    act(() => invalidate({ areas: ['catalog'] }));
    expect(stub.requests('GET', '/api/metadata/reviews')).toHaveLength(1);

    name = '刷新后的系列';
    act(() => invalidate({ areas: ['reviews'] }));
    await screen.findAllByText('刷新后的系列');
    expect(stub.requests('GET', '/api/metadata/reviews')).toHaveLength(2);
  });

  it('分组提案：审核区刷新就重取，目录刷新不重取', async () => {
    let id = 9;
    const stub = fetchStub().on('GET', '/api/ai-grouping/reviews', () => ({ items: [aiReview(id)], total: 1, limit: 20, offset: 0 }));
    renderPage(<AIGroupingReviews embedded />);
    await screen.findAllByText('审核单 #9');

    act(() => invalidate({ areas: ['catalog'] }));
    expect(stub.requests('GET', '/api/ai-grouping/reviews')).toHaveLength(1);

    id = 10;
    act(() => invalidate({ areas: ['reviews'] }));
    await screen.findAllByText('审核单 #10');
    expect(stub.requests('GET', '/api/ai-grouping/reviews')).toHaveLength(2);
  });
});
