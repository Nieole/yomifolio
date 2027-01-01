/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/en-US';
import Dashboard from './Dashboard';
import Stats from './Stats';
import { fetchStub } from '../test/fetchStub';

const mocks = vi.hoisted(() => ({ user: { id: 1 }, refresh: 0 }));
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: mocks.user, isAdmin: true }) }));
vi.mock('../session/ApplicationSessionProvider', async (importOriginal) => ({ ...(await importOriginal<object>()), useLibraryRefresh: () => mocks.refresh, useSessionRunPush: () => {} }));
vi.mock('../components/ToastProvider', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
function page(Component: typeof Dashboard) {
  return <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><MemoryRouter><Component /></MemoryRouter></LocaleProvider>;
}
// respond 按请求的路径加查询串应答；返回 Promise 的由用例决定何时兑现，抛错即请求失败。
const defaultModules = ['continue', 'libraries', 'updated', 'added', 'recommendations', 'reading'];
let modules: string[] | undefined;
let respond: (url: string) => unknown;
function offline(): never {
  throw new TypeError('Failed to fetch');
}
beforeEach(() => {
  mocks.user = { id: 1 };
  mocks.refresh = 0;
  respond = offline;
  modules = defaultModules;
  fetchStub().on('GET', /^\/api\//, (req) => respond(req.path + req.url.search))
    .on('GET', '/api/preferences/home', () => modules ? { modules } : offline());
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('Dashboard uses reader defaults while preferences are unavailable and retries the saved layout', async () => {
  modules = undefined;
  respond = success;
  render(page(Dashboard));
  expect(await screen.findByText('17')).toBeTruthy();
  expect(screen.queryByText('Admin overview')).toBeNull();
  modules = ['libraries'];
  fireEvent.click(screen.getByRole('button', { name: 'Retry Customize home' }));
  await screen.findByText('Customize home');
  screen.getByRole('button', { name: 'Customize home' });
  expect(screen.queryByText('17')).toBeNull();
  expect(screen.getByRole('link', { name: 'Comics' })).toBeTruthy();
});

it('Dashboard reports unavailable libraries instead of false onboarding and can recover to a real empty library', async () => {
  render(page(Dashboard));
  expect(await screen.findByText('Libraries: unavailable.')).toBeTruthy();
  expect(screen.queryByText(messages['dashboard.onboarding.title'])).toBeNull();
  respond = () => [];
  fireEvent.click(screen.getByRole('button', { name: 'Retry Libraries' }));
  expect(await screen.findByText(messages['dashboard.onboarding.title'])).toBeTruthy();
});

it('Stats fails independently without fabricated zeroes and recovers to a genuine zero/empty review', async () => {
  render(page(Stats));
  expect(await screen.findByText('Reading streak: unavailable.')).toBeTruthy();
  expect(await screen.findByText('Reading time: unavailable.')).toBeTruthy();
  expect(await screen.findByText('Period review: unavailable.')).toBeTruthy();
  expect(screen.queryByText('0 days')).toBeNull();
  expect(screen.queryByText(messages['stats.readingTime.empty'])).toBeNull();
  respond = () => ({ pages: 0, read_seconds: 0, active_days: 0, books_touched: 0, books_completed: 0, top_series: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Retry Period review' }));
  expect(await screen.findByText(messages['stats.review.empty'])).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Browse libraries' }).getAttribute('href')).toBe('/libraries');
  expect(screen.getByText('Reading streak: unavailable.')).toBeTruthy();
});

function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const overview = { total_series: 4, total_books: 17, read_books: 3, total_pages: 230, active_days_7: 2, library_sizes: [] };
const periodData = { pages: 321, read_seconds: 0, active_days: 2, books_touched: 1, books_completed: 0, top_series: [] };
function success(url: string) {
  if (url === '/api/libraries') return [{ id: 1, name: 'Comics' }];
  if (url === '/api/stats/dashboard') return overview;
  if (url === '/api/stats/streak') return { current: 0, longest: 0 };
  if (url.includes('reading-time')) return { total_seconds: 0, top: [] };
  if (url.includes('/period?')) return periodData;
  if (url.includes('/summary')) return { counts: { total: 0 } };
  return [];
}

it('Dashboard preserves labelled stale overview while optional failures are retryable, then clears stale on recovery', async () => {
  respond = success;
  const view = render(page(Dashboard));
  expect(await screen.findByText('17')).toBeTruthy();
  respond = offline;
  mocks.refresh++;
  view.rerender(page(Dashboard));
  await screen.findByText('Overview: showing earlier results; update not confirmed.');
  expect(screen.getByRole('button', { name: 'Retry Overview' })).toBeTruthy();
  expect(screen.getByText('Overview: showing earlier results; update not confirmed.')).toBeTruthy();
  expect(screen.getByText('17')).toBeTruthy();
  respond = success;
  fireEvent.click(screen.getByRole('button', { name: 'Retry Overview' }));
  await screen.findByText('17');
  await waitFor(() => expect(screen.queryByText('Overview: showing earlier results; update not confirmed.')).toBeNull());
});

it('Dashboard optional panels fail independently of the overview, and recommendations recover', async () => {
  modules = [...defaultModules, 'admin'];
  respond = (url) => (url === '/api/libraries' || url === '/api/stats/dashboard' ? success(url) : offline());
  render(page(Dashboard));
  expect(await screen.findByText('17')).toBeTruthy();
  for (const panel of ['Continue reading', 'Review center', 'Tasks needing attention', 'Library issues', 'Reading activity']) {
    expect(await screen.findByText(`${panel}: unavailable.`)).toBeTruthy();
  }
  expect(screen.getByRole('link', { name: /Pending reviews.*Unavailable/ })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Pending identification.*Unavailable/ })).toBeTruthy();
  respond = url => url === '/api/reviews/inbox/summary'
    ? { counts: { metadata: 1, identification: 0, total: 1, koreader_unmatched: 0 } } : offline();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry Review center' })); });
  expect(screen.getByRole('link', { name: /Pending reviews.*1/ })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Pending identification.*0/ })).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages['dashboard.recommendations.refresh'] })); });
  expect(await screen.findByText('Recommendations: unavailable.')).toBeTruthy();
  respond = () => [{ series_id: 9, title: 'Recovered recommendation', reason: 'For you', cover_path: '' }];
  fireEvent.click(screen.getByRole('button', { name: 'Retry Recommendations' }));
  expect(await screen.findByText('Recovered recommendation')).toBeTruthy();
});

