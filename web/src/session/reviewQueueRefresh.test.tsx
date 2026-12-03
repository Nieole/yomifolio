/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { PropsWithChildren, ReactElement } from 'react';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { ApplicationSessionProvider } from './ApplicationSessionProvider';
import AIGroupingReviews from '../pages/AIGroupingReviews';
import MetadataReviews from '../pages/MetadataReviews';
import { fetchStub } from '../test/fetchStub';
import { LayoutOutlet } from '../test/layoutOutlet';

class Source {
  static current: Source;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
function wrapper({ children }: PropsWithChildren) { return <MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider><AuthProvider><ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>; }
function push(frame: string) { act(() => Source.current.onmessage?.({ data: frame })); }
// eslint-disable-next-line no-restricted-syntax -- 断言「没有重取」时没有请求可等，等的就是发请求的那一轮宏任务。
async function settle() { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); }

// Frames of changes that leave the pending queues as they were: a library save or scan, a metadata
// supplement or undo, an applied grouping's collections alone.
const UNRELATED = ['refresh:{"areas":["catalog","stats"],"library_id":1}', 'refresh:{"library_id":1,"series_id":5}', 'refresh:{"areas":["collections"]}'];
const IDENTIFIED = 'refresh:{"areas":["catalog","reviews"],"library_id":1,"series_id":5}';
const LIBRARY_DELETED = 'refresh:{"areas":["catalog","stats","reviews"],"library_id":1}';

it.each<[string, string, () => ReactElement]>([
  ['metadata review inbox', '/api/metadata/reviews', () => <LayoutOutlet><MetadataReviews /></LayoutOutlet>],
  ['AI grouping inbox', '/api/ai-grouping/reviews', () => <LayoutOutlet><AIGroupingReviews /></LayoutOutlet>],
])('the %s refetches on refreshes that name the review queues and on no others', async (_inbox, path, Inbox) => {
  vi.stubGlobal('EventSource', Source);
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} });
  const stub = fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/auth/status', { authenticated: true, setup_required: false, user: { id: 1, role: 'admin' } })
    .on('GET', path, { items: [], total: 0, limit: 20, offset: 0 });
  render(<Inbox />, { wrapper });
  await waitFor(() => expect(stub.requests('GET', path).length).toBeGreaterThan(0));
  await settle();
  const loaded = stub.requests('GET', path).length;

  UNRELATED.forEach(push);
  await settle();
  expect(stub.requests('GET', path)).toHaveLength(loaded);

  push(IDENTIFIED);
  await waitFor(() => expect(stub.requests('GET', path)).toHaveLength(loaded + 1));
  push(LIBRARY_DELETED);
  await waitFor(() => expect(stub.requests('GET', path)).toHaveLength(loaded + 2));
});
