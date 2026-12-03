/** @vitest-environment jsdom */
/**
 * 守资料库菜单那条入口：给了资料库就只预取它，请求体里带的是这个资料库；菜单关掉之后才回来的结果不再提示。
 */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages } from '../../i18n/locales/en-US';
import { fetchStub, jsonResponse } from '../../test/fetchStub';
import { useEvidencePrefetch } from './useEvidencePrefetch';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const wrapper = ({ children }: { children: ReactNode }) => (
  <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><ToastProvider>{children}</ToastProvider></LocaleProvider>
);

it('prefetches only the library it is given', async () => {
  const stub = fetchStub().on('POST', '/api/identification/prefetch', jsonResponse({ run_id: 4, series: 12 }, { status: 202 }));
  const { result } = renderHook(() => useEvidencePrefetch(), { wrapper });
  await act(async () => { await result.current(7); });
  expect(stub.requests('POST', '/api/identification/prefetch').map((req) => req.body)).toEqual([{ library_id: 7 }]);
  expect(screen.getByText(messages['identification.prefetch.started'].replace('{{series}}', '12'))).toBeTruthy();
});

it('covers every library when none is given, and says why the server refused the prefetch', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const refusal = { code: 'library_unavailable', error: 'The library is temporarily unavailable. Try again shortly.' };
  const stub = fetchStub().on('POST', '/api/identification/prefetch', jsonResponse(refusal, { status: 503 }));
  const { result } = renderHook(() => useEvidencePrefetch(), { wrapper });
  await act(async () => { await result.current(); });
  expect(stub.requests('POST', '/api/identification/prefetch').map((req) => req.body)).toEqual([{}]);
  expect(screen.getByText(refusal.error)).toBeTruthy();
});

it('reports an unexpected failure in its own words instead of claiming the prefetch started', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fetchStub().on('POST', '/api/identification/prefetch', jsonResponse({ code: 'internal' }, { status: 500 }));
  const { result } = renderHook(() => useEvidencePrefetch(), { wrapper });
  await act(async () => { await result.current(7); });
  expect(screen.getByText(messages['identification.prefetch.failed'])).toBeTruthy();
});

it('stays quiet about a prefetch that answers after its menu is gone', async () => {
  const launch = Promise.withResolvers<Response>();
  const stub = fetchStub().on('POST', '/api/identification/prefetch', () => launch.promise);
  let open = true;
  const toggled = ({ children }: { children: ReactNode }) => wrapper({ children: open ? children : null });
  const { result, rerender } = renderHook(() => useEvidencePrefetch(), { wrapper: toggled });
  let pending!: Promise<void>;
  act(() => { pending = result.current(7); });
  await vi.waitFor(() => expect(stub.requests('POST', '/api/identification/prefetch')).toHaveLength(1));

  open = false;
  rerender();
  await act(async () => { launch.resolve(jsonResponse({ run_id: 4, series: 12 })); await pending; });

  expect(screen.queryByText(messages['identification.prefetch.started'].replace('{{series}}', '12'))).toBeNull();
});
