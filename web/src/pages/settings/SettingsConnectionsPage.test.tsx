/**
 * @vitest-environment jsdom
 *
 * 守连接页的读取生命周期：离开页面时中止还在途的连接读取，它迟到的失败不提示。
 */

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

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
