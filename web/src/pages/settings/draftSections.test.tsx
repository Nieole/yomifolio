/**
 * @vitest-environment jsdom
 *
 * 有草稿与保存条的每个分区在设置布局里行为一致：改了导航出现脏点，保存撞上版本变化出现冲突横幅，
 * 「重新读取本分区」丢弃草稿并读回服务端值；任一分区有草稿，离开设置页（站内链接、后退、关闭或刷新）先确认，
 * 分区之间切换不拦。表按分区名单的类型写，名单添了分区而这里没跟上，tsc 报错。
 */

import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import Settings from '../Settings';
import { ToastProvider } from '../../components/ToastProvider';
import type { DraftSectionKey } from '../../features/settings-editor';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/en-US';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { koreaderDiagnostics, koreaderSystem } from '../../test/fixtures';
import { SettingsAIPage } from './SettingsAIPage';
import { SettingsKOReaderPage } from './SettingsKOReaderPage';
import { SettingsLibraryPage } from './SettingsLibraryPage';
import { SettingsMCPPage } from './SettingsMCPPage';
import { SettingsMediaPage } from './SettingsMediaPage';

vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: true, user: { id: 1 } }) }));
vi.mock('../../features/mcp-docs', () => ({ docHtml: () => '<h1>Client setup guide</h1>' }));

const config = {
  server: { host: '0.0.0.0', port: 8080, allowed_origins: [] },
  database: { path: '/data/manga.db' },
  library: { paths: [], storage_profile: 'balanced', io_policy: {}, storage_policies: [] },
  cache: { dir: '/data/cache', page_disk_cache_enabled: false },
  logging: { level: 'info' },
  scanner: { workers: 4, scan_profile: 'fast_scan', thumbnail_format: 'webp', waifu2x_path: '', realcugan_path: '', archive_pool_size: 8, max_ai_concurrency: 1 },
  tasks: {},
  llm: { provider: 'ollama', api_mode: 'responses', base_url: '', request_path: '', endpoint: '', model: 'llama3', api_key: '', timeout: 120 },
  protocols: { opds: { enabled: false }, mihon: { enabled: false } },
  koreader: { enabled: false, base_path: '/koreader', allow_registration: false, match_mode: 'binary_hash', path_ignore_extension: false },
  mcp: { public_url: 'https://library.example.com', allow_lan_http: false },
};

interface Row {
  route: string;
  nav: string;
  page: ReactNode;
  /** shown 是页面上那个输入框读到的服务端值，typed 是改成的草稿，elsewhere 是别处改过之后服务端的配置与该框的值。 */
  shown: string;
  typed: string;
  elsewhere: { config: object; shown: string };
  save: RegExp;
  endpoint: string;
}

const ROWS: Record<DraftSectionKey, Row> = {
  library: {
    route: 'library', nav: 'Library and scanning', page: <SettingsLibraryPage />,
    shown: '0.0.0.0', typed: '127.0.0.1',
    elsewhere: { config: { server: { ...config.server, host: '10.0.0.2' } }, shown: '10.0.0.2' },
    save: /Save library and scan settings/, endpoint: '/api/system/config',
  },
  media: {
    route: 'media', nav: 'Images and cache', page: <SettingsMediaPage />,
    shown: '/data/cache', typed: '/fast/cache',
    elsewhere: { config: { cache: { ...config.cache, dir: '/other/cache' } }, shown: '/other/cache' },
    save: /Save image and cache settings/, endpoint: '/api/system/config',
  },
  ai: {
    route: 'ai', nav: 'AI / Metadata', page: <SettingsAIPage />,
    shown: 'llama3', typed: 'qwen3',
    elsewhere: { config: { llm: { ...config.llm, model: 'mistral' } }, shown: 'mistral' },
    save: /Save AI settings/, endpoint: '/api/system/config',
  },
  mcp: {
    route: 'mcp', nav: 'MCP access', page: <SettingsMCPPage />,
    shown: 'https://library.example.com', typed: 'https://books.example.net',
    elsewhere: { config: { mcp: { ...config.mcp, public_url: 'https://elsewhere.example.org' } }, shown: 'https://elsewhere.example.org' },
    save: /Save server settings/, endpoint: '/api/system/config',
  },
  koreader: {
    route: 'koreader', nav: 'KOReader', page: <SettingsKOReaderPage />,
    shown: '/koreader', typed: '/kosync',
    elsewhere: { config: { koreader: { ...config.koreader, base_path: '/other-sync' } }, shown: '/other-sync' },
    save: /Save sync settings/, endpoint: '/api/system/koreader',
  },
};

