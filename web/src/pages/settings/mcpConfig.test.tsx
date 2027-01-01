/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import Settings from '../Settings';
import { SettingsMCPPage } from './SettingsMCPPage';
import { SettingsProvider } from '../../features/settings-editor';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/en-US';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';

vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: true, user: { id: 1 } }) }));
vi.mock('../../features/mcp-docs', () => ({ docHtml: (locale: string) => (locale === 'zh-CN' ? '<h1>客户端配置说明</h1>' : '<h1>Client setup guide</h1><p>Wire the client.</p>') }));

const config = {
  server: { host: '0.0.0.0', port: 8080, allowed_origins: [] },
  database: { path: '/data/manga.db' },
  library: { paths: [], storage_profile: 'balanced', io_policy: {}, storage_policies: [] },
  cache: { dir: '/data/cache', page_disk_cache_enabled: false },
  logging: { level: 'info' },
  scanner: { workers: 4, scan_profile: 'fast_scan', thumbnail_format: 'webp', waifu2x_path: '', realcugan_path: '', archive_pool_size: 8, max_ai_concurrency: 1 },
  tasks: {},
  llm: { provider: 'ollama', api_mode: 'responses', base_url: '', request_path: '', endpoint: '', model: '', api_key: '', timeout: 120 },
  protocols: { opds: { enabled: false }, mihon: { enabled: false } },
  koreader: { enabled: false, base_path: '', allow_registration: false, match_mode: 'binary_hash', path_ignore_extension: false },
  mcp: { public_url: 'https://library.example.com', allow_lan_http: false },
};

function configResponse(overrides: Record<string, unknown> = {}, validation: object = { valid: true, issues: [] }, etag = '"one"') {
  return jsonResponse({ config: { ...config, ...overrides }, validation, capabilities: {} }, { headers: { ETag: etag } });
}

let stub: FetchStub;
const saves = () => stub.requests('POST', '/api/system/config');

beforeEach(() => {
  stub = fetchStub();
  stub.on('GET', '/api/system/config', configResponse());
  stub.on('GET', '/api/system/koreader', config.koreader);
  stub.on('GET', '/api/system/koreader/accounts', []);
  stub.on('GET', '/api/mcp/credentials', []);
  stub.on('GET', '/api/users', [{ id: 1, username: 'owner' }]);
  stub.on('GET', '/api/libraries', [{ id: 7, name: 'Comics' }]);
  stub.on('POST', '/api/system/config', jsonResponse({ config, validation: { valid: true, issues: [] } }, { headers: { ETag: '"two"' } }));
});

afterEach(() => { cleanup(); window.localStorage.clear(); });

function setup() {
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}>
      <SettingsProvider>
        <SettingsMCPPage />
      </SettingsProvider>
    </LocaleProvider>,
  );
}

// codeBlock 在注入的内联示例里按内容找节点：示例是纯文本段落，按 tagName + 内容定位最稳。
function codeBlock(needle: string) {
  return screen.getByText((_, element) => element?.tagName === 'CODE' && (element.textContent || '').includes(needle));
}

it('shows the derived endpoint and the two client configurations', async () => {
  setup();
  expect(await screen.findByDisplayValue('https://library.example.com')).toBeTruthy();
  expect(screen.getAllByText(/https:\/\/library\.example\.com\/mcp/).length).toBeGreaterThan(0);
  expect(codeBlock('"type": "http"')).toBeTruthy();
  expect(codeBlock('mcp-proxy')).toBeTruthy();
});

