/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { fetchStub, hang, jsonResponse, responseHandled, type StubRequest } from '../../test/fetchStub';
import { ApplicationSessionProvider, useLibraryRefresh } from '../../session/ApplicationSessionProvider';
import { refusal } from '../../test/libraryFixtures';
import { useExternalLibrary } from './useExternalLibrary';
import type { PropsWithChildren } from 'react';
class Source {
  static CLOSED = 2;
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}
const SESSION_CREATE = /^\/api\/libraries\/\d+\/external-libraries\/session$/;
const SESSION_READ = /^\/api\/libraries\/\d+\/external-libraries\/session\/[^/]+$/;
const COVERAGE = /^\/api\/libraries\/\d+\/external-libraries\/session\/[^/]+\/series$/;
const TRANSFER = /^\/api\/libraries\/\d+\/external-libraries\/session\/[^/]+\/transfer$/;
const ids = [7];
const onError = vi.fn();
function wrapper({ children }: PropsWithChildren) { return <ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider>; }
function setup() {
  vi.stubGlobal('EventSource', Source);
  return renderHook(() => ({
    external: useExternalLibrary({ libId: '1', allSeriesIds: ids, onError }),
    refresh: useLibraryRefresh({ libraryId: '1' }),
  }), { wrapper });
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); onError.mockClear(); });

// stubReadySession 应答一个就绪的外部会话 s1：开扫描、传输与读会话都回它；覆盖结果与运行列表由用例给。
function stubReadySession(coverage: (req: StubRequest) => unknown, tasks: unknown[] = []) {
  const session = { session_id: 's1', library_id: 1, status: 'ready', external_path: '/device' };
  return fetchStub()
    .on('POST', SESSION_CREATE, { session, task_key: 'scan' })
    .on('POST', TRANSFER, { task_key: 'transfer' })
    .on('GET', SESSION_READ, session)
    .on('GET', COVERAGE, coverage)
    .on('GET', '/api/system/tasks', tasks);
}

it('keeps the transfer active through pause and resume, then refreshes committed coverage', async () => {
  let matched = 1;
  const stub = stubReadySession(() => [{ series_id: 7, external_match_count: matched, external_total_count: 2, external_sync_status: matched === 2 ? 'complete' : 'partial' }]);
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  await act(async () => view.result.current.external.startExternalTransfer([7], () => {}));
  await waitFor(() => expect(view.result.current.external.externalSeriesMap[7]?.external_match_count).toBe(1));
  expect(stub.requests('POST', SESSION_CREATE).map(req => [req.path, req.body])).toEqual([['/api/libraries/1/external-libraries/session', { external_path: '/device', ignore_extension: false }]]);
  expect(stub.requests('POST', TRANSFER).map(req => [req.path, req.body])).toEqual([['/api/libraries/1/external-libraries/session/s1/transfer', { series_ids: [7] }]]);
  const [coverage] = stub.requests('GET', COVERAGE);
  expect(coverage.query.get('ids')).toBe('7');
  expect(coverage.query.get('_ts')).toMatch(/^\d+$/);
  const push = async (sequence: number, status: string) => {
    await act(async () => Source.current.onmessage?.({ data: 'run_snapshot:' + JSON.stringify({ sequence, prev: sequence - 1, run: { type: 'transfer_external_library', scope_id: 1, status, labels: { session_id: 's1' } } }) }));
  };
  await push(1, 'paused');
  expect(view.result.current.external.externalTransferTaskKey).toBe('transfer');
  expect(view.result.current.external.externalSeriesMap[7]?.external_match_count).toBe(1);
  await push(2, 'running');
  expect(view.result.current.external.externalTransferTaskKey).toBe('transfer');
  matched = 2;
  await push(3, 'completed');
  await waitFor(() => expect(view.result.current.external.externalSeriesMap[7]?.external_match_count).toBe(2));
  expect(view.result.current.external.externalTransferTaskKey).toBeNull();
});

