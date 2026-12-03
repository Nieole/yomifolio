/**
 * @vitest-environment jsdom
 *
 * 守 AI 分组审阅的收件箱不被单条候选合集的处置踹回队首：滚动累积的条数不缩水、右栏停在
 * 原来那条审核上。处置本身也要看得见效果（反向判据），否则「什么都不做」也能过；应用了候选合集，合集页跟着刷新。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import type { AIGroupingCollectionApplication, AIGroupingCollectionEdit, AIGroupingCollectionView, AIGroupingDecision, AIGroupingReviewPage, AIGroupingReviewView } from '../api/generated';
import { ApplicationSessionProvider, useLibraryRefresh } from '../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse } from '../test/fetchStub';
import { fakeIntersectionObserver } from '../test/intersectionObserver';
import { LayoutOutlet } from '../test/layoutOutlet';
import { aiGroupingCollection, aiGroupingReview, aiGroupingReviewPage } from '../test/fixtures';
import { refusal } from '../test/libraryFixtures';
import AIGroupingReviews from './AIGroupingReviews';

const LIMIT = 20;
const TOTAL = 40;
const TARGET = 30;
const CREATED_COLLECTION_ID = 7;

// createServer 复刻后端的两条关键行为：处置完最后一条候选合集，审核跟着落定；
// 落定后的审核就不再出现在「待审核」筛选里——这正是「就地更新」必须扛住的情形。
function createServer() {
  const reviews: AIGroupingReviewView[] = Array.from({ length: TOTAL }, (_, index) => {
    const id = index + 1;
    return aiGroupingReview(id, {
      collections: [aiGroupingCollection(id * 100, id, { name: `候选合集 ${id}`, series: [{ id: 1, name: 'Alpha', title: 'Alpha' }] })],
    });
  });

  const find = (url: string) => {
    const matched = /\/reviews\/(\d+)\/collections\/(\d+)/.exec(url);
    if (!matched) throw new Error(`unexpected url: ${url}`);
    const review = reviews.find((item) => item.id === Number(matched[1]));
    const collection = review?.collections.find((item) => item.id === Number(matched[2]));
    if (!review || !collection) throw new Error(`unknown target: ${url}`);
    return { review, collection };
  };

  const finalize = (review: AIGroupingReviewView) => {
    if (review.collections.some((item) => item.status === 'pending')) return;
    review.status = review.collections.some((item) => item.status === 'applied') ? 'applied' : 'rejected';
  };

  return {
    get: (params: URLSearchParams): AIGroupingReviewPage => {
      const status = params.get('status') ?? '';
      const offset = Number(params.get('offset') ?? 0);
      const limit = Number(params.get('limit') ?? LIMIT);
      const matched = reviews.filter((item) => !status || item.status === status);
      return aiGroupingReviewPage(structuredClone(matched.slice(offset, offset + limit)), { total: matched.length, limit, offset });
    },
    post: (url: string): AIGroupingCollectionApplication | AIGroupingDecision => {
      const { review, collection } = find(url);
      collection.status = url.endsWith('/apply') ? 'applied' : 'rejected';
      if (url.endsWith('/apply')) collection.created_collection_id = CREATED_COLLECTION_ID;
      finalize(review);
      collection.name = "权威候选结果";
      return url.endsWith('/apply')
        ? { created_collection_id: CREATED_COLLECTION_ID, review: structuredClone(review) }
        : { review: structuredClone(review) };
    },
    put: (url: string, body: AIGroupingCollectionEdit): AIGroupingCollectionView => {
      const { collection } = find(url);
      collection.name = body.name;
      collection.description = body.description;
      collection.series_ids = body.series_ids;
      collection.series_count = body.series_ids.length;
      return structuredClone(collection);
    },
  };
}

// listRowCount 数左栏累积了多少条审核；末尾那条 li 是无限滚动的哨兵，不算。
function listRowCount(container: HTMLElement) {
  const list = container.querySelector('ul');
  return list ? list.querySelectorAll(':scope > li').length - 1 : 0;
}

function activeReviewTitle(container: HTMLElement) {
  return container.querySelector('h2')?.textContent ?? '';
}

// 会话连接用的 EventSource 桩：这里只需要它能建起来。
class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

// 渲染时记下合集区的水位：页面上看得到的那次提交里，它已经是最新的。
let collectionsWatermark = 0;
function CollectionsWatcher() {
  collectionsWatermark = useLibraryRefresh({ area: 'collections' });
  return null;
}

function renderPage() {
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>
          <ApplicationSessionProvider identity="1:admin" isAdmin>
            <CollectionsWatcher />
            <LayoutOutlet><AIGroupingReviews /></LayoutOutlet>
          </ApplicationSessionProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

beforeEach(() => {
  collectionsWatermark = 0;
  vi.stubGlobal('EventSource', Source);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// setup 把用户带到「已滚动加载两屏、选中第 30 条」的现场。
async function setup() {
  const viewport = fakeIntersectionObserver();
  const server = createServer();
  fetchStub()
    .on('GET', '/api/ai-grouping/reviews', (req) => server.get(req.query))
    .on('POST', /^\/api\/ai-grouping\/reviews\/\d+\/collections\/\d+\/(apply|reject)$/, (req) => server.post(req.path))
    .on('PUT', /^\/api\/ai-grouping\/reviews\/\d+\/collections\/\d+$/, (req) => server.put(req.path, req.body as AIGroupingCollectionEdit));

  const view = renderPage();

  await screen.findByText(`已加载 ${LIMIT} / ${TOTAL}`);
  await viewport.scrollIntoView();
  await screen.findByText(`已加载 ${TOTAL} / ${TOTAL}`);
  expect(listRowCount(view.container)).toBe(TOTAL);

  fireEvent.click(screen.getByText(`审核单 #${TARGET}`));
  await waitFor(() => expect(activeReviewTitle(view.container)).toBe(`审核单 #${TARGET}`));
  return view;
}

describe('AI 分组审阅：处置单个候选合集', () => {
  const cases = [
    {
      name: '应用',
      act: () => fireEvent.click(screen.getByText('应用此合集')),
      // 反向判据：动作真的落地了，卡片报出新建的合集（提示条上也有同一句话）。
      settled: () => screen.findAllByText(`已创建合集 #${CREATED_COLLECTION_ID}`),
    },
    {
      name: '拒绝',
      act: () => fireEvent.click(screen.getByText('拒绝此合集')),
      settled: async () => {
        await waitFor(() => expect(screen.getAllByText('已拒绝').length).toBeGreaterThan(0));
      },
    },
    {
      name: '编辑后保存',
      act: () => {
        fireEvent.click(screen.getByText('编辑'));
        const input = screen.getByDisplayValue(`候选合集 ${TARGET}`);
        fireEvent.change(input, { target: { value: '改过的候选合集' } });
        fireEvent.click(screen.getByText('保存'));
      },
      settled: () => screen.findByText('改过的候选合集'),
    },
  ];

  for (const testCase of cases) {
    it(`${testCase.name}之后，左栏累积的条数不缩水、右栏不跳回队首`, async () => {
      const { container } = await setup();

      testCase.act();
      await testCase.settled();

      expect(listRowCount(container)).toBe(TOTAL);
      expect(activeReviewTitle(container)).toBe(`审核单 #${TARGET}`);
    });
  }
  it('终态离开 pending 筛选后仍消费动作返回的权威候选内容', async () => {
    await setup();
    fireEvent.click(screen.getByText('应用此合集'));
    await screen.findByText('权威候选结果');
  });

  it('应用了候选合集就刷新合集，拒绝的不刷新', async () => {
    await setup();
    fireEvent.click(screen.getByText('拒绝此合集'));
    await screen.findByText(zhCN['aiGroupingReviews.toast.collectionRejected']);
    expect(collectionsWatermark).toBe(0);

    fireEvent.click(screen.getByText(`审核单 #${TARGET + 1}`));
    fireEvent.click(await screen.findByText('应用此合集'));

    // 提示条与卡片上是同一句话。
    await screen.findAllByText(`已创建合集 #${CREATED_COLLECTION_ID}`);
    expect(collectionsWatermark).toBe(1);
  });

  it('裁决被拒时提示服务端说明的原因，候选合集原样留着', async () => {
    fakeIntersectionObserver();
    const stub = fetchStub()
      .on('GET', '/api/ai-grouping/reviews', aiGroupingReviewPage([aiGroupingReview(1)]))
      .on('POST', /^\/api\/ai-grouping\/reviews\/1\/collections\/100\/apply$/, jsonResponse(refusal('collection_name_taken', '已有同名的合集，请换一个名字。'), { status: 409 }));
    renderPage();

    fireEvent.click(await screen.findByText('应用此合集'));

    await screen.findByText('已有同名的合集，请换一个名字。');
    expect(stub.requests('POST', /\/apply$/)).toHaveLength(1);
    expect(screen.getByText('应用此合集')).toBeTruthy();
  });
});
