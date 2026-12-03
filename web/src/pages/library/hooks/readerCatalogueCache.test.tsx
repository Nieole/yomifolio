/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fetchStub } from '../../../test/fetchStub';
import { seriesListItem, seriesPage } from '../../../test/fixtures';
import { ApplicationSessionProvider } from '../../../session/ApplicationSessionProvider';
import { useLibraryBrowseQuery } from './useLibraryBrowseQuery';

// 已读完的系列目录：读者各自的阅读状态决定谁在里面。
const COMPLETED_CATALOGUE = '/library/reader-cache?read=completed&size=10';

class Source {
  static CLOSED = 2;
  static current: Source;
  readyState = 0;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// 让请求、响应体的读取与随后的渲染都落定；只等一拍微任务不够 fetch 走完。
async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}

function Session({ identity, children }: { identity: string; children: ReactNode }) {
  return <MemoryRouter initialEntries={[COMPLETED_CATALOGUE]}><ApplicationSessionProvider identity={identity} isAdmin={false}>{children}</ApplicationSessionProvider></MemoryRouter>;
}

function Catalogue() {
  const [selection, setSelection] = useState('');
  const view = useLibraryBrowseQuery({ libId: 'reader-cache', canFilterIdentification: false }).result;
  return <><output>{view.allSeries.map(item => item.name).join(',')}</output><input aria-label="selection" value={selection} onChange={event => setSelection(event.target.value)} /></>;
}

it('does not reuse another reader response for the same catalogue query', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', Source);
  let name = 'reader one';
  fetchStub().on('GET', '/api/series/search', () => seriesPage([seriesListItem(1, { name })]));
  const view = render(<Session identity="one:regular"><Catalogue /></Session>);
  await settle();
  expect(screen.getByText('reader one')).toBeTruthy();
  name = 'reader two';
  view.rerender(<Session identity="two:regular"><Catalogue /></Session>);
  await settle();
  expect(screen.getByText('reader two')).toBeTruthy();
});

it('refreshes completed-series facts within the dedup window while keeping selection', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', Source);
  let name = 'old completed series';
  const stub = fetchStub().on('GET', '/api/series/search', () => seriesPage([seriesListItem(1, { name })]));
  render(<Session identity="refresh:regular"><Catalogue /></Session>);
  await settle();
  fireEvent.change(screen.getByLabelText('selection'), { target: { value: 'keep selected' } });
  name = 'new completed series';
  act(() => Source.current.onmessage?.({ data: 'refresh:{}' }));
  await settle();
  expect(screen.getByText('new completed series')).toBeTruthy();
  expect((screen.getByLabelText('selection') as HTMLInputElement).value).toBe('keep selected');
  expect(stub.calls.at(-1)?.query.get('readState')).toBe('completed');
});