it.each([
  ['external_root_overlap', '请选择与所有已登记资料库均不重叠的目录，也不能包含资料库。'],
  ['external_root_unresolvable', '无法安全确认目录边界，请检查路径和访问权限。'],
] as const)('explains %s in the server\'s words without creating a session', async (code, message) => {
  fetchStub().on('POST', SESSION_CREATE, jsonResponse(refusal(code, message), { status: 409 }));
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => { await view.result.current.external.startExternalLibraryScan(); });
  expect(onError).toHaveBeenCalledWith(message);
  expect(view.result.current.external.externalSession).toBeNull();
});
it('explains a refused transfer in the server\'s words, and an unreachable server in its own', async () => {
  const stub = stubReadySession(() => []);
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  await waitFor(() => expect(view.result.current.external.externalSession?.status).toBe('ready'));

  stub.on('POST', TRANSFER, jsonResponse(refusal('external_session_not_found', '外部库会话已失效，请重新扫描外部库。'), { status: 404 }));
  await act(async () => view.result.current.external.startExternalTransfer([7], () => {}));
  expect(onError).toHaveBeenLastCalledWith('外部库会话已失效，请重新扫描外部库。');

  stub.on('POST', TRANSFER, () => Promise.reject(new TypeError('Failed to fetch')));
  await act(async () => view.result.current.external.startExternalTransfer([7], () => {}));
  expect(onError).toHaveBeenLastCalledWith('home.external.transferFailed');
  expect(view.result.current.external.externalTransferTaskKey).toBeNull();
});
// 清掉会话时还在飞的开扫描、读会话、读覆盖与开传输，答复一律作废，一样也不落地。
it('discards a scan start that answers after the session is cleared, and keeps device input', async () => {
  const create = Promise.withResolvers<Response>();
  fetchStub().on('POST', SESSION_CREATE, () => create.promise);
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device/input'));
  let start!: Promise<void>;
  act(() => { start = view.result.current.external.startExternalLibraryScan(); });
  act(() => view.result.current.external.clearExternalSession());
  await act(async () => { create.resolve(jsonResponse({ session: { session_id: 'old', library_id: 1, status: 'scanning' }, task_key: 'old' })); await start; });
  expect(view.result.current.external.externalSession).toBeNull();
  expect(view.result.current.external.externalScanTaskKey).toBeNull();
  expect(view.result.current.external.startingExternalScan).toBe(false);
  expect(view.result.current.external.externalPath).toBe('/device/input');
  expect(onError).not.toHaveBeenCalled();
});

it('drops a session read that answers after the session is cleared', async () => {
  const stub = fetchStub().on('POST', SESSION_CREATE, { session: { session_id: 's1', library_id: 1, status: 'scanning' }, task_key: 'scan' });
  const view = setup();
  act(() => Source.current.onopen?.());
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  const read = Promise.withResolvers<Response>();
  stub.on('GET', SESSION_READ, () => read.promise);
  // 重连之后补读当前会话。
  act(() => Source.current.onopen?.());
  await waitFor(() => expect(stub.requests('GET', SESSION_READ)).toHaveLength(1));
  act(() => view.result.current.external.clearExternalSession());
  const [late] = stub.requests('GET', SESSION_READ);
  await act(async () => { read.resolve(jsonResponse({ session_id: 's1', library_id: 1, status: 'ready', external_path: '/device' })); await responseHandled(late); });
  expect(view.result.current.external.externalSession).toBeNull();
});

it('does not apply a cleared session\'s coverage over a newly opened session', async () => {
  const oldCoverage = Promise.withResolvers<Response>();
  let opened = 0;
  const stub = fetchStub()
    .on('POST', SESSION_CREATE, () => { opened += 1; return { session: { session_id: `s${opened}`, library_id: 1, status: 'ready' }, task_key: 'scan' }; })
    .on('GET', COVERAGE, req => req.path.includes('/s1/')
      ? oldCoverage.promise
      : [{ series_id: 7, external_match_count: 2, external_total_count: 4, external_sync_status: 'partial' }]);
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  await waitFor(() => expect(stub.requests('GET', COVERAGE)).toHaveLength(1));
  act(() => view.result.current.external.clearExternalSession());
  await act(async () => view.result.current.external.startExternalLibraryScan());
  await waitFor(() => expect(view.result.current.external.externalSeriesMap[7]?.external_match_count).toBe(2));
  const [late] = stub.requests('GET', COVERAGE);
  await act(async () => {
    oldCoverage.resolve(jsonResponse([{ series_id: 7, external_match_count: 1, external_total_count: 4, external_sync_status: 'partial' }]));
    await responseHandled(late);
  });
  expect(view.result.current.external.externalSession?.session_id).toBe('s2');
  expect(view.result.current.external.externalSeriesMap[7]?.external_match_count).toBe(2);
});

it('drops a transfer start that answers after the session is cleared', async () => {
  const transfer = Promise.withResolvers<Response>();
  stubReadySession(() => []).on('POST', TRANSFER, () => transfer.promise);
  const queued = vi.fn();
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  let starting!: Promise<void>;
  act(() => { starting = view.result.current.external.startExternalTransfer([7], queued); });
  act(() => view.result.current.external.clearExternalSession());
  await act(async () => { transfer.resolve(jsonResponse({ task_key: 'transfer' })); await starting; });
  expect(queued).not.toHaveBeenCalled();
  expect(view.result.current.external.externalTransferTaskKey).toBeNull();
  expect(view.result.current.external.startingTransfer).toBe(false);
  expect(onError).not.toHaveBeenCalled();
});

it('voids a coverage lookup for the selection that answers after the session is cleared', async () => {
  const lookup = Promise.withResolvers<Response>();
  const stub = stubReadySession(req => req.query.get('ids') === '7' ? [] : lookup.promise);
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  let looked!: ReturnType<typeof view.result.current.external.queryExternalSeriesStatus>;
  act(() => { looked = view.result.current.external.queryExternalSeriesStatus([8, 9]); });
  await waitFor(() => expect(stub.requests('GET', COVERAGE).some(req => req.query.get('ids') === '8,9')).toBe(true));
  act(() => view.result.current.external.clearExternalSession());
  lookup.resolve(jsonResponse([{ series_id: 8, external_match_count: 1, external_total_count: 1, external_sync_status: 'complete' }]));
  await expect(looked).resolves.toEqual({ status: 'void' });
});

