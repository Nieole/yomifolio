// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fetchStub, jsonResponse, networkError, timeoutError, type StubReply } from '../../test/fetchStub';
import { useReaderProgressIndicator } from './useReaderProgressIndicator';

const PROGRESS = '/api/books/7/progress';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function renderIndicator(reply: StubReply, isOnline = true) {
  const stub = fetchStub().on('POST', PROGRESS, reply);
  const queue = vi.fn();
  const view = renderHook(() => useReaderProgressIndicator({ bookId: '7', pagesBookIdRef: { current: '7' }, loading: false, isOnline, offlineQueuedPage: null, queueOfflineReaderProgress: queue }));
  return { stub, queue, view };
}

it.each(['online', 'offline', 'network-failure'] as const)('keeps the real reading date at the local day boundary through %s', async (transport) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-26T23:59:59.999+08:00'));
  if (transport === 'network-failure') vi.spyOn(console, 'error').mockImplementation(() => {});
  const { stub, queue, view } = renderIndicator(transport === 'network-failure' ? networkError() : { status: 'ok' }, transport !== 'offline');
  await act(async () => { view.result.current.updateProgress(5); });
  await act(async () => { view.result.current.updateProgress(6); });
  if (transport !== 'offline') {
    expect(stub.requests('POST', PROGRESS).map((req) => req.body)).toEqual([
      { page: 5, updated_at: '2026-10-26T15:59:59.999Z' },
      { page: 6, updated_at: '2026-10-26T15:59:59.999Z' },
    ]);
  } else {
    expect(stub.calls).toHaveLength(0);
  }
  if (transport !== 'online') {
    expect(queue.mock.calls).toEqual([[5, '2026-10-26T15:59:59.999Z'], [6, '2026-10-26T15:59:59.999Z']]);
  }
});

it('preserves the reading fact timestamp when a network failure queues a retry', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { stub, queue, view } = renderIndicator(networkError());
  await act(async () => { view.result.current.updateProgress(5); });
  const [req] = stub.requests('POST', PROGRESS);
  const body = req.body as { page: number; updated_at: string };
  expect(body.updated_at).toEqual(expect.any(String));
  expect(queue).toHaveBeenCalledWith(5, body.updated_at);
  expect(view.result.current.status).toBe('offline-queued');
});

it('treats a timed-out report as a network failure and queues it offline', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { queue, view } = renderIndicator(timeoutError());
  await act(async () => { view.result.current.updateProgress(5); });
  expect(queue).toHaveBeenCalledWith(5, expect.any(String));
  expect(view.result.current.status).toBe('offline-queued');
});

it('does not queue a report the server answered with an error', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { queue, view } = renderIndicator(jsonResponse({ error: 'boom' }, { status: 500 }));
  await act(async () => { view.result.current.updateProgress(5); });
  expect(queue).not.toHaveBeenCalled();
  expect(view.result.current.status).toBe('idle');
});

it('reports a later same-page reading as a distinct fact', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-26T10:00:00+08:00'));
  const { stub, view } = renderIndicator({ status: 'ok' });
  await act(async () => { view.result.current.updateProgress(5); });
  vi.setSystemTime(new Date('2026-10-26T10:00:01+08:00'));
  await act(async () => { view.result.current.updateProgress(5); });
  expect(stub.requests('POST', PROGRESS).map((req) => req.body)).toEqual([
    { page: 5, updated_at: '2026-10-26T02:00:00.000Z' },
    { page: 5, updated_at: '2026-10-26T02:00:01.000Z' },
  ]);
  expect(view.result.current.status).toBe('synced');
});