function configResponse(served: object, etag: string) {
  return jsonResponse({ config: served, validation: { valid: true, issues: [] }, capabilities: {} }, { headers: { ETag: etag } });
}

let stub: FetchStub;
beforeEach(() => {
  stub = fetchStub();
  stub.on('GET', '/api/system/config', configResponse(config, '"one"'));
  stub.on('GET', '/api/system/koreader', koreaderSystem());
  stub.on('GET', '/api/system/koreader/accounts', []);
  stub.on('GET', '/api/system/koreader/unmatched', []);
  stub.on('GET', '/api/system/koreader/devices', koreaderDiagnostics());
  stub.on('GET', '/api/mcp/credentials', []);
  stub.on('GET', '/api/users', [{ id: 1, username: 'owner' }]);
  stub.on('GET', '/api/libraries', []);
});
afterEach(cleanup);

// renderSection 把分区页挂进真实的设置布局，外面套一层数据路由（离页拦截要它）：设置页之外有个「别处」页，
// 布局外有一条站内链接通往那里，作用同应用侧栏；设置的概览是分区之间切换的落点。entries 的最后一项是当前地址。
function renderSection(row: Row, entries = [`/settings/${row.route}`]) {
  const router = createMemoryRouter([
    {
      path: '/',
      element: <><Link to="/elsewhere">Go elsewhere</Link><Outlet /></>,
      children: [
        { path: 'elsewhere', element: <p>Somewhere else</p> },
        {
          path: 'settings',
          element: <Settings />,
          children: [
            { index: true, element: <p>Settings overview</p> },
            { path: row.route, element: row.page },
          ],
        },
      ],
    },
  ], { initialEntries: entries, initialIndex: entries.length - 1 });
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </LocaleProvider>,
  );
  return router;
}

const unsavedMark = (nav: string) => within(within(screen.getByRole('navigation')).getByRole('button', { name: new RegExp(nav) })).queryByRole('img', { name: 'Unsaved changes' });
const conflictBanner = () => screen.queryAllByRole('alert').find((alert) => alert.textContent?.includes('Server settings changed'));
const settingsNav = (name: string) => within(screen.getByRole('navigation')).getByRole('button', { name: new RegExp(name) });
const leaveDialog = () => screen.queryByRole('dialog', { name: 'Leave settings' });

// leaveBlocked 模拟关标签页或刷新：有未保存的修改时，beforeunload 被取消，浏览器弹出离开确认。
function leaveBlocked() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it.each(Object.entries(ROWS))('marks the %s draft in the navigation and resolves its conflict by reloading the section', async (_section, row) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    renderSection(row);
    const input = await screen.findByDisplayValue(row.shown);
    expect(unsavedMark(row.nav)).toBeNull();

    fireEvent.change(input, { target: { value: row.typed } });
    expect(unsavedMark(row.nav)).not.toBeNull();

    stub.on('POST', row.endpoint, jsonResponse({ code: 'version_changed', error: 'Settings were saved elsewhere.' }, { status: 409 }));
    fireEvent.click(screen.getByRole('button', { name: row.save }));
    await waitFor(() => expect(conflictBanner()).toBeTruthy());
    expect(screen.getByDisplayValue(row.typed)).toBeTruthy();

    stub.on('GET', '/api/system/config', configResponse({ ...config, ...row.elsewhere.config }, '"two"'));
    fireEvent.click(within(conflictBanner()!).getByRole('button', { name: 'Discard this section’s edits and reload' }));
    expect(await screen.findByDisplayValue(row.elsewhere.shown)).toBeTruthy();
    expect(conflictBanner()).toBeUndefined();
    expect(unsavedMark(row.nav)).toBeNull();
  } finally { log.mockRestore(); }
});