it('saves only the mcp section with the published version as precondition', async () => {
  setup();
  const input = await screen.findByDisplayValue('https://library.example.com');
  fireEvent.change(input, { target: { value: 'https://books.example.net/' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save server settings' }));
  await waitFor(() => expect(saves()).toHaveLength(1));
  const [save] = saves();
  const body = save.body as Record<string, unknown>;
  expect(body.mcp).toEqual({ public_url: 'https://books.example.net', allow_lan_http: false });
  // 其他分区来自服务端基线，不能被这张卡片顺手写回。
  expect(body.llm).toEqual(config.llm);
  expect(save.headers.get('If-Match')).toBe('"one"');
});

it('accepts a typed URL without swallowing the scheme slashes', async () => {
  stub.on('GET', '/api/system/config', configResponse({ mcp: { public_url: '', allow_lan_http: false } }));
  setup();
  const input = (await screen.findByPlaceholderText('https://library.example.com')) as HTMLInputElement;
  const target = 'https://books.example.net';
  // 每个字符都接在“目前渲染出来的值”后面，模拟真实键入：
  // 被输入框吞掉字符后，后续按键不会自己把它补回来。
  let rendered = input.value;
  for (const char of target) {
    fireEvent.change(input, { target: { value: rendered + char } });
    rendered = input.value;
  }
  expect(rendered).toBe(target);
});

it('keeps the plaintext LAN switch next to its risk and saves the flag', async () => {
  setup();
  const toggle = await screen.findByLabelText('Allow plaintext LAN HTTP');
  expect(screen.getByText(/credential is sent unencrypted/i)).toBeTruthy();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', { name: 'Save server settings' }));
  await waitFor(() => expect(saves()).toHaveLength(1));
  expect((saves()[0].body as { mcp: { allow_lan_http: boolean } }).mcp.allow_lan_http).toBe(true);
});

it('surfaces server validation for the public URL', async () => {
  stub.on('GET', '/api/system/config', configResponse({}, { valid: false, issues: [{ field: 'mcp.public_url', message: 'must be an absolute https URL' }] }));
  setup();
  expect(await screen.findByText('must be an absolute https URL')).toBeTruthy();
});

it('explains that /mcp answers 404 while no public URL is configured', async () => {
  stub.on('GET', '/api/system/config', configResponse({ mcp: { public_url: '', allow_lan_http: false } }));
  setup();
  expect(await screen.findByText(/returns 404/i)).toBeTruthy();
});

it('opens the in-app guide rendered from the tracked markdown', async () => {
  setup();
  await screen.findByText('Read the full guide');
  fireEvent.click(screen.getByRole('button', { name: 'Read the full guide' }));
  expect(await screen.findByText('Client setup guide')).toBeTruthy();
});

it('collapses the setup guide and remembers it', async () => {
  setup();
  await screen.findByDisplayValue('https://library.example.com');
  expect(screen.queryAllByText(/mcp-proxy/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button', { name: 'Collapse setup guide' }));
  expect(screen.queryAllByText(/mcp-proxy/)).toHaveLength(0);
  expect(window.localStorage.getItem('mcp-guide-collapsed')).toBe('1');
});

// setupInLayout 把 MCP 页挂在真实的设置布局里：导航脏点、离页拦截与冲突横幅都由布局按分区名单渲染。
// 离页拦截要数据路由。
function setupInLayout() {
  const router = createMemoryRouter([
    { path: '/settings/maintenance', element: <div>legacy shortcut</div> },
    { path: '/maintenance', element: <div>tools-page</div> },
    { path: '/settings', element: <Settings />, children: [{ path: 'mcp', element: <SettingsMCPPage /> }] },
  ], { initialEntries: ['/settings/mcp'] });
  render(
    <LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}>
      <RouterProvider router={router} />
    </LocaleProvider>,
  );
  return router;
}

const mcpNavItem = () => within(screen.getByRole('navigation')).getByRole('button', { name: /MCP access/ });
const unsavedMark = () => within(mcpNavItem()).queryByRole('img', { name: 'Unsaved changes' });

// leaveBlocked 模拟关标签页或刷新：页面有未保存的修改时，beforeunload 被取消，浏览器弹出离开确认。
function leaveBlocked() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it('marks MCP as unsaved in the settings navigation and guards leaving while its draft is dirty', async () => {
  setupInLayout();
  const input = await screen.findByDisplayValue('https://library.example.com');
  expect(unsavedMark()).toBeNull();
  expect(leaveBlocked()).toBe(false);

  fireEvent.change(input, { target: { value: 'https://books.example.net' } });

  expect(unsavedMark()).not.toBeNull();
  expect(leaveBlocked()).toBe(true);
});

it('shows the conflict banner when the server moved under a dirty MCP draft and reloads the section on request', async () => {
  stub.on('POST', '/api/system/config', jsonResponse({ code: 'version_changed', error: 'Settings were saved elsewhere.' }, { status: 409 }));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    setupInLayout();
    fireEvent.change(await screen.findByDisplayValue('https://library.example.com'), { target: { value: 'https://books.example.net' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save server settings' }));

    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toContain('Server settings changed');
    expect(screen.getByDisplayValue('https://books.example.net')).toBeTruthy();

    stub.on('GET', '/api/system/config', configResponse({ mcp: { public_url: 'https://elsewhere.example.org', allow_lan_http: true } }, undefined, '"three"'));
    stub.on('POST', '/api/system/config', jsonResponse({ config, validation: { valid: true, issues: [] } }, { headers: { ETag: '"four"' } }));
    fireEvent.click(within(banner).getByRole('button', { name: 'Discard this section’s edits and reload' }));

    expect(await screen.findByDisplayValue('https://elsewhere.example.org')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(unsavedMark()).toBeNull();
    await waitFor(() => expect(leaveBlocked()).toBe(false));
    // 读回的是服务端的新版本：下一次保存以它为前提。
    fireEvent.click(screen.getByRole('button', { name: 'Save server settings' }));
    await waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves()[1].headers.get('If-Match')).toBe('"three"');
  } finally { log.mockRestore(); }
});

it('groups settings and keeps the MCP draft when leaving for maintenance is cancelled', async () => {
  setupInLayout();
  const input = await screen.findByDisplayValue('https://library.example.com');
  const nav = within(screen.getByRole('navigation'));
  for (const name of ['General', 'Library and reading', 'Metadata', 'Connections and integrations']) {
    expect(nav.getByRole('heading', { name })).toBeTruthy();
  }
  fireEvent.change(input, { target: { value: 'https://draft.example.org' } });
  const tools = nav.getByRole('button', { name: 'Maintenance tools' });
  fireEvent.click(tools);
  await screen.findByText('Leave settings');
  const dialog = screen.getByRole('dialog', { name: 'Leave settings' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByDisplayValue('https://draft.example.org')).toBeTruthy();
  fireEvent.click(tools);
  await screen.findByText('Leave anyway');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave anyway' }));
  expect(await screen.findByText('tools-page')).toBeTruthy();
  expect(saves()).toHaveLength(0);
});

it('guards in-app navigation to the legacy maintenance address', async () => {
  const router = setupInLayout();
  const input = await screen.findByDisplayValue('https://library.example.com');
  fireEvent.change(input, { target: { value: 'https://draft.example.org' } });
  await act(() => router.navigate('/settings/maintenance'));
  expect(screen.getByRole('dialog', { name: 'Leave settings' })).toBeTruthy();
});
