// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { fetchStub, type FetchStub } from '../../test/fetchStub';
import { useReaderReadingTime } from './useReaderReadingTime';
const READING_TIME = /^\/api\/books\/\d+\/reading-time$/;
let stub: FetchStub;
const reports = () => stub.requests('POST', READING_TIME).map((req) => [req.path, req.body]);
const lastSeconds = () => (reports().at(-1)?.[1] as { seconds: number }).seconds;
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
function visibility(value: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value });
  act(() => document.dispatchEvent(new Event('visibilitychange')));
}
beforeEach(() => {
  vi.useFakeTimers();
  stub = fetchStub().on('POST', READING_TIME, { status: 'ok' });
  visibility('visible');
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: vi.fn(() => true) });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('reports only active visible reading and resumes after reader input', () => {
  renderHook(() => useReaderReadingTime({ bookId: '1' }));
  advance(30_000);
  expect(reports()).toEqual([['/api/books/1/reading-time', { seconds: 29 }]]);
  visibility('hidden');
  advance(120_000);
  expect(reports()).toHaveLength(1);
  visibility('visible');
  advance(30_000);
  expect(reports()).toHaveLength(1);
  act(() => window.dispatchEvent(new Event('keydown')));
  advance(30_000);
  expect(reports()).toHaveLength(2);
  expect(reports()[1][0]).toBe('/api/books/1/reading-time');
  expect(lastSeconds()).toBeGreaterThanOrEqual(29);
});

it('stops counting idle time until reader activity resumes', () => {
  renderHook(() => useReaderReadingTime({ bookId: '1' }));
  advance(120_000);
  expect(reports().map(([, body]) => body)).toEqual([{ seconds: 29 }, { seconds: 30 }, { seconds: 30 }]);
  act(() => window.dispatchEvent(new Event('wheel')));
  advance(30_000);
  expect(reports()).toHaveLength(4);
  expect(reports()[3][0]).toBe('/api/books/1/reading-time');
  expect(lastSeconds()).toBeGreaterThanOrEqual(29);
});

it('settles the old book on switch and never restores a lost acknowledgement into the new book', async () => {
  const oldReport = Promise.withResolvers<Response>();
  stub.on('POST', '/api/books/1/reading-time', () => oldReport.promise);
  const { rerender, unmount } = renderHook(({ bookId }) => useReaderReadingTime({ bookId }), { initialProps: { bookId: '1' } });
  advance(10_000);
  rerender({ bookId: '2' });
  expect(reports()).toEqual([['/api/books/1/reading-time', { seconds: 10 }]]);
  await act(async () => { oldReport.reject(new TypeError('lost acknowledgement')); });
  advance(7_000);
  unmount();
  expect(reports()).toEqual([
    ['/api/books/1/reading-time', { seconds: 10 }], ['/api/books/2/reading-time', { seconds: 7 }],
  ]);
  advance(60_000);
  expect(reports()).toHaveLength(2);
});

it('flushes once through beacon on hide and page exit without resending on unmount', async () => {
  const { unmount } = renderHook(() => useReaderReadingTime({ bookId: '3' }));
  advance(10_000);
  visibility('hidden');
  act(() => window.dispatchEvent(new Event('pagehide')));
  unmount();
  expect(navigator.sendBeacon).toHaveBeenCalledTimes(1);
  expect(navigator.sendBeacon).toHaveBeenCalledWith('/api/books/3/reading-time', expect.any(Blob));
  const beacon = vi.mocked(navigator.sendBeacon).mock.calls[0][1] as Blob;
  expect(beacon.type).toBe('application/json');
  expect(JSON.parse(await beacon.text())).toEqual({ seconds: 10 });
  expect(stub.calls).toHaveLength(0);
});

it('disables time reporting and ignores subthreshold reading', () => {
  const { rerender, unmount } = renderHook(({ enabled }) => useReaderReadingTime({ bookId: '1', enabled }), { initialProps: { enabled: false } });
  advance(60_000);
  expect(stub.calls).toHaveLength(0);
  rerender({ enabled: true });
  advance(4000);
  unmount();
  expect(stub.calls).toHaveLength(0);
});

it('discards the prior reader seconds when the application identity changes', () => {
  vi.stubGlobal('EventSource', class { close() {} });
  function Reader() { useReaderReadingTime({ bookId: '1' }); return null; }
  const reader = render(<ApplicationSessionProvider identity="1:regular" isAdmin={false}><Reader /></ApplicationSessionProvider>);
  advance(10_000);
  reader.rerender(<ApplicationSessionProvider identity="2:regular" isAdmin={false}><Reader /></ApplicationSessionProvider>);
  expect(stub.calls).toHaveLength(0);
  advance(7_000);
  reader.unmount();
  expect(stub.calls).toHaveLength(0);
});
