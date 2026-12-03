/**
 * @vitest-environment jsdom
 *
 * 守连接页的读取生命周期：离开页面时中止还在途的连接读取，它迟到的失败不提示；离开页面之后才提交的协议开关
 * 也不再提示；协议开关撞上配置已在别处改过时，重读配置并请用户再操作一次。
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ToastProvider } from '../../components/ToastProvider';
import { SettingsProvider } from '../../features/settings-editor';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, responseHandled } from '../../test/fetchStub';
import { SettingsConnectionsPage } from './SettingsConnectionsPage';

afterEach(cleanup);

// 设置编辑器挂载时要读的配置与 KOReader 状态；连接页只用到协议开关。
const CONFIG = {
  server: { host: '0.0.0.0', port: 8080, allowed_origins: [] },
  database: { path: '/data/manga.db' },
  library: { paths: [], storage_profile: 'balanced', io_policy: {}, storage_policies: [] },
  cache: { dir: '/data/cache', page_disk_cache_enabled: false },
  logging: { level: 'info' },
  scanner: { workers: 4, scan_profile: 'fast_scan', thumbnail_format: 'webp', waifu2x_path: '', realcugan_path: '', archive_pool_size: 8, max_ai_concurrency: 1 },
  tasks: {},
  llm: { provider: 'ollama', api_mode: 'responses', base_url: '', request_path: '', endpoint: '', model: '', api_key: '', timeout: 120 },
  protocols: { opds: { enabled: true }, mihon: { enabled: false } },
  koreader: { enabled: false, base_path: '/koreader', allow_registration: false, match_mode: 'binary_hash', path_ignore_extension: false },
  mcp: { public_url: '', allow_lan_http: false },
};
const KOREADER = {
  ...CONFIG.koreader,
  path_match_depth: 0,
  account_count: 0,
  enabled_account_count: 0,
  stats: { configured: false, has_password: false, has_valid_sync_key: false, username: '', total_books: 0, hashed_books: 0, unmatched_progress_count: 0, matched_progress_count: 0 },
};

it('aborts the connection read when the page is left and never reports its late failure', async () => {
  const late = Promise.withResolvers<Response>();
  const stub = fetchStub()
    .on('GET', '/api/system/config', jsonResponse({ config: CONFIG, validation: { valid: true, issues: [] }, capabilities: {} }, { headers: { ETag: '"one"' } }))
    .on('GET', '/api/system/koreader', KOREADER)
    .on('GET', '/api/system/koreader/accounts', [])
    .on('GET', '/api/system/client-connections', () => late.promise);
  const page = (show: boolean) => (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider><SettingsProvider>{show ? <SettingsConnectionsPage /> : null}</SettingsProvider></ToastProvider>
    </LocaleProvider>
  );
  const view = render(page(true));
  await waitFor(() => expect(stub.requests('GET', '/api/system/client-connections')).toHaveLength(1));

  const [request] = stub.requests('GET', '/api/system/client-connections');
  view.rerender(page(false));
  await act(async () => {
    late.resolve(jsonResponse({ error: 'boom' }, { status: 500 }));
    await responseHandled(request);
  });

  expect(request.signal?.aborted).toBe(true);
  expect(screen.queryByText(zhCN['settings.connections.loadFailed'])).toBeNull();
});

it('reloads the configuration and asks to try again when a protocol toggle hits a version changed elsewhere', async () => {
  const connections = (opds: boolean) => ({ base_url: 'http://localhost', endpoints: [], status: { opds_enabled: opds, mihon_enabled: false, koreader_enabled: false, koreader_account_count: 0, koreader_enabled_accounts: 0, koreader_match_mode: 'binary_hash' } });
  const stub = fetchStub()
    .on('GET', '/api/system/config', jsonResponse({ config: CONFIG, validation: { valid: true, issues: [] }, capabilities: {} }, { headers: { ETag: '"one"' } }))
    .on('GET', '/api/system/koreader', KOREADER)
    .on('GET', '/api/system/koreader/accounts', [])
    .on('GET', '/api/system/client-connections', connections(true))
    .on('POST', '/api/system/config', jsonResponse({ code: 'version_changed', error: '设置已在别处保存过（比如另一个标签页），请重新载入后再改。' }, { status: 409 }));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    render(
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
        <ToastProvider><SettingsProvider><SettingsConnectionsPage /></SettingsProvider></ToastProvider>
      </LocaleProvider>,
    );
    const mihon = await screen.findByRole('button', { name: 'Mihon' });
    await waitFor(() => expect(stub.requests('GET', '/api/system/client-connections')).toHaveLength(1));
    // 别处已经关掉了 OPDS、打开了 Mihon：重读之后开关照服务端的新值显示。
    const moved = { ...CONFIG, protocols: { opds: { enabled: false }, mihon: { enabled: true } } };
    stub.on('GET', '/api/system/config', jsonResponse({ config: moved, validation: { valid: true, issues: [] }, capabilities: {} }, { headers: { ETag: '"two"' } }));
    stub.on('GET', '/api/system/client-connections', connections(false));

    fireEvent.click(mihon);

    expect(await screen.findByText(zhCN['settings.connections.reloadedAfterConflict'])).toBeTruthy();
    expect(screen.queryByText(zhCN['settings.toast.configSaveFailed'])).toBeNull();
    await waitFor(() => expect(mihon.getAttribute('aria-pressed')).toBe('true'));
    expect(screen.getByRole('button', { name: 'OPDS' }).getAttribute('aria-pressed')).toBe('false');
    await waitFor(() => expect(stub.requests('GET', '/api/system/client-connections')).toHaveLength(2));

    // 再操作一次时以重读到的新版本为前提。
    stub.on('POST', '/api/system/config', jsonResponse({ validation: { valid: true, issues: [] } }, { headers: { ETag: '"three"' } }));
    await waitFor(() => expect((mihon as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(mihon);
    await waitFor(() => expect(stub.requests('POST', '/api/system/config')).toHaveLength(2));
    const retry = stub.requests('POST', '/api/system/config')[1];
    expect(retry.headers.get('If-Match')).toBe('"two"');
    expect(retry.body).toEqual(expect.objectContaining({ protocols: { opds: { enabled: false }, mihon: { enabled: false } } }));
  } finally { log.mockRestore(); }
});

it('does not report a protocol toggle that commits after the page is left', async () => {
  const gate = Promise.withResolvers<Response>();
  const stub = fetchStub()
    .on('GET', '/api/system/config', jsonResponse({ config: CONFIG, validation: { valid: true, issues: [] }, capabilities: {} }, { headers: { ETag: '"one"' } }))
    .on('GET', '/api/system/koreader', KOREADER)
    .on('GET', '/api/system/koreader/accounts', [])
    .on('GET', '/api/system/client-connections', { base_url: 'http://localhost', endpoints: [], status: { opds_enabled: true, mihon_enabled: false } })
    .on('POST', '/api/system/config', () => gate.promise);
  const page = (show: boolean) => (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider><SettingsProvider>{show ? <SettingsConnectionsPage /> : null}</SettingsProvider></ToastProvider>
    </LocaleProvider>
  );
  const view = render(page(true));
  fireEvent.click(await screen.findByRole('button', { name: 'OPDS' }));
  await waitFor(() => expect(stub.requests('POST', '/api/system/config')).toHaveLength(1));

  view.rerender(page(false));
  await act(async () => gate.resolve(jsonResponse({ validation: { valid: true, issues: [] } }, { headers: { ETag: '"two"' } })));
  // 保存提交之后编辑器重读一次配置；这次重读处理完，开关的后续也就跑完了。
  await waitFor(() => expect(stub.requests('GET', '/api/system/config')).toHaveLength(2));
  await act(async () => { await responseHandled(stub.requests('GET', '/api/system/config')[1]); });

  expect(screen.queryByText(/OPDS/)).toBeNull();
});
