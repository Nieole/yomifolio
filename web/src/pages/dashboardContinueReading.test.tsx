/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/en-US';
import { fetchStub } from '../test/fetchStub';
import { continueReading, dashboardStats, sequelSuggestion } from '../test/fixtures';
import { libraryView } from '../test/libraryFixtures';
import Dashboard from './Dashboard';

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 1 }, isAdmin: false }) }));
vi.mock('../components/ToastProvider', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('continue reading shows each book by its title or name with the reader\'s page, then the sequels', async () => {
  fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/libraries', [libraryView()])
    .on('GET', '/api/stats/dashboard', dashboardStats({ total_series: 2, total_books: 3 }))
    .on('GET', '/api/stats/recent-read', [
      continueReading(7, { book_name: 'reading-01.cbz', last_read_page: 7, last_read_at: '2026-12-01T10:00:00Z' }),
      continueReading(8, { book_name: 'reading-02.cbz', book_title: 'Volume Two' }),
      sequelSuggestion(3, { series_name: 'The Sequel' }),
    ]);
  render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><MemoryRouter><Dashboard /></MemoryRouter></LocaleProvider>);

  expect(await screen.findByText('reading-01.cbz')).toBeTruthy();
  expect(screen.getByText('Resume → page 7')).toBeTruthy();
  expect(screen.getByText('70% read')).toBeTruthy();
  expect(screen.getByText('Volume Two')).toBeTruthy();
  expect(screen.queryByText('reading-02.cbz')).toBeNull();
  expect(screen.getByText('Resume → page 1')).toBeTruthy();
  expect(screen.getByText('0% read')).toBeTruthy();
  expect(screen.getByText('The Sequel')).toBeTruthy();
  expect(screen.getByText(messages['series.relations.type.sequel'])).toBeTruthy();
  expect(screen.getByText(messages['series.franchise.description'])).toBeTruthy();
});
