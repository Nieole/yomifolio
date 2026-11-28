/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fetchStub } from '../../../test/fetchStub';
import { ApplicationSessionProvider } from '../../../session/ApplicationSessionProvider';
import { EMPTY_ADVANCED_FILTERS } from './libraryFilterParams';
import { useLibrarySeries } from './useLibrarySeries';

const COMPLETED_FILTERS = { ...EMPTY_ADVANCED_FILTERS, readState: 'completed' };

class Source {
  static CLOSED = 2;
  readyState = 0;
  close() {}
}

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// 让请求、响应体的读取与随后的渲染都落定；只等一拍微任务不够 fetch 走完。
async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}

function Catalogue({ refresh = 0 }: { refresh?: number }) {
  const [selection, setSelection] = useState('');
  const view = useLibrarySeries({
    libId: 'reader-cache', page: 1, pageSize: 10, activeTag: null, activeAuthor: null,
    activeStatus: null, activeLetter: null, advanced: COMPLETED_FILTERS,
    sortByField: 'name', sortDir: 'asc', refreshTrigger: refresh, enabled: true,
  });
  return <><output>{view.allSeries.map(item => item.name).join(',')}</output><input aria-label="selection" value={selection} onChange={event => setSelection(event.target.value)} /></>;
}

it('does not reuse another reader response for the same catalogue query', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', Source);
  let name = 'reader one';
  fetchStub().on('GET', '/api/series/search', () => ({ items: [{ id: 1, name }], total: 1 }));
  const view = render(<ApplicationSessionProvider identity="one:regular" isAdmin={false}><Catalogue /></ApplicationSessionProvider>);
  await settle();
  expect(screen.getByText('reader one')).toBeTruthy();
  name = 'reader two';
  view.rerender(<ApplicationSessionProvider identity="two:regular" isAdmin={false}><Catalogue /></ApplicationSessionProvider>);
  await settle();
  expect(screen.getByText('reader two')).toBeTruthy();
});

it('refreshes completed-series facts within the dedup window while keeping selection', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', Source);
  let name = 'old completed series';
  const stub = fetchStub().on('GET', '/api/series/search', () => ({ items: [{ id: 1, name }], total: 1 }));
  const view = render(<ApplicationSessionProvider identity="refresh:regular" isAdmin={false}><Catalogue /></ApplicationSessionProvider>);
  await settle();
  fireEvent.change(screen.getByLabelText('selection'), { target: { value: 'keep selected' } });
  name = 'new completed series';
  view.rerender(<ApplicationSessionProvider identity="refresh:regular" isAdmin={false}><Catalogue refresh={1} /></ApplicationSessionProvider>);
  await settle();
  expect(screen.getByText('new completed series')).toBeTruthy();
  expect((screen.getByLabelText('selection') as HTMLInputElement).value).toBe('keep selected');
  expect(stub.calls.at(-1)?.query.get('readState')).toBe('completed');
});
