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
import { fetchStub, networkError, type FetchStub, type StubReply } from '../../test/fetchStub';

// 预取接口还在走 apiClient 时由这里应答；改走 fetch 后由 fetchStub 的同一条路由应答。
const mocks = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('../../api/client', () => ({ apiClient: { defaults: { headers: { common: {} } }, post: mocks.post } }));

const PREFETCH = '/api/identification/prefetch';
let stub: FetchStub;

beforeEach(() => {
  stub = fetchStub();
  stub.on('GET', '/api/system/page-cache', { path: '', file_size: 0, file_count: 0 });
  stub.on('GET', '/api/system/storage-io', { scheduler: [], libraries: [] });
});

// answerPrefetch 让预取接口在两条通道上给出同一个结果：成功时是响应体，失败时 fetch 断网、apiClient 拒绝。
function answerPrefetch(result: object | 'offline') {
  if (result === 'offline') {
    mocks.post.mockRejectedValue(new Error('offline'));
    stub.on('POST', PREFETCH, networkError());
  } else {
    mocks.post.mockResolvedValue({ data: result });
    stub.on('POST', PREFETCH, result as StubReply);
  }
}

// prefetchBodies 收齐两条通道上发出的预取请求体。
function prefetchBodies(): unknown[] {
  const viaClient = mocks.post.mock.calls.filter(([url]) => url === PREFETCH).map(([, body]) => body);
  return [...viaClient, ...stub.requests('POST', PREFETCH).map((req) => req.body)];
}

function setup() {
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider><SettingsMaintenancePage /></ToastProvider>
    </LocaleProvider>,
  );
}

async function startFromMaintenance() {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(messages['settings.maintenance.prefetch']) }));
  expect(screen.getByText(messages['settings.maintenance.prefetchConfirm'])).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: messages['modal.confirm'] }));
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('starts the evidence prefetch over every library and reports how many series it covers', async () => {
  answerPrefetch({ run_id: 9, series: 3 });
  setup();
  await startFromMaintenance();
  expect(await screen.findByText('Preparing evidence for 3 series in the background')).toBeTruthy();
  expect(prefetchBodies()).toEqual([{}]);
});

it('says so when no series needs evidence instead of claiming a run started', async () => {
  answerPrefetch({ series: 0 });
  setup();
  await startFromMaintenance();
  expect(await screen.findByText(messages['identification.prefetch.nothingPending'])).toBeTruthy();
});

it('reports a failed launch', async () => {
  answerPrefetch('offline');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  setup();
  await startFromMaintenance();
  expect(await screen.findByText(messages['identification.prefetch.failed'])).toBeTruthy();
});
