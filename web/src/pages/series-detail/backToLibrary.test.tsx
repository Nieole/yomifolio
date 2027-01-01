/**
 * @vitest-environment jsdom
 * 通过 BrowserRouter 验证点卡片与返回各走一步。
 */

import { useCallback } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowseHistory } from '../../session/BrowseHistoryProvider';
import { BrowserRouter, Route, Routes, useParams } from 'react-router-dom';

import { AuthProvider } from '../../auth/AuthProvider';
import { fetchStub } from '../../test/fetchStub';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { __resetScrapeProvidersCacheForTest } from '../../hooks/useScrapeProviders';
import { LibraryCard } from '../library/LibraryCard';
import { useLibraryCardActions } from '../library/hooks/useLibraryCardActions';
import { useLibraryBrowseQuery } from '../library/hooks/useLibraryBrowseQuery';
import type { LibraryQuery } from '../library/hooks/libraryQuery';
import { bookView, seriesContext, seriesListItem, seriesPage } from '../../test/fixtures';
import SeriesDetailPage from './index';

const LIBRARY_ID = 1;
const SERIES_ID = 1;
const SERIES_NAME = '测试系列';

const CARD_SERIES = seriesListItem(SERIES_ID, { name: SERIES_NAME, library_id: LIBRARY_ID, volume_count: 1, book_count: 1, total_pages: 10 });

const CONTEXT = seriesContext(SERIES_ID, {
  series: { name: SERIES_NAME, library_id: LIBRARY_ID },
  books: [bookView(101, { series_id: SERIES_ID })],
});

// 资料库列表的检索接口只用来让浏览查询活起来，卡片本身由用例直接给定。
// 详情页与资料库卡片上的动作按 isAdmin 决定渲不渲染，本文件守的是导航，故一律以管理员登录。
function mockApi() {
  const admin = {
    setup_required: false,
    authenticated: true,
    csrf_token: 'csrf',
    user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
  };
  const search = seriesPage([CARD_SERIES]);
  fetchStub()
    .on('GET', '/api/auth/status', admin)
    .on('GET', '/api/metadata/providers', [])
    .on('GET', '/api/series/search', search)
    .on('GET', '/api/identification/series/1', { series_id: 1, library_id: 1, status: 'unprocessed', conclusions: [], excluded_candidates: [] })
    .on('GET', `/api/series/${SERIES_ID}/context`, CONTEXT)
    .on('GET', `/api/series/${SERIES_ID}/franchise`, []);
}

// 用例读回浏览查询，验证返回资料库后筛选与页码还在。
let latestQuery: LibraryQuery | null = null;

// 资料库路由的最小接线：真正的 useLibraryBrowseQuery + useLibraryCardActions + LibraryCard，
// 三者正是「点一张卡片会压几条历史」的实际调用点。
function LibraryRoute() {
  const { libId } = useParams<{ libId: string }>();
  latestQuery = useLibraryBrowseQuery({ libId, canFilterIdentification: true }).query;
  const { rescanningId, handleCardClick, handleToggleFavorite, handleRescanSeries } =
    useLibraryCardActions({
      isSelectionMode: false,
      toggleSelectSeries: useCallback(() => {}, []),
      patchSeries: useCallback(() => {}, []),
      refreshLoadedSeries: useCallback(() => {}, []),
      showError: useCallback(() => {}, []),
      showToast: useCallback(() => {}, []),
      t: useCallback((key: string) => key, []),
    });
  return (
    <LibraryCard
      series={CARD_SERIES}
      isSelectionMode={false}
      isSelected={false}
      rescanning={rescanningId === CARD_SERIES.id}
      scrapingActive={false}
      onRead={() => {}}
      onAuthor={() => {}}
      onCardClick={handleCardClick}
      onToggleFavorite={handleToggleFavorite}
      onRescan={handleRescanSeries}
      onChooseScrapeProvider={() => {}}
      externalSessionActive={false}
      canManage
    />
  );
}

// 词条同步传入，避免异步加载语言包让按钮文案在「键名」和「中文」之间抖动。
function renderApp(entry: string) {
  window.history.replaceState(null, '', entry);
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <BrowserRouter>
          <AuthProvider>
            <BrowseHistory><Routes>
              <Route path="/library/:libId" element={<LibraryRoute />} />
              <Route path="/series/:seriesId" element={<SeriesDetailPage />} />
            </Routes></BrowseHistory>
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

// react-router 把历史下标记在 history.state.idx 上；进入时 replaceState(null) 让它从 0 起算。
const historyIndex = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

const clickCard = () => fireEvent.click(screen.getByRole('link', { name: new RegExp(SERIES_NAME) }));
const clickBack = () =>
  fireEvent.click(screen.getByRole('button', { name: zhCN['common.back'] }));

// 详情页的书籍要等 /context 落地才渲染，用它当「已经站在详情页」的判据。
async function waitForDetailPage() {
  await screen.findByText('进入批量选择');
  return screen.getByRole('button', { name: '进入批量选择' });
}
const waitForLibraryPage = () =>
  waitFor(() => expect(window.location.pathname).toBe(`/library/${LIBRARY_ID}`));

// vitest 没开 globals，testing-library 的自动清理不会生效。
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  latestQuery = null;
  __resetScrapeProvidersCacheForTest();
});

beforeEach(() => {
  window.localStorage.clear();
  mockApi();
});

describe('系列详情的返回资料库', () => {
  it('点一张资料库卡片只压一条历史条目', async () => {
    renderApp(`/library/${LIBRARY_ID}`);
    const before = historyIndex();

    clickCard();

    await waitForDetailPage();
    expect(historyIndex()).toBe(before + 1);
  });

  it('从资料库卡片进详情后，点一次返回就回到资料库', async () => {
    renderApp(`/library/${LIBRARY_ID}`);
    clickCard();
    await waitForDetailPage();

    clickBack();

    await waitForLibraryPage();
    expect(historyIndex()).toBe(0);
    await screen.findByText(SERIES_NAME, { selector: 'a' });
    expect(screen.getByRole('link', { name: new RegExp(SERIES_NAME) })).toBeTruthy();
  });

  it('所在资料库单独进入全库', async () => {
    renderApp('/library/1?q=old');
    clickCard();
    await waitForDetailPage();
    fireEvent.click(screen.getByRole('link', { name: '所在资料库' }));
    await waitForLibraryPage();
    expect(window.location.search).toBe('');
  });

  it('深链直接打开详情页时，返回落到该系列所属的资料库', async () => {
    renderApp(`/series/${SERIES_ID}`);
    await waitForDetailPage();

    clickBack();

    await waitForLibraryPage();
  });

  it('返回资料库后筛选与页码仍在', async () => {
    renderApp(`/library/${LIBRARY_ID}?status=ongoing&page=3`);
    await waitFor(() => expect(latestQuery?.page).toBe(3));

    clickCard();
    await waitForDetailPage();
    clickBack();
    await waitForLibraryPage();

    await waitFor(() => {
      expect(latestQuery?.page).toBe(3);
      expect(latestQuery?.activeStatus).toBe('ongoing');
    });
    await waitFor(() => expect(window.location.search).toContain('status=ongoing'));
    expect(window.location.search).toContain('page=3');
  });
});
