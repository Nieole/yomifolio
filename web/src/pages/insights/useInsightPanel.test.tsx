/**
 * @vitest-environment jsdom
 *
 * 守洞察面板的取数：换了查询就放下上一份；统计区的刷新静默重取、期间照旧显示旧数字，别的区域的刷新不碰它；
 * 关掉的面板不落迟到的结果。
 */

import type { PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { ApplicationSessionProvider, useLibraryInvalidation } from '../../session/ApplicationSessionProvider';
import { fetchStub, hang, responseHandled } from '../../test/fetchStub';
import { useInsightPanel } from './useInsightPanel';

class Source {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

function SessionWrapper({ children }: PropsWithChildren) {
  return <ApplicationSessionProvider identity="1:regular" isAdmin={false}>{children}</ApplicationSessionProvider>;
}

function renderPanel(initial: { url: string; enabled?: boolean }) {
  vi.stubGlobal('EventSource', Source);
  return renderHook(
    ({ url, enabled }: { url: string; enabled?: boolean }) => ({
      panel: useInsightPanel<{ pages: number }>(url, { refresh: { area: 'stats' }, enabled }),
      invalidate: useLibraryInvalidation(),
    }),
    { wrapper: SessionWrapper, initialProps: initial },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useInsightPanel', () => {
  it('abandons the previous period once the query changes', async () => {
    const stub = fetchStub()
      .on('GET', '/api/stats/period', (req) => (req.query.get('year') === '2025' ? hang()() : { pages: 12 }));
    const view = renderPanel({ url: '/api/stats/period?year=2025' });
    await waitFor(() => expect(stub.requests('GET', '/api/stats/period')).toHaveLength(1));

    view.rerender({ url: '/api/stats/period?year=2026' });

    expect(stub.requests('GET', '/api/stats/period')[0].signal?.aborted).toBe(true);
    await waitFor(() => expect(view.result.current.panel.data).toEqual({ pages: 12 }));
  });

  it('rereads on a stats refresh while still showing the last figures, and ignores other areas', async () => {
    let pages = 3;
    const stub = fetchStub().on('GET', '/api/stats/streak', () => ({ pages }));
    const view = renderPanel({ url: '/api/stats/streak' });
    await waitFor(() => expect(view.result.current.panel.data).toEqual({ pages: 3 }));

    act(() => view.result.current.invalidate({ areas: ['collections'] }));
    expect(stub.requests('GET', '/api/stats/streak')).toHaveLength(1);

    pages = 4;
    act(() => view.result.current.invalidate({ areas: ['stats'] }));
    expect(view.result.current.panel).toMatchObject({ data: { pages: 3 }, pending: true });
    await waitFor(() => expect(view.result.current.panel.data).toEqual({ pages: 4 }));
    expect(stub.requests('GET', '/api/stats/streak')).toHaveLength(2);
  });

  it('drops a late answer once the panel is switched off', async () => {
    const gate = Promise.withResolvers<{ total: number }>();
    const stub = fetchStub().on('GET', '/api/reviews/inbox/summary', () => gate.promise);
    const view = renderPanel({ url: '/api/reviews/inbox/summary', enabled: true });
    await waitFor(() => expect(stub.requests('GET', '/api/reviews/inbox/summary')).toHaveLength(1));
    const [late] = stub.requests('GET', '/api/reviews/inbox/summary');

    view.rerender({ url: '/api/reviews/inbox/summary', enabled: false });
    await act(async () => { gate.resolve({ total: 9 }); await responseHandled(late); });

    expect(late.signal?.aborted).toBe(true);
    expect(view.result.current.panel.data).toBeUndefined();
  });
});
