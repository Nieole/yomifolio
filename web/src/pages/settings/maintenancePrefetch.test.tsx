/** @vitest-environment jsdom */
/**
 * 守维护页的全库证据包预取入口：确认后调用的是预取接口，不按首条结果生成提案；提示照实报告
 * 要预取的系列数，没有待预取的系列时也不假装启动了运行。
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SettingsMaintenancePage } from './SettingsMaintenancePage';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages } from '../../i18n/locales/en-US';
import { fetchStub, networkError, type FetchStub } from '../../test/fetchStub';

const PREFETCH = '/api/identification/prefetch';
let stub: FetchStub;

beforeEach(() => {
  stub = fetchStub();
  stub.on('GET', '/api/system/page-cache', { path: '', file_size: 0, file_count: 0 });
  stub.on('GET', '/api/system/storage-io', { scheduler: [], libraries: [] });
});

function setup() {
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider><SettingsMaintenancePage /></ToastProvider>
    </LocaleProvider>,
  );
}

async function startFromMaintenance() {
  expect(screen.getByText(/external sources.*evidence packet.*database.*model.*confirm.*metadata.*files/i)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: new RegExp(messages['settings.maintenance.prefetch']) }));
  expect(screen.getByText(messages['settings.maintenance.prefetchConfirm'])).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: messages['modal.confirm'] }));
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('starts the evidence prefetch over every library and reports how many series it covers', async () => {
  stub.on('POST', PREFETCH, { run_id: 9, series: 3 });
  setup();
  await startFromMaintenance();
  expect(await screen.findByText('Preparing evidence for 3 series in the background')).toBeTruthy();
  expect(stub.requests('POST', PREFETCH).map((req) => req.body)).toEqual([{}]);
});

it('says so when no series needs evidence instead of claiming a run started', async () => {
  stub.on('POST', PREFETCH, { series: 0 });
  setup();
  await startFromMaintenance();
  expect(await screen.findByText(messages['identification.prefetch.nothingPending'])).toBeTruthy();
});

it('reports a failed launch', async () => {
  stub.on('POST', PREFETCH, networkError());
  vi.spyOn(console, 'error').mockImplementation(() => {});
  setup();
  await startFromMaintenance();
  expect(await screen.findByText(messages['identification.prefetch.failed'])).toBeTruthy();
});
