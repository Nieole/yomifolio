/**
 * @vitest-environment jsdom
 *
 * 守系列详情底部的「关联作品」：按作品群关系列出同世界观的其他系列，没有关系或读不到时整块不显示；
 * 命中本系列的刷新（关系增删改、作品群重建之后的推送）到来时重取。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { fetchStub, hang, jsonResponse } from '../../test/fetchStub';
import { franchiseRelation } from '../../test/fixtures';
import { SeriesFranchiseView } from './SeriesFranchiseView';

const SEQUEL = franchiseRelation(1, 2, 3, { source_series_name: '本作', target_series_name: '第二部' });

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
  vi.unstubAllGlobals();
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
      .on('GET', '/api/series/4/franchise', [franchiseRelation(2, 4, 5, { source_series_name: '另一部', target_series_name: '另一部续作' })]);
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

  it('rereads the franchise when a refresh for this series arrives', async () => {
    const source = { onmessage: null as ((event: { data: string }) => void) | null, close() {} };
    vi.stubGlobal('EventSource', class {
      constructor() { return source; }
    });
    let relations = [SEQUEL];
    fetchStub().on('GET', '/api/series/2/franchise', () => relations);
    render(<ApplicationSessionProvider identity="1:admin" isAdmin>{page(2)}</ApplicationSessionProvider>);
    await screen.findByRole('link', { name: /第二部/ });

    relations = [SEQUEL, franchiseRelation(2, 2, 6, { source_series_name: '本作', target_series_name: '外传', relation_type: 'spinoff' })];
    act(() => source.onmessage?.({ data: 'refresh:{"series_id":2}' }));

    expect((await screen.findByRole('link', { name: /外传/ })).getAttribute('href')).toBe('/series/6');
  });
});
