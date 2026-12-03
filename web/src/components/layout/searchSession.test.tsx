// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fetchStub, jsonResponse } from '../../test/fetchStub';
import { MemoryRouter } from 'react-router-dom';
import { useGlobalSearch } from './useGlobalSearch';

afterEach(() => { cleanup(); vi.useRealTimers(); });
it('distinguishes waiting/loading/error/empty and retries the same query without debounce', async () => {
  vi.useFakeTimers();
  const replies: { fail: () => void; empty: () => void }[] = [];
  fetchStub().on('GET', '/api/search', () => {
    const reply = Promise.withResolvers<Response>();
    replies.push({ fail: () => reply.reject(new TypeError('Failed to fetch')), empty: () => reply.resolve(jsonResponse({ hits: [] })) });
    return reply.promise;
  });
  const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });
  expect(result.current.searchStatus).toBe('idle');
  act(() => { result.current.setIsSearchModalOpen(true); result.current.setSearchQuery('comic'); });
  expect(result.current.searchStatus).toBe('debouncing');
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(result.current.searchStatus).toBe('loading');
  await act(async () => replies[0].fail());
  expect(result.current.searchStatus).toBe('error');
  await act(async () => result.current.retrySearch());
  expect(replies).toHaveLength(2);
  expect(result.current.searchStatus).toBe('loading');
  await act(async () => replies[1].empty());
  expect(result.current.searchStatus).toBe('success');
  expect(result.current.searchResults).toEqual([]);
});
