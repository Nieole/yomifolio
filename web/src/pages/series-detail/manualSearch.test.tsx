/**
 * @vitest-environment jsdom
 *
 * 守系列页接入手动搜索会话的那几根线：搜索对象取上下文里已保存的系列（锁定字段以保存过的为准），
 * 挑中条目之后经结局回调重读系列上下文。行为表本身由 useManualSearch.test 守。
 */

import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import type { OwnerIdentification, SeriesIdentification } from '../../api/generated';
import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub } from '../../test/fetchStub';
import { bookView, scrapeCandidates, seriesContext, seriesMetadata } from '../../test/fixtures';
import SeriesDetailPage from './index';

const ADMIN = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf',
  user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
};

const IDENTIFICATION: SeriesIdentification = { series_id: 1, library_id: 1, status: 'unprocessed', conclusions: [], excluded_candidates: [] };
const PICKED: OwnerIdentification = { identification: { ...IDENTIFICATION, status: 'identified' }, operation_id: 'op-1' };
const CANDIDATE = seriesMetadata('怪物', 7, { Summary: '来源给的简介', Publisher: '小学馆' });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

it('searches with the saved locks and rereads the series after a pick is recorded', async () => {
  const stub = fetchStub()
    .on('GET', '/api/auth/status', ADMIN)
    .on('GET', '/api/metadata/providers', [{ id: 'bangumi', name: 'Bangumi', description: '' }])
    .on('GET', '/api/series/1/context', seriesContext(1, {
      series: { name: 'monster', title: 'Monster', summary: '已有简介', locked_fields: 'summary' },
      books: [bookView(11)],
    }))
    .on('GET', '/api/series/1/franchise', [])
    .on('GET', '/api/series/1/review', { exists: false, rating: null, review: '' })
    .on('GET', '/api/identification/series/1', IDENTIFICATION)
    .on('GET', '/api/series/1/scrape-search', scrapeCandidates([CANDIDATE]))
    .on('PUT', '/api/identification/series/1/conclusions/bangumi', PICKED);
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/series/1']}>
          <AuthProvider>
            <Routes>
              <Route path="/series/:seriesId" element={<SeriesDetailPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );

  await screen.findByText('管理系列');
  fireEvent.click(screen.getByRole('button', { name: '管理系列' }));
  fireEvent.click(screen.getByRole('button', { name: zhCN['series.header.scrape'] }));
  expect(screen.getByText(/外部来源.*模型.*提案.*原文件/)).toBeTruthy();
  await screen.findByText('Bangumi');
  fireEvent.click(screen.getByRole('button', { name: 'Bangumi' }));

  await screen.findByText(zhCN['series.searchModal.identifyApply']);
  const apply = screen.getByRole('button', { name: zhCN['series.searchModal.identifyApply'] });
  expect(stub.requests('GET', '/api/series/1/scrape-search')[0].query.get('q')).toBe('Monster');
  expect(screen.getByTestId('preview-summary').getAttribute('data-outcome')).toBe('locked');
  expect(screen.getByTestId('preview-publisher').getAttribute('data-outcome')).toBe('fill');
  expect(stub.requests('GET', '/api/series/1/context')).toHaveLength(1);

  fireEvent.click(apply);

  expect(await screen.findByText(zhCN['identification.pick.identified'])).toBeTruthy();
  await waitFor(() => expect(stub.requests('GET', '/api/series/1/context')).toHaveLength(2));
  expect(screen.queryByRole('button', { name: zhCN['series.searchModal.identifyApply'] })).toBeNull();
});
