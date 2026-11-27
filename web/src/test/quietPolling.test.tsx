// @vitest-environment jsdom
/**
 * 守 quietPolling 只省轮询途中那些被丢弃的 DOM 转储：同步查询落空与等待超时的报错仍要带上 DOM，
 * 否则红了没人看得出页面停在哪。testing-library 哪天撤了它的私有标记，轮询报错会重新带上 DOM，
 * 这里第一条断言随之变红，提醒 quietPolling 已经不起作用。
 */

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { quietPolling } from './quietPolling';

quietPolling();
afterEach(cleanup);

const MARKER = 'rendered-marker';

it('drops the DOM from failures discarded while polling but keeps it on timeout', async () => {
  render(<p>{MARKER}</p>);
  const polled: string[] = [];
  const timedOut = await waitFor(() => {
    try {
      return screen.getByText('absent');
    } catch (error) {
      polled.push((error as Error).message);
      throw error;
    }
  }, { timeout: 100 }).catch((error: unknown) => error as Error);

  expect(polled.length).toBeGreaterThan(0);
  expect(polled.every((message) => !message.includes(MARKER))).toBe(true);
  expect(timedOut).toBeInstanceOf(Error);
  expect((timedOut as Error).message).toContain(MARKER);
});

it('keeps the DOM on a synchronous query failure', () => {
  render(<p>{MARKER}</p>);
  expect(() => screen.getByText('absent')).toThrow(MARKER);
});