it.each(['cancelled', 'failed'])('uses the session to refresh coverage and catalog after partial transfer %s', async status => {
  const stub = stubReadySession(() => [{ series_id: 7, external_match_count: 4, external_total_count: 4, external_sync_status: 'complete' }]);
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  await act(async () => view.result.current.external.startExternalTransfer([7], () => {}));
  const before = stub.calls.length;
  await act(async () => Source.current.onmessage?.({ data: 'run_snapshot:' + JSON.stringify({ sequence: 1, prev: 0, run: { type: 'transfer_external_library', status, labels: { session_id: 's1' }, message_params: { added: '1', committed_book_ids: '21' } } }) }));
  expect(stub.calls.slice(before).some(req => req.path.endsWith('/s1'))).toBe(true);
  expect(view.result.current.refresh).toBe(1);
  expect(view.result.current.external.externalTransferTaskKey).toBeNull();
  expect(view.result.current.external.externalSeriesMap[7]?.external_sync_status).toBe('complete');
});

it('refetches ready-session coverage once when the catalog refreshes', async () => {
  let matched = 1;
  const stub = stubReadySession(() => [{ series_id: 7, external_match_count: matched, external_total_count: 2, external_sync_status: 'partial' }]);
  const view = setup();
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  await waitFor(() => expect(view.result.current.external.externalSeriesMap[7]?.external_match_count).toBe(1));
  const before = stub.requests('GET', COVERAGE).length;
  matched = 2;
  await act(async () => Source.current.onmessage?.({ data: 'refresh:{}' }));
  await waitFor(() => expect(view.result.current.external.externalSeriesMap[7]?.external_match_count).toBe(2));
  expect(stub.requests('GET', COVERAGE).length - before).toBe(1);
});

it('recovers a missed transfer terminal after reconnect without a snapshot DOM bridge', async () => {
  const stub = stubReadySession(() => [], [{ run_id: 8, task_id: 3, scope_id: 1, type: 'transfer_external_library', status: 'failed', labels: { session_id: 's1' } }]);
  const view = setup();
  act(() => Source.current.onopen?.());
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  await act(async () => view.result.current.external.startExternalTransfer([7], () => {}));
  const before = stub.calls.length;
  await act(async () => Source.current.onopen?.());
  expect(view.result.current.external.externalTransferTaskKey).toBeNull();
  // 重连本身全量失效一次，补拉到的传输终态再失效这个库一次。
  expect(view.result.current.refresh).toBe(2);
  expect(stub.calls.slice(before).filter(req => req.path.endsWith('/s1'))).toHaveLength(1);
  const [tasks] = stub.requests('GET', '/api/system/tasks');
  expect(Object.fromEntries(tasks.query)).toEqual({ type: 'transfer_external_library', scope: 'library', scope_id: '1', limit: '20' });
});

it('aborts the transfer-run recovery still in flight when the session is cleared', async () => {
  const stub = stubReadySession(() => []).on('GET', '/api/system/tasks', hang());
  const view = setup();
  act(() => Source.current.onopen?.());
  act(() => view.result.current.external.setExternalPath('/device'));
  await act(async () => view.result.current.external.startExternalLibraryScan());
  await act(async () => view.result.current.external.startExternalTransfer([7], () => {}));
  await act(async () => Source.current.onopen?.());
  await waitFor(() => expect(stub.requests('GET', '/api/system/tasks')).toHaveLength(1));

  act(() => view.result.current.external.clearExternalSession());

  expect(stub.requests('GET', '/api/system/tasks')[0].signal?.aborted).toBe(true);
});

it('browses device directories by path and forgets the session when cleared, without asking the server', async () => {
  const stub = stubReadySession(() => [])
    .on('GET', '/api/browse-dirs', req => ({ current: req.query.get('path') ?? '/', parent: '/', dirs: [], drives: [] }));
  const view = setup();
  act(() => view.result.current.external.openExternalDirectoryBrowser());
  await waitFor(() => expect(view.result.current.external.externalBrowseCurrent).toBe('/'));
  act(() => view.result.current.external.navigateExternalDirectoryBrowser('/media/My Device'));
  await waitFor(() => expect(view.result.current.external.externalBrowseCurrent).toBe('/media/My Device'));
  // 空路径与不给路径一样，不带 path。
  act(() => view.result.current.external.navigateExternalDirectoryBrowser(''));
  await waitFor(() => expect(view.result.current.external.externalBrowseCurrent).toBe('/'));
  expect(stub.requests('GET', '/api/browse-dirs').map(req => req.query.get('path'))).toEqual([null, '/media/My Device', null]);

  act(() => view.result.current.external.chooseCurrentExternalDirectory());
  await act(async () => view.result.current.external.startExternalLibraryScan());
  expect(view.result.current.external.externalSession?.session_id).toBe('s1');
  await act(async () => view.result.current.external.clearExternalSession());
  expect(view.result.current.external.externalSession).toBeNull();
  // 服务端没有删除会话的路由，会话到期自己消失。
  expect(stub.calls.filter(req => req.method === 'DELETE')).toEqual([]);
});
