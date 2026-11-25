/** @vitest-environment jsdom */
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AxiosRequestConfig } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../api/client';
import type { PendingItem, PendingPage } from '../api/generated';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import IdentificationPending from './IdentificationPending';

const originalAdapter = apiClient.defaults.adapter;
afterEach(() => {
  cleanup();
  apiClient.defaults.adapter = originalAdapter;
});

const candidate = (entry: string, title: string) => ({ entry_id: entry, entry_url: `https://bgm.tv/subject/${entry}`, title, authors: ['作者甲'], signals: { title_matches: true, author_match: 'matches', source_volumes: 3, local_books: 3 } });

const item = (id: number, over: Partial<PendingItem> = {}): PendingItem => ({
  series_id: id, library_id: 1, name: `Series ${id}`, title: `Series ${id}`, status: 'needs_human',
  reports: [{ id: id * 10, category: 'ambiguous_candidates', blocks_identification: true, reason: `agent reason ${id}`, reporter_user_id: 1, credential_id: 'c', created_at: '2026-01-01T00:00:00Z' }],
  identifications: [],
  evidence: { series_id: id, fetched_at: '2026-01-01T00:00:00Z', queries: [], local: { directory_name: `Series ${id}`, book_count: 3, file_names: [] },
    sources: [{ source: 'bangumi', status: 'available', candidates: [candidate(`${id}01`, `Candidate ${id}01`), candidate(`${id}02`, `Candidate ${id}02`)] }] },
  ...over,
});

type Call = { method: string; url: string; data?: unknown };

function serve(handler: (call: Call) => { status?: number; data: unknown }) {
  const calls: Call[] = [];
  apiClient.defaults.adapter = async (config: AxiosRequestConfig) => {
    const call = { method: String(config.method), url: String(config.url) + (config.params ? `?${new URLSearchParams(config.params).toString()}` : ''), data: config.data ? JSON.parse(String(config.data)) : undefined };
    calls.push(call);
    const { status = 200, data } = handler(call);
    if (status >= 400) {
      const error = Object.assign(new Error(`status ${status}`), { isAxiosError: true, response: { status, data, statusText: '', headers: {}, config }, config });
      throw error;
    }
    return { data, status, statusText: 'OK', headers: {}, config } as never;
  };
  return calls;
}

function renderPage() {
  render(<MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><IdentificationPending /></ToastProvider></LocaleProvider></MemoryRouter>);
}

const page = (items: PendingItem[], total = items.length, p = 1): PendingPage => ({ items, total, page: p, page_size: 20 });

it('shows reasons and evidence, and every action posts to the admin API and applies the authoritative answer', async () => {
  const notes = item(4, { status: 'identified', reports: [{ id: 40, category: 'tag_problem', blocks_identification: false, reason: 'tags look wrong', reporter_user_id: 1, credential_id: 'c', created_at: '2026-01-01T00:00:00Z' }] });
  const calls = serve(({ method, url }) => {
    if (method === 'get') return { data: page([item(1), item(2), item(3), notes]) };
    if (url.endsWith('/1/confirm')) return { data: { series_id: 1, status: 'identified', item: null } };
    if (url.endsWith('/2/exclude')) return { data: { series_id: 2, status: 'needs_human', item: item(2, { evidence: { ...item(2).evidence!, sources: [{ source: 'bangumi', status: 'available', candidates: [candidate('202', 'Candidate 202')] }] } }) } };
    if (url.endsWith('/3/not-found')) return { data: { series_id: 3, status: 'not_found', item: null } };
    if (url.endsWith('/notes/40/close')) return { data: { series_id: 4, status: 'identified', item: null } };
    return { status: 404, data: {} };
  });
  renderPage();
  const one = await screen.findByTestId('pending-1');
  expect(within(one).getByText('agent reason 1')).toBeTruthy();
  expect(within(one).getByText('Candidate 101')).toBeTruthy();

  fireEvent.click(within(one).getAllByRole('button', { name: messages['identificationPending.pick'] })[0]);
  expect(await screen.findByText(messages['identificationPending.done.confirm'])).toBeTruthy();
  expect(screen.queryByTestId('pending-1')).toBeNull();
  expect(calls).toContainEqual({ method: 'post', url: '/api/identification/pending/1/confirm', data: { source: 'bangumi', entry_id: '101' } });

  const two = screen.getByTestId('pending-2');
  fireEvent.click(within(two).getAllByRole('button', { name: messages['identificationPending.exclude'] })[0]);
  expect(await within(screen.getByTestId('pending-2')).findByText('Candidate 202')).toBeTruthy();
  expect(within(screen.getByTestId('pending-2')).queryByText('Candidate 201')).toBeNull();
  expect(calls).toContainEqual({ method: 'post', url: '/api/identification/pending/2/exclude', data: { source: 'bangumi', entry_id: '201' } });

  fireEvent.click(within(screen.getByTestId('pending-3')).getByRole('button', { name: messages['identificationPending.notFound'] }));
  await screen.findByText(messages['identificationPending.done.notFound']);
  expect(screen.queryByTestId('pending-3')).toBeNull();

  fireEvent.click(within(screen.getByTestId('pending-4')).getByRole('button', { name: messages['identificationPending.closeNote'] }));
  await screen.findByText(messages['identificationPending.done.closeNote']);
  expect(screen.queryByTestId('pending-4')).toBeNull();
  expect(calls.some(c => c.url === '/api/identification/notes/40/close')).toBe(true);
});

