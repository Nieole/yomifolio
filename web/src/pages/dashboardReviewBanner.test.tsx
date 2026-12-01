/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/en-US';
import { ApplicationSessionProvider } from '../session/ApplicationSessionProvider';
import { fetchStub, type FetchStub } from '../test/fetchStub';
import Dashboard from './Dashboard';

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 1 }, isAdmin: true }) }));
vi.mock('../components/ToastProvider', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

class Source {
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}

const SUMMARY = '/api/reviews/inbox/summary';
let pending = 0;
let stub: FetchStub;

beforeEach(() => {
  pending = 0;
  vi.stubGlobal('EventSource', Source);
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  stub = fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', SUMMARY, () => ({ counts: { metadata: pending, ai_grouping: 0, koreader_unmatched: 0, total: pending } }))
    .on('GET', '/api/stats/dashboard', { total_series: 4, total_books: 17, read_books: 3, total_pages: 230, active_days_7: 2, library_sizes: [] })
    .on('GET', '/api/libraries', [{ id: 1, name: 'Library', series_count: 4, book_count: 17 }]);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function push(frame: string) { act(() => Source.current.onmessage?.({ data: frame })); }
const banner = (count: number) => messages['dashboard.reviewPending.label'].replace('{{count}}', String(count));

it('the pending review banner follows refreshes of the review queues and of the statistics, and no others', async () => {
  render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><MemoryRouter><ApplicationSessionProvider identity="1:admin" isAdmin><Dashboard /></ApplicationSessionProvider></MemoryRouter></LocaleProvider>);
  await vi.waitFor(() => expect(stub.requests('GET', SUMMARY)).toHaveLength(1));

  pending = 2;
  push('refresh:{"areas":["collections"]}');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(stub.requests('GET', SUMMARY)).toHaveLength(1);

  push('refresh:{"areas":["reviews"],"library_id":1}');
  expect(await screen.findByText(banner(2))).toBeTruthy();
  expect(stub.requests('GET', SUMMARY)).toHaveLength(2);

  pending = 3;
  push('refresh:{"areas":["catalog","stats"],"library_id":1}');
  expect(await screen.findByText(banner(3))).toBeTruthy();
  expect(stub.requests('GET', SUMMARY)).toHaveLength(3);
});