it('Stats keeps same-period values labelled stale but never relabels another period or accepts its late reply', async () => {
  respond = success;
  const view = render(page(Stats));
  expect(await screen.findByText('321')).toBeTruthy();
  respond = offline;
  mocks.refresh++;
  view.rerender(page(Stats));
  await screen.findByText('Period review: showing earlier results; update not confirmed.');
  expect(screen.getByRole('button', { name: 'Retry Period review' })).toBeTruthy();
  expect(screen.getByText('Period review: showing earlier results; update not confirmed.')).toBeTruthy();
  expect(screen.getByText('321')).toBeTruthy();
  const old = deferred();
  respond = (url) => (url.includes('month=1') ? old.promise : offline());
  fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: '1' } });
  expect(screen.queryByText('321')).toBeNull();
  fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: '2' } });
  expect(await screen.findByText('Period review: unavailable.')).toBeTruthy();
  await act(async () => old.resolve({ ...periodData, pages: 999 }));
  expect(screen.queryByText('999')).toBeNull();
  respond = () => ({ ...periodData, pages: 222 });
  fireEvent.click(screen.getByRole('button', { name: 'Retry Period review' }));
  expect(await screen.findByText('222')).toBeTruthy();
});

it.each([Dashboard, Stats])('%s discards prior-identity values and late successes/failures', async Component => {
  respond = success;
  const view = render(page(Component));
  expect(await screen.findByText(Component === Dashboard ? '17' : '321')).toBeTruthy();
  const old = deferred();
  respond = () => old.promise;
  mocks.refresh++;
  view.rerender(page(Component));
  mocks.user = { id: 2 };
  respond = offline;
  view.rerender(page(Component));
  expect(await screen.findByText(Component === Dashboard ? 'Libraries: unavailable.' : 'Period review: unavailable.')).toBeTruthy();
  expect(screen.queryByText(Component === Dashboard ? '17' : '321')).toBeNull();
  await act(async () => old.resolve(Component === Dashboard ? overview : periodData));
  expect(screen.queryByText(Component === Dashboard ? '17' : '321')).toBeNull();
});

