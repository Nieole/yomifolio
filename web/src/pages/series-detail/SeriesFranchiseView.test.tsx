/**
 * @vitest-environment jsdom
 *
 * 守系列详情底部的「关联作品」：按作品群关系列出同世界观的其他系列，没有关系或读不到时整块不显示。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub, hang, jsonResponse } from '../../test/fetchStub';
import type { FranchiseRelation } from './types';
import { SeriesFranchiseView } from './SeriesFranchiseView';

const SEQUEL: FranchiseRelation = {
  id: 1, source_series_id: 2, target_series_id: 3, relation_type: 'sequel',
  source_series_name: '本作', target_series_name: '第二部', source_cover_path: '', target_cover_path: '',
};

function page(seriesId: number) {
  return (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <MemoryRouter>
        <SeriesFranchiseView seriesId={seriesId} />
      </MemoryRouter>
    </LocaleProvider>
  );
}

function renderView(seriesId = 2) {
  return render(page(seriesId));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SeriesFranchiseView', () => {
  it('lists the related series with their relation to this one', async () => {
    fetchStub().on('GET', '/api/series/2/franchise', [SEQUEL]);
    renderView();

    const link = await screen.findByRole('link', { name: /第二部/ });
    expect(link.getAttribute('href')).toBe('/series/3');
    expect(screen.getByText(zhCN['series.franchise.title'])).toBeTruthy();
    expect(screen.getByText(zhCN['series.relations.type.sequel'])).toBeTruthy();
  });

  it('abandons the previous series\' franchise when switching series', async () => {
    const stub = fetchStub()
      .on('GET', '/api/series/2/franchise', hang())
      .on('GET', '/api/series/4/franchise', [{ ...SEQUEL, id: 2, source_series_id: 4, source_series_name: '另一部', target_series_id: 5, target_series_name: '另一部续作' }]);
    const view = renderView(2);
    await vi.waitFor(() => expect(stub.requests('GET', '/api/series/2/franchise')).toHaveLength(1));

    view.rerender(page(4));

    expect(stub.requests('GET', '/api/series/2/franchise')[0].signal?.aborted).toBe(true);
    expect((await screen.findByRole('link', { name: /另一部续作/ })).getAttribute('href')).toBe('/series/5');
  });

  it('shows nothing when the franchise cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stub = fetchStub().on('GET', '/api/series/2/franchise', jsonResponse({ error: 'boom' }, { status: 500 }));
    const view = renderView();

    await vi.waitFor(() => expect(stub.requests('GET', '/api/series/2/franchise')).toHaveLength(1));
    await vi.waitFor(() => expect(view.container.innerHTML).toBe(''));
  });
});
