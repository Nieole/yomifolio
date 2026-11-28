/**
 * @vitest-environment jsdom
 *
 * 守「fetch 请求带的是界面语言」：后端按 X-App-Locale（其次 Accept-Language）选 `{ error }` 文案的语言。没跟上界面语言时，
 * 界面选了中文、浏览器是英文的用户会看到英文报错。
 */

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, expect, it } from 'vitest';

import { localeHeaders, setRequestLocale } from '../api/http';
import { fetchStub } from '../test/fetchStub';
import { LocaleProvider, useI18n } from './LocaleProvider';
import { messages as enUS } from './locales/en-US';
import { messages as zhCN } from './locales/zh-CN';

afterEach(() => {
  cleanup();
  setRequestLocale('');
});

function Probe() {
  const { locale, setLocale } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <button type="button" onClick={() => { void fetch('/api/series', { headers: localeHeaders() }); }}>load</button>
      <button type="button" onClick={() => setLocale('zh-CN')}>to-zh</button>
    </div>
  );
}

it('sends the app locale, and follows a locale switch', async () => {
  const stub = fetchStub();
  stub.on('GET', '/api/series', { items: [] });
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={enUS} fallbackMessages={zhCN}>
      <Probe />
    </LocaleProvider>,
  );

  act(() => screen.getByText('load').click());
  act(() => screen.getByText('to-zh').click());
  await waitFor(() => expect(screen.getByTestId('locale').textContent).toBe('zh-CN'));
  act(() => screen.getByText('load').click());

  await waitFor(() => expect(stub.requests('GET', '/api/series')).toHaveLength(2));
  expect(stub.requests('GET', '/api/series').map((req) => req.headers.get('X-App-Locale'))).toEqual(['en-US', 'zh-CN']);
  expect(stub.requests('GET', '/api/series').map((req) => req.headers.get('Accept-Language'))).toEqual(['en-US', 'zh-CN']);
});

// 子组件的 effect 先于 LocaleProvider 的 effect 跑：挂载时取数、随语言重新取数的请求，都得已经带上新语言。
function RefetchOnLocale() {
  const { locale, setLocale } = useI18n();
  useEffect(() => {
    void fetch('/api/series', { headers: localeHeaders() });
  }, [locale]);
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <button type="button" onClick={() => setLocale('zh-CN')}>to-zh</button>
    </div>
  );
}

it('requests fired by effects on mount and on a locale switch already carry the new locale', async () => {
  const stub = fetchStub();
  stub.on('GET', '/api/series', { items: [] });
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={enUS} fallbackMessages={zhCN}>
      <RefetchOnLocale />
    </LocaleProvider>,
  );

  act(() => screen.getByText('to-zh').click());

  await waitFor(() => expect(stub.requests('GET', '/api/series')).toHaveLength(2));
  expect(stub.requests('GET', '/api/series').map((req) => req.headers.get('X-App-Locale'))).toEqual(['en-US', 'zh-CN']);
});
