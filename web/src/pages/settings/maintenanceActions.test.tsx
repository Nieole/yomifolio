/** @vitest-environment jsdom */
/**
 * 守维护页自己的请求：页面缓存的统计与清空、存储 I/O 诊断，以及通用维护动作的提示取自服务端；
 * 离开页面之后才完成的清空不再提示。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettingsMaintenancePage } from './SettingsMaintenancePage';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages } from '../../i18n/locales/en-US';
import { fetchStub, jsonResponse, networkError, responseHandled, type FetchStub } from '../../test/fetchStub';
import { refusal } from '../../test/libraryFixtures';

let stub: FetchStub;

beforeEach(() => {
  stub = fetchStub();
  stub.on('GET', '/api/system/page-cache', { path: '/cache/pages', file_size: 2048, file_count: 5 });
  stub.on('GET', '/api/system/storage-io', { cache_volume: 'ssd-1', scheduler: [], libraries: [] });
});

afterEach(cleanup);

function setup() {
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider><SettingsMaintenancePage /></ToastProvider>
    </LocaleProvider>,
  );
}

async function confirmClear() {
  fireEvent.click(screen.getByRole('button', { name: messages['settings.maintenance.clearPageCache'] }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('5 files');
  expect(dialog.textContent).toContain('offline');
  expect(stub.requests('DELETE', '/api/system/page-cache')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: messages['modal.confirm'] }));
}

it('shows the page cache and storage diagnostics, then clears the cache and reloads its stats', async () => {
  stub.on('DELETE', '/api/system/page-cache', { status: 'ok' });
  setup();
  expect(await screen.findByText('/cache/pages')).toBeTruthy();
  expect(screen.getByText('ssd-1')).toBeTruthy();
  stub.on('GET', '/api/system/page-cache', { path: '/cache/pages', file_size: 0, file_count: 0 });

  await confirmClear();

  expect(await screen.findByText(messages['settings.maintenance.pageCacheClearSuccess'])).toBeTruthy();
  expect(stub.requests('DELETE', '/api/system/page-cache')).toHaveLength(1);
  await waitFor(() => expect(stub.requests('GET', '/api/system/page-cache')).toHaveLength(2));
});

// 失败提示照 web/SPEC.md：服务端给了原因就只显示原因，拿不到响应时显示这项操作自己的失败文案。
const reasons = [
  { name: 'the server reason', reply: () => jsonResponse(refusal('storage_offline', 'cache volume is offline'), { status: 503 }), shown: () => 'cache volume is offline' },
  { name: 'the fallback', reply: () => networkError(), shown: (fallback: string) => fallback },
];
const failingReads = [
  { read: 'page cache stats', path: '/api/system/page-cache', fallback: messages['settings.maintenance.pageCacheStatsFailed'] },
  { read: 'storage diagnostics', path: '/api/system/storage-io', fallback: messages['settings.maintenance.storageIOFailed'] },
];
describe.each(reasons)('a failure with $name', ({ reply, shown }) => {
  it.each(failingReads)('failed $read', async ({ path, fallback }) => {
    stub.on('GET', path, reply());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup();

    expect(await screen.findByText(shown(fallback))).toBeTruthy();
  });

  it('failed cache clear', async () => {
    stub.on('DELETE', '/api/system/page-cache', reply());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup();
    await screen.findByText('/cache/pages');

    await confirmClear();

    expect(await screen.findByText(shown(messages['settings.maintenance.pageCacheClearFailed']))).toBeTruthy();
  });
});

it('shows the server message for a started maintenance action and the action-specific failure otherwise', async () => {
  stub.on('POST', '/api/system/rebuild-index', { message: 'Search index rebuilt' });
  stub.on('POST', '/api/system/rebuild-franchises', jsonResponse(refusal('internal'), { status: 500 }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  setup();
  await screen.findByText('/cache/pages');

  fireEvent.click(screen.getByRole('button', { name: new RegExp(messages['settings.maintenance.rebuildIndex']) }));
  expect(await screen.findByText('Search index rebuilt')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: new RegExp(messages['settings.maintenance.rebuildFranchises']) }));
  expect(await screen.findByText(messages['settings.maintenance.rebuildFranchisesFailed'])).toBeTruthy();
});

it('does not report a cache clear that finishes after the page is left', async () => {
  const gate = Promise.withResolvers<Response>();
  stub.on('DELETE', '/api/system/page-cache', () => gate.promise);
  const page = (show: boolean) => (
    <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider>{show ? <SettingsMaintenancePage /> : null}</ToastProvider>
    </LocaleProvider>
  );
  const view = render(page(true));
  await screen.findByText('/cache/pages');
  await confirmClear();
  await waitFor(() => expect(stub.requests('DELETE', '/api/system/page-cache')).toHaveLength(1));

  view.rerender(page(false));
  await act(async () => {
    gate.resolve(jsonResponse({ status: 'ok' }));
    await responseHandled(stub.requests('DELETE', '/api/system/page-cache')[0]);
  });

  expect(screen.queryByText(messages['settings.maintenance.pageCacheClearSuccess'])).toBeNull();
  expect(stub.requests('GET', '/api/system/page-cache')).toHaveLength(1);
});

it('names the objects rebuilt across all libraries before starting maintenance', async () => {
  setup();
  for (const object of ['search index', 'thumbnail cache', 'file fingerprints']) {
    expect(await screen.findByRole('button', { name: new RegExp('Rebuild ' + object + '.*all libraries', 'i') })).toBeTruthy();
  }
});
