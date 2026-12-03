/**
 * @vitest-environment jsdom
 *
 * 书架卡片照书架分页的视图显示：有显示名用显示名，有评分、简介、封面就摆出来，
 * 这位读者读到一半的系列挂续读角标；视图里的 null 就是没有，卡片不摆。
 */

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import type { SeriesListItem } from '../../api/generated';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { seriesListItem } from '../../test/fixtures';
import { LibraryCard } from './LibraryCard';

afterEach(cleanup);

function renderCard(series: SeriesListItem) {
  const noop = () => {};
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <MemoryRouter>
        <LibraryCard
          series={series}
          isSelectionMode={false}
          isSelected={false}
          rescanning={false}
          scrapingActive={false}
          scrapeMenuOpen={false}
          onCardClick={noop}
          onToggleFavorite={noop}
          onRescan={noop}
          onOpenScrapeMenu={noop}
          onCloseScrapeMenu={noop}
          onChooseScrapeProvider={noop}
          externalSessionActive={false}
          canManage={false}
        />
      </MemoryRouter>
    </LocaleProvider>,
  );
}

describe('LibraryCard', () => {
  it('shows the display name, rating, summary, cover, counts and where the reader stopped', () => {
    renderCard(seriesListItem(7, {
      name: 'folder-name',
      title: '显示名',
      rating: 4.5,
      summary: '一段简介',
      cover_path: 'ab/cover.webp',
      volume_count: 2,
      book_count: 12,
      total_pages: 240,
      read_pages: 30,
      last_read_at: '2026-11-30T10:00:00Z',
      last_read_book_id: 70,
      last_read_page: 18,
    }));

    expect(screen.getByText('显示名')).toBeTruthy();
    expect(screen.queryByText('folder-name')).toBeNull();
    expect(screen.getByText('★ 4.5')).toBeTruthy();
    expect(screen.getByText('一段简介')).toBeTruthy();
    expect(screen.getByAltText('封面').getAttribute('src')).toBe('/api/thumbnails/ab/cover.webp');
    expect(screen.getByText('2卷 · 12话')).toBeTruthy();
    expect(screen.getByText('240 P')).toBeTruthy();
    expect(screen.getByText('续读 · 18 / 240')).toBeTruthy();
  });

  it('shows the folder name and no rating, summary, cover or badge where the view has none', () => {
    renderCard(seriesListItem(8, { name: 'bare-series', book_count: 3, total_pages: 30 }));

    expect(screen.getByText('bare-series')).toBeTruthy();
    expect(screen.queryByText(/★/)).toBeNull();
    expect(screen.queryByAltText('封面')).toBeNull();
    expect(screen.getByText('3话')).toBeTruthy();
    expect(screen.queryByText(/续读/)).toBeNull();
  });
});
