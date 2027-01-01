/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/en-US';
import { fetchStub, responseHandled } from '../test/fetchStub';
import { seriesListItem, seriesPage, continueReading, dashboardStats, sequelSuggestion } from '../test/fixtures';
import { libraryView } from '../test/libraryFixtures';
import Dashboard from './Dashboard';

vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 1 }, isAdmin: false }) }));
vi.mock('../components/ToastProvider', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('dashboard separates series links, resume and next book actions, and related recommendations', async () => {
  fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/libraries', [libraryView()])
    .on('GET', '/api/stats/dashboard', dashboardStats({ total_series: 2, total_books: 3 }))
    .on('GET', '/api/stats/recent-read', [
      continueReading(7, { book_name: 'reading-01.cbz', last_read_page: 7, last_read_at: '2026-12-01T10:00:00Z' }),
      continueReading(8, { series_id: 2, series_name: 'Another', book_name: 'reading-02.cbz', book_title: 'Volume Two' }),
    ])
    .on('GET', '/api/stats/recommendations', [
      sequelSuggestion(3, { title: 'The Sequel', source_series_name: 'Finished' }),
    ]);
  render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><MemoryRouter><Dashboard /></MemoryRouter></LocaleProvider>);

  expect(await screen.findByText('reading-01.cbz')).toBeTruthy();
  expect(screen.getByText('Resume → page 7')).toBeTruthy();
  expect(screen.getByText('70% read')).toBeTruthy();
  expect(screen.getByText('Volume Two')).toBeTruthy();
  expect(screen.queryByText('reading-02.cbz')).toBeNull();
  expect(screen.getByRole('link', { name: /系列1/ }).getAttribute('href')).toBe('/series/1');
  expect(screen.getByRole('link', { name: 'Resume → page 7' }).getAttribute('href')).toBe('/reader/7');
  expect(screen.getByRole('link', { name: 'Read next book' }).getAttribute('href')).toBe('/reader/8');
  expect(screen.queryByText('0% read')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: messages['dashboard.recommendations.refresh'] }));
  await screen.findByText('The Sequel');
  expect((screen.getByRole('link', { name: /The Sequel/ })).getAttribute('href')).toBe('/series/3');
  expect(screen.getByText('Sequel to Finished')).toBeTruthy();
});

it('distinguishes additions from supplements and opens each complete shelf', async () => {
  fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/libraries', [libraryView()])
    .on('GET', '/api/stats/dashboard', dashboardStats())
    .on('GET', '/api/series/search', ({ query }) => seriesPage([query.get('recent') === 'updated'
      ? seriesListItem(7, { name: 'Returning', arrival_count: 2, arrival_unit: 'chapter' })
      : seriesListItem(9, { name: 'Debut', arrival_count: 1, arrival_unit: 'volume' })]));
  render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><MemoryRouter><Dashboard /></MemoryRouter></LocaleProvider>);

  await screen.findByText('Returning');
  expect((screen.getByRole('link', { name: /Returning.*2 chapters/ })).getAttribute('href')).toBe('/series/7');
  await screen.findByText('Debut');
  expect((screen.getByRole('link', { name: /Debut.*1 volume/ })).getAttribute('href')).toBe('/series/9');
  expect(screen.getByRole('link', { name: 'Recently updated' }).getAttribute('href')).toBe('/manga?recent=updated&sort=content&dir=desc');
  expect(screen.getByRole('link', { name: 'Recently added' }).getAttribute('href')).toBe('/manga?recent=added&sort=created&dir=desc');
});

it('hides an empty recommendation shelf and keeps the rest of home usable', async () => {
  vi.stubGlobal('IntersectionObserver', class {
    callback: (entries: { isIntersecting: boolean }[]) => void;
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { this.callback = callback; }
    observe() { this.callback([{ isIntersecting: true }]); }
    disconnect() {}
  });
  const stub = fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/preferences/home', { modules: ['recommendations', 'libraries'] })
    .on('GET', '/api/libraries', [libraryView({ name: 'North' })]);
  render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><MemoryRouter><Dashboard /></MemoryRouter></LocaleProvider>);
  await screen.findByText('North');
  expect(screen.getByRole('link', { name: 'North' })).toBeTruthy();
  await vi.waitFor(() => {
    expect(stub.requests('GET', '/api/stats/recommendations').length).toBeGreaterThan(0);
  });
  await act(async () => { await responseHandled(stub.requests('GET', '/api/stats/recommendations')[0]); });
  expect(screen.queryByText('You may like')).toBeNull();
});
