/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fetchStub, jsonResponse, networkError, type StubReply } from '../../test/fetchStub';
import { refusal } from '../../test/libraryFixtures';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { useTaskObservation } from './useTaskObservation';
import { useState } from 'react';
import type { RunSnapshot } from '../../api/generated';

class Source {
  static CLOSED = 2;
  static instances: Source[] = [];
  readyState = 0;
  closed = false;
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { Source.instances.push(this); }
  close() { this.closed = true; }
}
const run: RunSnapshot = { run_id: 9, task_id: 4, type: 'scan_library', scope: 'library', status: 'running', current: 1, total: 10 };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); Source.instances = []; });
function Probe() {
  const [query, setQuery] = useState('');
  const observation = useTaskObservation({ status: 'ALL', scope: 'ALL', type: 'ALL', scopeId: '', query }, 0);
  return <>
    <output data-testid="live">{JSON.stringify(observation.live)}</output>
    <output data-testid="history">{JSON.stringify(observation.history)}</output>
    <output data-testid="tasks">{JSON.stringify(observation.tasks)}</output>
    <button onClick={() => observation.toggleTask(4)}>expand</button>
    <button onClick={() => void observation.runTaskAction(run, 'pause')}>pause</button>
    <button onClick={() => setQuery('chosen')}>filter</button>
  </>;
}
function start(identity = '1:admin') {
  vi.stubGlobal('EventSource', Source);
  // 词条同步传入：异步加载语言包会把一次整棵重渲染塞进随后的等待。
  return render(<LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}><ToastProvider><ApplicationSessionProvider identity={identity} isAdmin><Probe /></ApplicationSessionProvider></ToastProvider></LocaleProvider>);
}
function push(frame: object) { act(() => Source.instances.at(-1)?.onmessage?.({ data: 'run_live:' + JSON.stringify(frame) })); }
function setup() {
  const stub = fetchStub();
  let status = 'running';
  stub.on('GET', '/api/system/tasks/live', { active: 6, queued: 3, slots: 9, paused: false, paused_all: false, runs: [run] });
  stub.on('GET', '/api/system/tasks/summary', [{ task_id: 4, type: 'scan_library', scope: 'library', disabled: false, fail_streak: 0, last_run: run }]);
  stub.on('GET', '/api/system/tasks', (req) => req.query.get('task_id') === '4' ? [{ ...run, status }] : []);
  // requests 按到达顺序列出「方法:路径?查询串」。
  const requests = () => stub.calls.map((req) => `${req.method.toLowerCase()}:${req.path}${req.url.search}`);
  return { stub, requests, complete() { status = 'completed'; } };
}
it('recovers expanded history and backend totals on gaps/reconnect while preserving filters', async () => {
  const { requests, complete } = setup();
  start();
  await waitFor(() => expect(screen.getByTestId('live').textContent).toContain('"active":6'));
  fireEvent.click(screen.getByText('filter'));
  await waitFor(() => expect(requests().some(url => url.includes('q=chosen'))).toBe(true));
  fireEvent.click(screen.getByText('expand'));
  await waitFor(() => expect(screen.getByTestId('history').textContent).toContain('"status":"running"'));
  act(() => Source.instances[0].onopen?.());
  push({ sequence: 11, prev: 0, run, live: { active: 7, queued: 4, slots: 11, paused: false, paused_all: false } });
  expect(screen.getByTestId('live').textContent).toContain('"active":7');
  const count = requests().length;
  push({ sequence: 100, prev: 11, run });
  expect(requests()).toHaveLength(count);
  complete();
  push({ sequence: 103, prev: 102 });
  await waitFor(() => expect(screen.getByTestId('history').textContent).toContain('"status":"completed"'));
  expect(requests().slice(count)).toContain('get:/api/system/tasks/summary?limit=50&q=chosen');
  expect(requests().slice(count)).toContain('get:/api/system/tasks?task_id=4&limit=20');
  const afterGap = requests().length;
  await act(async () => Source.instances[0].onopen?.());
  await waitFor(() => expect(requests().length).toBe(afterGap + 3));
  expect(Source.instances).toHaveLength(1);
});
it('does not issue follow-up requests when an old control completes after leaving its scope', async () => {
  const { stub } = setup();
  const finish = Promise.withResolvers<Response>();
  stub.on('POST', '/api/system/runs/9/pause', () => finish.promise);
  const view = start();
  await waitFor(() => expect(screen.getByTestId('live').textContent).toContain('"active":6'));
  fireEvent.click(screen.getByText('pause'));
  await waitFor(() => expect(stub.requests('POST', '/api/system/runs/9/pause')).toHaveLength(1));
  view.unmount();
  const count = stub.calls.length;
  await act(async () => finish.resolve(jsonResponse({})));
  expect(stub.calls).toHaveLength(count);
});
function ClearProbe() {
  const observation = useTaskObservation({ status: 'failed', scope: 'library', type: 'ALL', scopeId: ' 7 ', query: 'ignored' }, 0);
  return <>
    <button onClick={() => void observation.clearTasks('completed')}>clear completed</button>
    <button onClick={() => void observation.clearTasks(undefined, true)}>clear filtered</button>
  </>;
}
it('clears finished runs by status, or by the applied filters without the free-text query', async () => {
  const { stub } = setup();
  stub.on('DELETE', '/api/system/tasks', {});
  vi.stubGlobal('EventSource', Source);
  render(<LocaleProvider><ToastProvider><ApplicationSessionProvider identity="1:admin" isAdmin><ClearProbe /></ApplicationSessionProvider></ToastProvider></LocaleProvider>);
  fireEvent.click(await screen.findByText('clear completed'));
  await waitFor(() => expect(stub.requests('DELETE', '/api/system/tasks')).toHaveLength(1));
  fireEvent.click(screen.getByText('clear filtered'));
  await waitFor(() => expect(stub.requests('DELETE', '/api/system/tasks')).toHaveLength(2));
  expect(stub.requests('DELETE', '/api/system/tasks').map((req) => req.url.search)).toEqual(['?status=completed', '?status=failed&scope=library&scope_id=7']);
});

// 失败提示照 web/SPEC.md：服务端给了原因就只显示原因，拿不到响应时显示这项操作自己的失败文案。
const failures: Array<{ name: string; reply: StubReply; shown: string }> = [
  { name: 'the server reason', reply: jsonResponse(refusal('run_not_pausable', '这条运行已经结束'), { status: 409 }), shown: '这条运行已经结束' },
  { name: 'the action fallback', reply: networkError(), shown: zhCN['settings.maintenance.taskAction.pauseFailed'] },
];
it.each(failures)('a failed control shows $name', async ({ reply, shown }) => {
  const { stub } = setup();
  stub.on('POST', '/api/system/runs/9/pause', reply);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  start();
  await waitFor(() => expect(screen.getByTestId('live').textContent).toContain('"active":6'));

  fireEvent.click(screen.getByText('pause'));

  expect(await screen.findByText(shown)).toBeTruthy();
});

const loadFailures: Array<{ name: string; reply: StubReply; shown: string }> = [
  { name: 'the server reason', reply: jsonResponse(refusal('invalid_query', '筛选条件不认识'), { status: 400 }), shown: '筛选条件不认识' },
  { name: 'the load fallback', reply: networkError(), shown: zhCN['settings.maintenance.taskCenterLoadFailed'] },
];
it.each(loadFailures)('a failed task list read shows $name', async ({ reply, shown }) => {
  const { stub } = setup();
  stub.on('GET', '/api/system/tasks/summary', reply);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  start();

  expect(await screen.findByText(shown)).toBeTruthy();
});
