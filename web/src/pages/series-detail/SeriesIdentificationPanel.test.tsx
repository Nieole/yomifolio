/**
 * @vitest-environment jsdom
 *
 * 详情页识别区：只读列出各来源的识别结论，并能设为已审定、撤回已审定；以服务端返回的视图为准。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { apiClient } from '../../api/client';
import type { SeriesIdentification } from '../../api/generated';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { SeriesIdentificationPanel } from './SeriesIdentificationPanel';

const identified: SeriesIdentification = {
  series_id: 7,
  status: 'identified',
  identifications: [{
    source: 'bangumi', entry_id: '1234', entry_url: 'https://bgm.tv/subject/1234', source_title: '中文名',
    original_name: '原名', aliases: [], confirmer: 'human', confirmer_user_id: 0, credential_id: '',
    reason: 'applied metadata proposal #3', confirmed_at: '2026-01-02T03:04:05Z',
  }],
  excluded_candidates: [],
};

function renderPanel(props: { version?: number; onReplace?: (source: string) => void } = {}) {
  const tree = (version: number) => (
    <LocaleProvider>
      <ToastProvider>
        <SeriesIdentificationPanel seriesId={7} version={version} onReplace={props.onReplace ?? (() => {})} />
      </ToastProvider>
    </LocaleProvider>
  );
  const view = render(tree(props.version ?? 0));
  return { ...view, rerenderWith: (version: number) => view.rerender(tree(version)) };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SeriesIdentificationPanel', () => {
  it('shows conclusions and toggles owner-reviewed from the server view', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: identified });
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ data: { ...identified, status: 'owner_reviewed', owner_reviewed_at: '2026-02-01T00:00:00Z' } });
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: identified });
    renderPanel();

    const link = await screen.findByRole('link', { name: /1234/ });
    expect(link.getAttribute('href')).toBe('https://bgm.tv/subject/1234');
    expect(get).toHaveBeenCalledWith('/api/series/7/identification');
    expect(screen.getByTestId('identification-status').textContent).toMatch(/已识别/);
    expect(screen.getByText(/人工确认/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '设为已审定' }));
    await waitFor(() => expect(screen.getByTestId('identification-status').textContent).toMatch(/已审定/));
    expect(put).toHaveBeenCalledWith('/api/series/7/identification/owner-review');

    fireEvent.click(screen.getByRole('button', { name: '撤回已审定' }));
    await waitFor(() => expect(screen.getByTestId('identification-status').textContent).toMatch(/已识别/));
    expect(del).toHaveBeenCalledWith('/api/series/7/identification/owner-review');
  });

  it('replaces a conclusion through the manual search and rereads after a pick, listing the excluded entry', async () => {
    const replaced: SeriesIdentification = {
      ...identified,
      identifications: [{ ...identified.identifications[0], entry_id: '5678', entry_url: 'https://bgm.tv/subject/5678' }],
      excluded_candidates: [{ source: 'bangumi', entry_id: '1234', entry_url: 'https://bgm.tv/subject/1234', origin: 'owner_replaced', created_at: '2026-03-01T00:00:00Z' }],
    };
    const get = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: identified }).mockResolvedValueOnce({ data: replaced });
    const onReplace = vi.fn();
    const { rerenderWith } = renderPanel({ onReplace });

    fireEvent.click(await screen.findByRole('button', { name: '撤换' }));
    expect(onReplace).toHaveBeenCalledWith('bangumi');

    rerenderWith(1);
    expect(await screen.findByRole('link', { name: /5678/ })).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('excluded-candidates').textContent).toMatch(/bangumi.*1234/);
  });
});