it.each(Object.entries(ROWS))('asks before leaving settings while the %s draft is unsaved, even from another section', async (_section, row) => {
  const router = renderSection(row);
  fireEvent.change(await screen.findByDisplayValue(row.shown), { target: { value: row.typed } });

  // 分区之间切换不拦：草稿留在编辑器里，导航上的脏点照旧。
  fireEvent.click(settingsNav('Overview'));
  expect(await screen.findByText('Settings overview')).toBeTruthy();
  expect(leaveDialog()).toBeNull();
  expect(unsavedMark(row.nav)).not.toBeNull();
  expect(leaveBlocked()).toBe(true);

  fireEvent.click(screen.getByRole('link', { name: 'Go elsewhere' }));
  expect(await screen.findByRole('dialog', { name: 'Leave settings' })).toBeTruthy();
  expect(router.state.location.pathname).toBe('/settings');
  expect(screen.queryByText('Somewhere else')).toBeNull();
});

const library = ROWS.library;

it('stays on the page with the draft when leaving is cancelled', async () => {
  const router = renderSection(library);
  fireEvent.change(await screen.findByDisplayValue(library.shown), { target: { value: library.typed } });
  fireEvent.click(screen.getByRole('link', { name: 'Go elsewhere' }));
  const dialog = await screen.findByRole('dialog', { name: 'Leave settings' });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(leaveDialog()).toBeNull());
  expect(router.state.location.pathname).toBe('/settings/library');
  expect(screen.getByDisplayValue(library.typed)).toBeTruthy();
  expect(unsavedMark(library.nav)).not.toBeNull();
});

it('leaves and discards the drafts when leaving is confirmed', async () => {
  const router = renderSection(library);
  fireEvent.change(await screen.findByDisplayValue(library.shown), { target: { value: library.typed } });
  fireEvent.click(screen.getByRole('link', { name: 'Go elsewhere' }));
  const dialog = await screen.findByRole('dialog', { name: 'Leave settings' });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Leave anyway' }));
  expect(await screen.findByText('Somewhere else')).toBeTruthy();
  expect(leaveBlocked()).toBe(false);

  // 回到设置页是新的编辑会话：读回的是服务端的值，草稿已经不在了。
  await act(() => router.navigate('/settings/library'));
  expect(await screen.findByDisplayValue(library.shown)).toBeTruthy();
  expect(unsavedMark(library.nav)).toBeNull();
});

it('leaves without asking when no section has a draft', async () => {
  renderSection(library);
  await screen.findByDisplayValue(library.shown);
  expect(leaveBlocked()).toBe(false);

  fireEvent.click(screen.getByRole('link', { name: 'Go elsewhere' }));
  expect(await screen.findByText('Somewhere else')).toBeTruthy();
  expect(leaveDialog()).toBeNull();
});

it('asks before going back out of settings with a draft', async () => {
  const router = renderSection(library, ['/elsewhere', '/settings/library']);
  fireEvent.change(await screen.findByDisplayValue(library.shown), { target: { value: library.typed } });

  await act(() => router.navigate(-1));
  const dialog = await screen.findByRole('dialog', { name: 'Leave settings' });
  expect(router.state.location.pathname).toBe('/settings/library');
  expect(screen.getByDisplayValue(library.typed)).toBeTruthy();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Leave anyway' }));
  expect(await screen.findByText('Somewhere else')).toBeTruthy();
});
