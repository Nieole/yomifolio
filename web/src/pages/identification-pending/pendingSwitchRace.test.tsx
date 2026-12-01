/**
 * @vitest-environment jsdom
 *
 * 守待人工页在快速切换下不串数据：换了分类就放下上一份列表；筛选条的计数只认最近一次读取；
 * 卡片换走之后，它为冲突发起的重读也一并放下。
 */

import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import type { AwaitingPage, AwaitingSeries, SeriesIdentification } from '../../api/generated';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { fetchStub, hang, jsonResponse, responseHandled } from '../../test/fetchStub';
import IdentificationPending from './index';

const agent = { kind: 'agent', user_id: 1, user_name: 'admin', credential_id: 'c1', credential_name: '整理 agent' };

const noted: SeriesIdentification = {
  series_id: 8,
  library_id: 1,
  status: 'unprocessed',
  conclusions: [],
  excluded_candidates: [],
  escalations: [{ id: 32, category: 'tag_problem', class: 'note', reason: '标签里有店名', raised_by: agent, raised_at: '2026-03-01T09:02:00Z' }],
};

const notedItem: AwaitingSeries = { series_id: 8, library_name: '漫画', directory_name: '另一部 目录', title: '另一部', book_count: 3, cover_book_id: 0, identification: noted };

function counts(tagProblems: number): AwaitingPage {
  return { items: [], total: tagProblems, categories: [{ category: 'tag_problem', class: 'note', series: tagProblems }] };
}

const LIST = '/api/identification/pending';

function renderPage() {
  render(
    <MemoryRouter>
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
        <ToastProvider>
          <IdentificationPending />
        </ToastProvider>
      </LocaleProvider>
    </MemoryRouter>,
  );
}

function allChip() {
  return screen.getByRole('button', { name: new RegExp(zhCN['identification.pending.filter.all']) });
}

afterEach(() => {
  cleanup();
});

describe('IdentificationPending switching', () => {
  it('abandons the previous list once another category is chosen', async () => {
    const stub = fetchStub().on('GET', LIST, (req) => {
      if (req.query.get('limit') === '0') return counts(1);
      if (req.query.get('category') === 'tag_problem') return { items: [notedItem], total: 1, categories: [] };
      return hang()();
    });
    renderPage();
    await screen.findByText(/标签问题/);
    const [first] = stub.requests('GET', LIST).filter((req) => req.query.get('limit') === '20');

    fireEvent.click(screen.getByRole('button', { name: /标签问题/ }));

    await waitFor(() => expect(first.signal?.aborted).toBe(true));
    expect(await screen.findByTestId('pending-series-8')).toBeTruthy();
  });

  it('shows the counts of the latest read, not an earlier one that answers late', async () => {
    const firstCounts = Promise.withResolvers<Response>();
    let countReads = 0;
    const stub = fetchStub()
      .on('GET', LIST, (req) => {
        if (req.query.get('limit') !== '0') return { items: [notedItem], total: 1, categories: [] };
        countReads += 1;
        return countReads === 1 ? firstCounts.promise : counts(4);
      })
      .on('POST', '/api/identification/series/8/notes/32/close', { ...noted, escalations: undefined });
    renderPage();

    fireEvent.click(within(await screen.findByTestId('pending-series-8')).getByRole('button', { name: '关闭备注' }));
    await waitFor(() => expect(within(allChip()).getByText('4')).toBeTruthy());
    const [stale] = stub.requests('GET', LIST).filter((req) => req.query.get('limit') === '0');
    await act(async () => { firstCounts.resolve(jsonResponse(counts(9))); await responseHandled(stale); });

    expect(within(allChip()).getByText('4')).toBeTruthy();
  });

  it('abandons a card\'s conflict reread once the card is switched away', async () => {
    const stub = fetchStub()
      .on('GET', LIST, (req) => {
        if (req.query.get('limit') === '0') return counts(1);
        return { items: req.query.get('category') ? [] : [notedItem], total: 1, categories: [] };
      })
      .on('POST', '/api/identification/series/8/notes/32/close', jsonResponse({ code: 'not_a_note', error: 'gone' }, { status: 409 }))
      .on('GET', '/api/identification/series/8', hang());
    renderPage();

    fireEvent.click(within(await screen.findByTestId('pending-series-8')).getByRole('button', { name: '关闭备注' }));
    await waitFor(() => expect(stub.requests('GET', '/api/identification/series/8')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: /标签问题/ }));

    await waitFor(() => expect(screen.queryByTestId('pending-series-8')).toBeNull());
    expect(stub.requests('GET', '/api/identification/series/8')[0].signal?.aborted).toBe(true);
  });
});
