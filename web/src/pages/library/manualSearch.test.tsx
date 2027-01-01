/**
 * @vitest-environment jsdom
 *
 * 守资料库网格接入手动搜索会话的那几根线：搜索对象取卡片上的系列摘要与已保存的锁定字段，只补拉标签；
 * LLM 来源不开弹窗；应用之后经结局回调刷新已加载的系列。行为表本身由 useManualSearch.test 守。
 */

import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ApplicationSessionScope } from '../../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { scrapeCandidates, scrapeResult, seriesListItem, seriesMetadata, seriesPage } from '../../test/fixtures';
import LibraryPage from './index';

const ADMIN = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf',
  user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
};

const CARD = seriesListItem(1, { name: 'monster', title: 'Monster', summary: '已有简介', locked_fields: 'summary', book_count: 1 });
const CANDIDATE = seriesMetadata('怪物', 7, { Summary: '来源给的简介', Publisher: '小学馆', Tags: ['悬疑'] });

const LIST = '/api/series/search';
const MORE_ACTIONS = zhCN['series.book.moreActions'];

// 这个系列身上的请求：系列详情、标签、候选、提案都在里面。
const ABOUT_THE_SERIES = /^\/api\/series\/(info\/)?1(\/|$)/;

function seriesRequests(stub: FetchStub): string[] {
  return stub.calls.filter((req) => ABOUT_THE_SERIES.test(req.path)).map((req) => `${req.method} ${req.path}`).sort();
}

async function renderLibrary(configure: (stub: FetchStub) => void) {
  vi.stubGlobal('EventSource', class { close() {} });
  const stub = fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/auth/status', ADMIN)
    .on('GET', '/api/metadata/providers', [
      { id: 'legacy', name: 'Legacy', description: '' },
      { id: 'llm', name: 'LLM', description: '' },
    ])
    .on('GET', LIST, seriesPage([CARD]));
  configure(stub);
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/library/1']}>
          <AuthProvider>
            <Routes>
              <Route path="/library/:libId" element={<ApplicationSessionScope><LibraryPage /></ApplicationSessionScope>} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
  return stub;
}

// 在整页上等按钮按 title 或文本找：按角色找要给整页每个按钮算可访问名，机器一忙，单次落空的检查就能耗光
// findBy 的期限。按钮的角色由随后的 getByRole 同步再认一次。
async function chooseScrapeProvider(provider: string) {
  await screen.findByTitle(MORE_ACTIONS);
  fireEvent.click(screen.getByRole('button', { name: MORE_ACTIONS }));
  await screen.findByText(provider);
  fireEvent.click(screen.getByRole('button', { name: provider }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  __resetScrapeProvidersCacheForTest();
});

it('opens on the card with only the tags and the candidates, then reloads the loaded series once the pick is queued', async () => {
  const stub = await renderLibrary((s) => s
    .on('GET', '/api/series/1/tags', [{ id: 1, name: '悬疑' }])
    .on('GET', '/api/series/1/scrape-search', scrapeCandidates([CANDIDATE]))
    .on('POST', '/api/series/1/scrape-apply', scrapeResult('queued', { field_count: 2 })));

  await chooseScrapeProvider('Legacy');

  await screen.findByText(zhCN['series.searchModal.apply']);
  const apply = screen.getByRole('button', { name: zhCN['series.searchModal.apply'] });
  expect(seriesRequests(stub)).toEqual(['GET /api/series/1/scrape-search', 'GET /api/series/1/tags']);
  expect(stub.requests('GET', '/api/series/1/scrape-search')[0].query.get('q')).toBe('Monster');
  // 锁定字段取卡片上已保存的值，标签取补拉回来的那份。
  expect(screen.getByTestId('preview-summary').getAttribute('data-outcome')).toBe('locked');
  expect(screen.getByTestId('preview-publisher').getAttribute('data-outcome')).toBe('update');
  expect(screen.getByTestId('preview-tags').getAttribute('data-outcome')).toBe('none');

  const listReads = stub.requests('GET', LIST).length;
  fireEvent.click(apply);

  expect(await screen.findByText('已加入元数据审核队列，待确认字段 2 项')).toBeTruthy();
  expect(stub.requests('POST', '/api/series/1/scrape-apply').map((req) => req.body)).toEqual([CANDIDATE]);
  await waitFor(() => expect(stub.requests('GET', LIST).length).toBeGreaterThan(listReads));
  expect(screen.queryByRole('button', { name: zhCN['series.searchModal.apply'] })).toBeNull();
});

it('makes the LLM proposal without opening the dialog, then reloads the loaded series', async () => {
  const proposal = Promise.withResolvers<Response>();
  const stub = await renderLibrary((s) => s.on('POST', '/api/series/1/scrape', () => proposal.promise));

  await chooseScrapeProvider(zhCN['series.header.ollama']);

  // 提案在飞时，发起它的那张卡片不能重复提交。
  fireEvent.click(screen.getByTitle(MORE_ACTIONS));
  await waitFor(() => expect(screen.getByText(zhCN['series.header.ollama']).hasAttribute('disabled')).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  const listReads = stub.requests('GET', LIST).length;
  proposal.resolve(jsonResponse(scrapeResult('queued', { field_count: 2 })));

  expect(await screen.findByText('已加入元数据审核队列，待确认字段 2 项')).toBeTruthy();
  expect(seriesRequests(stub)).toEqual(['POST /api/series/1/scrape']);
  expect(stub.requests('POST', '/api/series/1/scrape').map((req) => req.body)).toEqual([{ provider: 'llm' }]);
  await waitFor(() => expect(stub.requests('GET', LIST).length).toBeGreaterThan(listReads));
  expect(screen.queryByText(zhCN['series.searchModal.title'])).toBeNull();
  fireEvent.click(screen.getByTitle(MORE_ACTIONS));
  expect(screen.getByText(zhCN['series.header.ollama']).hasAttribute('disabled')).toBe(false);
});
