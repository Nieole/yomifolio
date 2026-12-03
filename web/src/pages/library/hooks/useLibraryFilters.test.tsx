/**
 * @vitest-environment jsdom
 *
 * 守资料库筛选在 URL 与本地存档之间的取舍：URL 带任意一个筛选键就整体以它为准，否则读存档；
 * 写回只写非默认值，不动别的键。破了的话，分享出去的链接会混进打开者本地的旧筛选，
 * 或者地址栏里堆满默认值。
 */

import type { ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_PAGE_SIZE } from '../types';
import { useLibraryFilters } from './useLibraryFilters';

function useLibraryRoute() {
  const { libId } = useParams<{ libId: string }>();
  const filters = useLibraryFilters({ libId });
  return { filters, search: useLocation().search };
}

function renderLibrary(entry: string) {
  return renderHook(useLibraryRoute, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/library/:libId" element={<>{children}</>} />
        </Routes>
      </MemoryRouter>
    ),
  });
}

function storeSettings(libId: number, settings: object) {
  window.localStorage.setItem(`library:${libId}:settings`, JSON.stringify(settings));
}

// vitest 没开 globals，testing-library 的自动清理不会生效。
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

beforeEach(() => {
  window.localStorage.clear();
});

describe('资料库筛选的 URL 与本地存档', () => {
  it('URL 带一个筛选键时整体以 URL 为准，不拼本地存档', async () => {
    storeSettings(1, { activeTag: 'stored', activeAuthor: 'stored', sortByField: 'updated', page: 4 });

    const { result } = renderLibrary('/library/1?author=url');
    await waitFor(() => expect(result.current.filters.settingsReady).toBe(true));

    expect(result.current.filters.activeAuthor).toBe('url');
    expect(result.current.filters.activeTag).toBeNull();
    expect(result.current.filters.sortByField).toBe('name');
    expect(result.current.filters.page).toBe(1);
  });

  it('URL 没有筛选键时读本地存档，并只把非默认值写回 URL', async () => {
    storeSettings(2, { activeTag: 'stored', sortByField: 'name', sortDir: 'asc', pageSize: DEFAULT_PAGE_SIZE, page: 4 });

    const { result } = renderLibrary('/library/2?from=search');

    await waitFor(() => expect(result.current.search).toBe('?from=search&tag=stored&page=4'));
  });

  it('重置后 URL 上的筛选键全部去掉，别的键留着', async () => {
    const { result } = renderLibrary('/library/3?from=search&tag=a&sort=updated&dir=desc&page=3');
    await waitFor(() => expect(result.current.filters.settingsReady).toBe(true));

    act(() => result.current.filters.resetAll());

    await waitFor(() => expect(result.current.search).toBe('?from=search'));
  });
});
