/** @vitest-environment jsdom */
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import App from '../App';
import { AuthProvider } from '../auth/AuthProvider';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { ToastProvider } from '../components/ToastProvider';
import { apiClient } from '../api/client';
import { fetchStub } from '../test/fetchStub';
class Source {
  static CLOSED = 2;
  static instances: Source[] = [];
  readyState = 0;
  closed = false;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  constructor() { Source.instances.push(this); }
  close() { this.closed = true; }
}
// 用例走过的三条懒加载路由，渲染前先把模块载好：等待期限只该覆盖会话与请求，不该替测试环境等 Vite
// 现场转换并执行整页模块——机器一忙，单这一步就耗光 waitFor 的期限。
beforeAll(async () => {
  await Promise.all([import('../pages/library'), import('../pages/BookReader'), import('../pages/franchise-graph')]);
});
const originalAdapter = apiClient.defaults.adapter;
afterEach(() => { cleanup(); apiClient.defaults.adapter = originalAdapter; vi.unstubAllGlobals(); Source.instances = []; });
function Navigation() {
  const navigate = useNavigate();
  return <><button onClick={() => navigate('/library/1')}>library</button><button onClick={() => navigate('/reader/1')}>reader</button><button onClick={() => navigate('/series/1/franchise-graph')}>graph</button></>;
}
it('actual navigation routes share the session, refresh the library and release it in reader and graph', async () => {
  vi.stubGlobal('EventSource', Source);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  const requests: string[] = [];
  // Requests are moving from apiClient to fetch area by area; both transports serve the same answers.
  const serve = (url: string): unknown => {
    requests.push(url);
    if (url === '/api/auth/status') return { authenticated: true, setup_required: false, user: { id: 1, username: 'reader', role: 'regular', must_change_password: false } };
    if (url === '/api/libraries') return Array.from({ length: 7 }, (_, index) => ({ id: index + 1, name: `My library ${index + 1}`, path: `/books/${index}` }));
    if (url.includes('/series') && !url.includes('/franchise')) return { data: [], total: 0, items: [] };
    if (url.includes('/settings')) return {};
    return [];
  };
  apiClient.defaults.adapter = async config => ({ data: serve(config.url ?? ''), status: 200, statusText: 'OK', headers: {}, config });
  const stub = fetchStub();
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) stub.on(method, /^\/api\//, req => serve(req.url.pathname + req.url.search));
  // 词条同步传入：异步加载语言包会把一次整棵重渲染塞进随后的等待。
  render(<MemoryRouter initialEntries={['/library/1']}><LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}><ToastProvider><AuthProvider><Navigation /><App /></AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>);
  await waitFor(() => expect(Source.instances).toHaveLength(1));
  await waitFor(() => expect(requests.some(url => url.includes('/api/series'))).toBe(true));
  const sidebarFilter = screen.getByPlaceholderText('搜索资料库...');
  fireEvent.change(sidebarFilter, { target: { value: 'My library 1' } });
  const before = requests.filter(url => url.includes('/api/series')).length;
  act(() => Source.instances[0].onmessage?.({ data: 'refresh' }));
  await waitFor(() => expect(requests.filter(url => url.includes('/api/series')).length).toBeGreaterThan(before));
  expect(Source.instances).toHaveLength(1);
  expect((sidebarFilter as HTMLInputElement).value).toBe('My library 1');
  fireEvent.click(screen.getByText('reader'));
  await waitFor(() => expect(Source.instances[0].closed).toBe(true));
  fireEvent.click(screen.getByText('graph'));
  expect(Source.instances).toHaveLength(1);
  expect((sidebarFilter as HTMLInputElement).value).toBe('My library 1');
  fireEvent.click(screen.getByText('library'));
  await waitFor(() => expect(Source.instances).toHaveLength(2));
});
