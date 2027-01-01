// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as chinese } from '../../i18n/locales/zh-CN';
import { messages as english } from '../../i18n/locales/en-US';
import { SearchModal } from './SearchModal';
import type { GlobalSearchSession } from './useGlobalSearch';

// 这里只看弹窗把一份给定的会话状态渲染成什么；交互与导航经真实会话的组合测试，见 SearchModal.session.test。
afterEach(cleanup);

function setup(locale: 'zh-CN' | 'en-US', overrides: Partial<GlobalSearchSession> = {}) {
  const messages = locale === 'zh-CN' ? chinese : english;
  const idle = () => {};
  const session: GlobalSearchSession = {
    isSearchModalOpen: true, searchQuery: 'ScienceFictionAndFantasyCompleteCollection',
    searchResults: [{ id: 's_7', fields: { id: 's_7', cover_path: '', series_name: '', type: 'series', title: 'Science fiction' }, score: 0.8 }],
    selectedIndex: 0, searchTarget: 'all', searchStatus: 'success', hasMore: false, appendStatus: 'idle',
    setIsSearchModalOpen: idle, openResults: idle, setSearchQuery: idle, resetSearch: idle, setSearchTarget: idle, retrySearch: idle,
    resultsPane: { current: null }, loadMore: idle, setSelectedIndex: idle, selectResult: idle, handleSearchKeyDown: idle,
    ...overrides,
  };
  render(
    <LocaleProvider initialLocale={locale} initialMessages={messages} fallbackMessages={chinese}>
      <SearchModal session={session} libraries={[{ id: 1, name: "North" }, { id: 2, name: "South" }]} />
    </LocaleProvider>,
  );
  return { messages };
}

it.each(['zh-CN', 'en-US'] as const)('lets the search input shrink while keeping the icon and clear action fixed (%s)', (locale) => {
  const { messages } = setup(locale);
  const dialog = screen.getByRole('dialog', { name: messages['searchModal.title'] });
  const input = within(dialog).getByRole('textbox');
  const row = input.parentElement!;
  expect(input.classList.contains('flex-1')).toBe(true);
  expect(input.classList.contains('min-w-0')).toBe(true);
  expect(input.previousElementSibling?.classList.contains('shrink-0')).toBe(true);
  expect(within(row).getByRole('button').classList.contains('shrink-0')).toBe(true);
});

it.each(['zh-CN', 'en-US'] as const)('localizes waiting, error and retry states (%s)', (locale) => {
  const { messages } = setup(locale, { searchStatus: 'debouncing', searchResults: [] });
  expect(screen.getByRole('status').textContent).toBe(messages['searchModal.waiting']);
  expect(screen.queryByText(messages['searchModal.empty'])).toBeNull();
  cleanup();
  setup(locale, { searchStatus: 'error', searchResults: [] });
  expect(screen.getByRole('alert').textContent).toBe(messages['searchModal.error']);
  expect(screen.getByRole('button', { name: messages['searchModal.retry'] })).toBeTruthy();
});

it('omits clear for an empty query without removing search input', () => {
  setup('en-US', { searchQuery: '', searchResults: [], searchStatus: 'idle' });
  const input = screen.getByRole('textbox');
  expect(within(input.parentElement!).queryByRole('button')).toBeNull();
});

it('does not mount a closed modal', () => {
  setup('en-US', { isSearchModalOpen: false });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each(['zh-CN', 'en-US'] as const)('hides compatibility scores while preserving result identity (%s)', (locale) => {
  const { messages } = setup(locale);
  expect(screen.queryByText(messages['searchModal.score'])).toBeNull();
  expect(screen.queryByText('0.80')).toBeNull();
  expect(screen.getByText('Science fiction')).toBeTruthy();
});

it.each(['zh-CN', 'en-US'] as const)('identifies sources of duplicate series and books (%s)', locale => {
  setup(locale, { searchResults: [1, 2].flatMap(library_id => (['series', 'book'] as const).map(type => {
    const id = type[0] + '_' + library_id;
    return { id, fields: { id, library_id, cover_path: '', series_name: 'Prism', type, title: type === 'series' ? 'Prism' : '01' }, score: 1 };
  })) });
  screen.getAllByRole('option').forEach((option, i) => {
    expect(within(option).getByText(i < 2 ? 'North' : 'South')).toBeTruthy();
    expect(within(option).getByText('Prism')).toBeTruthy();
  });
});