it('recommendations in flight cannot populate the next identity', async () => {
  const old = deferred();
  respond = (url) => (url.includes('/recommendations') ? old.promise : success(url));
  const view = render(page(Dashboard));
  await screen.findByText('17');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages['dashboard.recommendations.refresh'] })); });
  mocks.user = { id: 2 };
  view.rerender(page(Dashboard));
  await act(async () => old.resolve([{ series_id: 9, title: 'Private recommendation', reason: '', cover_path: '' }]));
  expect(screen.queryByText('Private recommendation')).toBeNull();
});

it('heatmap range replies are fenced and failure does not fabricate a blank activity grid', async () => {
  const old = deferred();
  respond = (url) => (url.includes('weeks=13') ? old.promise : success(url));
  render(page(Dashboard));
  await screen.findByText('17');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '13' } });
  respond = offline;
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '26' } });
  expect(await screen.findByText('Reading activity: unavailable.')).toBeTruthy();
  await act(async () => old.resolve([{ date: '2026-10-01', page_count: 300 }]));
  expect(screen.getByText('Reading activity: unavailable.')).toBeTruthy();
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('26');
});

it.each([Dashboard, Stats])('%s ignores an older refresh failure after a newer refresh succeeds', async Component => {
  const old = deferred();
  respond = () => old.promise;
  const view = render(page(Component));
  respond = success;
  mocks.refresh++;
  view.rerender(page(Component));
  expect(await screen.findByText(Component === Dashboard ? '17' : '321')).toBeTruthy();
  await act(async () => old.reject(new Error('late failure')));
  expect(screen.queryByRole('button', { name: Component === Dashboard ? 'Retry Overview' : 'Retry Period review' })).toBeNull();
});

it('successful zero streak and empty time ranking remain real data, not unavailable', async () => {
  respond = success;
  render(page(Stats));
  expect(await screen.findByText(messages['stats.readingTime.empty'])).toBeTruthy();
  expect(screen.getByText('0 days')).toBeTruthy();
  expect(screen.queryByText('Reading time: unavailable.')).toBeNull();
});

it('Dashboard labels an earlier empty library stale when its refresh fails', async () => {
  respond = () => [];
  const view = render(page(Dashboard));
  await screen.findByText(messages['dashboard.onboarding.title']);
  respond = offline;
  mocks.refresh++;
  view.rerender(page(Dashboard));
  await screen.findByText('Libraries: showing earlier results; update not confirmed.');
  expect(screen.getByRole('button', { name: 'Retry Libraries' })).toBeTruthy();
  expect(screen.getByText('Libraries: showing earlier results; update not confirmed.')).toBeTruthy();
});

it('Dashboard shows genuine zero totals and explicitly empty lists after successful requests', async () => {
  respond = (url) => (url === '/api/stats/dashboard' ? { ...overview, total_books: 0, total_series: 0, read_books: 0, total_pages: 0 } : success(url));
  render(page(Dashboard));
  expect(await screen.findByText('No recent reading yet.')).toBeTruthy();
  expect(screen.getAllByText('0').length).toBeGreaterThan(0);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages['dashboard.recommendations.refresh'] })); });
  expect(screen.queryByRole('button', { name: messages['dashboard.recommendations.refresh'] })).toBeNull();
  expect(screen.queryByText('Recommendations: unavailable.')).toBeNull();
  expect(screen.queryByText('Admin overview')).toBeNull();
  expect(screen.queryByText('Overview: unavailable.')).toBeNull();
});