it('reuses custom research and owner review, filters by category and pages', async () => {
  const calls = serve(({ method, url }) => {
    if (method === 'get') {
      if (url.includes('category=tag_problem')) return { data: page([item(9)], 1) };
      if (url.includes('page=2')) return { data: page([item(7)], 41, 2) };
      return { data: page([item(1)], 41) };
    }
    if (url.endsWith('/identification/research')) return { status: 202, data: { run_id: 5, series_id: 1, query: 'custom term', status: 'queued' } };
    if (url.endsWith('/identification/owner-review')) return { data: { series_id: 1, status: 'owner_reviewed', identifications: [], excluded_candidates: [] } };
    return { status: 404, data: {} };
  });
  renderPage();
  const one = await screen.findByTestId('pending-1');
  fireEvent.change(within(one).getByPlaceholderText(messages['identificationPending.researchPlaceholder']), { target: { value: 'custom term' } });
  fireEvent.click(within(one).getByRole('button', { name: messages['identificationPending.research'] }));
  await screen.findByText(messages['identificationPending.done.research']);
  expect(calls).toContainEqual({ method: 'post', url: '/api/series/1/identification/research', data: { query: 'custom term' } });

  fireEvent.click(within(screen.getByTestId('pending-1')).getByRole('button', { name: messages['identificationPending.markReviewed'] }));
  await screen.findByText(messages['identificationPending.done.reviewed']);
  expect(calls.some(c => c.method === 'put' && c.url === '/api/series/1/identification/owner-review')).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: messages['identificationPending.next'] }));
  await screen.findByTestId('pending-7');
  expect(calls.some(c => c.method === 'get' && c.url.includes('page=2'))).toBe(true);

  fireEvent.change(screen.getByLabelText(messages['identificationPending.filter']), { target: { value: 'tag_problem' } });
  await screen.findByTestId('pending-9');
  expect(calls.some(c => c.method === 'get' && c.url.includes('category=tag_problem') && c.url.includes('page=1'))).toBe(true);
});

it('shows a conflict and replaces the item with the server state', async () => {
  serve(({ method }) => {
    if (method === 'get') return { data: page([item(1)]) };
    return { status: 409, data: { error: 'candidate bangumi/101 is not in the evidence packet', series_id: 1, status: 'owner_reviewed', item: item(1, { status: 'needs_recheck', recheck_reason: 'comicinfo_series:Other' }) } };
  });
  renderPage();
  const one = await screen.findByTestId('pending-1');
  fireEvent.click(within(one).getAllByRole('button', { name: messages['identificationPending.pick'] })[0]);
  expect(await screen.findByText(/candidate bangumi\/101 is not in the evidence packet/)).toBeTruthy();
  expect(await within(screen.getByTestId('pending-1')).findByText(messages['seriesIdentification.status.needs_recheck'])).toBeTruthy();
});
