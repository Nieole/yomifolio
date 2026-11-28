/**
 * @vitest-environment jsdom
 *
 * 守日志页的取数：按运行过滤时把运行标识带进查询串；日志取不到时显示服务端的说明；
 * 性能摘要是附带的，它失败不拖垮日志，取得到就显示。
 */

import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages as enUS } from '../i18n/locales/en-US';
import { fetchStub, jsonResponse, networkError, type FetchStub } from '../test/fetchStub';
import Logs from './Logs';

let stub: FetchStub;

const entry = { time: '2026-11-27T00:00:00Z', level: 'INFO', msg: 'scan finished', raw: '{"msg":"scan finished"}' };

beforeEach(() => {
  stub = fetchStub();
  stub.on('GET', '/api/system/logs', { items: [entry], summary: { total: 1, by_level: { INFO: 1 } } });
  stub.on('GET', '/api/system/performance', { average_ms: 42, p95_ms: 87, page_image_requests: 0, page_image_cache_hits: 0, page_image_io_wait_ms: 0, page_image_archive_opens: 0, total_bytes: 0 });
});

afterEach(cleanup);

function renderLogs(runID?: string) {
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={enUS} fallbackMessages={enUS}>
      <Logs embedded runID={runID} />
    </LocaleProvider>,
  );
}

it('filters by the given run and shows the performance summary', async () => {
  renderLogs('77');
  expect(await screen.findByText('scan finished')).toBeTruthy();
  expect(await screen.findByText('87ms')).toBeTruthy();
  const [request] = stub.requests('GET', '/api/system/logs');
  expect(Object.fromEntries(request.query)).toEqual({ limit: '300', level: 'ALL', run_id: '77' });
});

it('keeps the logs when only the performance summary is unavailable', async () => {
  stub.on('GET', '/api/system/performance', networkError());
  renderLogs();
  expect(await screen.findByText('scan finished')).toBeTruthy();
  expect(screen.queryByText('87ms')).toBeNull();
});

it('shows the server explanation when the logs cannot be read', async () => {
  stub.on('GET', '/api/system/logs', jsonResponse({ error: 'log file is not readable' }, { status: 500 }));
  renderLogs();
  expect(await screen.findByText('log file is not readable')).toBeTruthy();
});
