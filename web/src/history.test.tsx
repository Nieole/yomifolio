/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import App from './App';
import { LocaleProvider } from './i18n/LocaleProvider';
import { ToastProvider } from './components/ToastProvider';
import { messages } from './i18n/locales/zh-CN';
import { fetchStub } from './test/fetchStub';
import { AuthProvider } from './auth/AuthProvider';

beforeAll(async () => { await import("./pages/ReadingHistory"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

async function openHistory() {
  let removed = false;
  let fail = true;
  vi.stubGlobal('EventSource', class { close() {} });
  fetchStub()
    .on('GET', /^\/api\//, [])
    .on('GET', '/api/auth/status', {
      setup_required: false, authenticated: true, csrf_token: 'csrf',
      user: { id: 1, username: 'reader', role: 'regular', display_name: 'Reader', must_change_password: false },
    })
    .on('DELETE', '/api/history/12', () => {
      if (fail) {
        fail = false;
        return new Response('{}', { status: 500 });
      }
      removed = true;
      return { book_id: 12 };
    })
    .on('GET', '/api/history', ({ query }) => removed || query.get('status') === 'completed'
      ? { total: 0, items: [] }
      : { total: 21, items: [{ id: 3, name: query.get("page")==="2"?"Last":"Prism", library: 'North', completed: false,
        books: [{ id: 12, name: '01.cbz', at: '2026-10-20T12:00:00Z', read: null, marked: null }] }] });
  await act(async () => {
    render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider><MemoryRouter initialEntries={['/history']}><AuthProvider><App /></AuthProvider></MemoryRouter></ToastProvider>
    </LocaleProvider>);
  });
  const page = within(screen.getByRole('main'));
  fireEvent.click(page.getByRole('button', { name: /Prism/ }));
  return page;
}

it('阅读历史按系列展开，来源未知的书仍可直达阅读器', async () => {
  const page = await openHistory();
  expect(page.getByRole('link', { name: '01.cbz' }).getAttribute('href')).toBe('/reader/12');
  expect(page.getByText(/来源未知/)).toBeTruthy();
  fireEvent.change(page.getByRole('combobox', { name: '阅读状态' }), { target: { value: 'completed' } });
  expect(await page.findByText('没有匹配的阅读记录')).toBeTruthy();
  expect(page.queryByText('01.cbz')).toBeNull();
});

it('确认只移除自己的单本历史，失败后仍可打开并重试', async () => {
  const page = await openHistory();
  const remove = () => fireEvent.click(page.getByRole('button', { name: /移除.*01.cbz/ }));
  const confirm = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '移除' }));
  remove();
  expect(screen.getByText(/保留阅读进度/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  remove();
  confirm();
  expect(await page.findByText(/移除失败/)).toBeTruthy();
  expect(page.getByRole('link', { name: '01.cbz' }).getAttribute('href')).toBe('/reader/12');
  remove();
  confirm();
  expect(await page.findByText('还没有阅读记录')).toBeTruthy();
  expect(page.queryByText('Prism')).toBeNull();
});

it('slash focuses history and page keys work outside the search field', async () => {
  const page = await openHistory();
  const field = page.getByRole('searchbox');
  fireEvent.keyDown(window, { key: '/' });
  expect(document.activeElement === field).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(fireEvent.keyDown(field, { key: 'End' })).toBe(true);
  (field as HTMLInputElement).blur();
  fireEvent.keyDown(window, { key: 'End' });
  await page.findByText('Last');
  fireEvent.keyDown(window, { key: 'Home' });
  await page.findByText('Prism');
});
