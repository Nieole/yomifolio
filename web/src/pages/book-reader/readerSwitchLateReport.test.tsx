/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useReaderOffline } from '../../features/offline/useReaderOffline';
import { fetchStub } from '../../test/fetchStub';
import { useReaderProgressIndicator } from './useReaderProgressIndicator';
import { getQueuedOfflineProgress } from '../../features/offline/offlineReader';
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });
it('queues a late failed report for its original book without polluting the new book UI', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const report = Promise.withResolvers<Response>();
  const stub = fetchStub().on('POST', '/api/books/A/progress', () => report.promise);
  const view = renderHook(({ id }: { id: string }) => {
    const offline = useReaderOffline({ bookId: id, bookTitle: id, pages: [], imageFilter: 'none', autoCrop: false, readerImageFormat: 'original', readerImageQuality: 80, getImageUrlForBook: () => '', t: key => key });
    const progress = useReaderProgressIndicator({ bookId: id, pagesBookIdRef: { current: id }, loading: false, isOnline: true, offlineQueuedPage: offline.offlineQueuedPage, queueOfflineReaderProgress: offline.queueProgress });
    return { offline, progress };
  }, { initialProps: { id: 'A' } });
  act(() => view.result.current.progress.updateProgress(17));
  await waitFor(() => expect(stub.requests('POST', '/api/books/A/progress')).toHaveLength(1));
  view.rerender({ id: 'B' });
  await act(async () => report.reject(new TypeError('Failed to fetch')));
  expect(getQueuedOfflineProgress('A')?.page).toBe(17);
  expect(getQueuedOfflineProgress('B')).toBeNull();
  expect(view.result.current.offline.offlineQueuedPage).toBeNull();
  expect(view.result.current.progress.status).toBe('idle');
});
