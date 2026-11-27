/**
 * @vitest-environment jsdom
 *
 * 守复制按钮失败时告诉用户为什么。局域网 HTTP 访问时浏览器根本不给剪贴板，只说「复制失败」的话
 * 用户不知道该换 HTTPS 或 localhost；按钮点了没反应更糟——像是坏了。安全上下文里被拒绝的那种
 * 失败原因不确定，沿用各处原有的失败文案。系列详情的复制识别码另见 series-detail/copyBookPath。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { apiClient } from '../api/client';
import { ToastProvider } from '../components/ToastProvider';
import { SettingsProvider } from '../features/settings-editor';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import Logs from './Logs';
import { McpSetupGuide } from './settings/McpSetupGuide';
import { SettingsConnectionsPage } from './settings/SettingsConnectionsPage';
import { SettingsKOReaderPage } from './settings/SettingsKOReaderPage';

const INSECURE_REASON = '复制需要 HTTPS 或 localhost';

// 局域网 HTTP：浏览器不在非安全上下文里暴露 navigator.clipboard。
function insecureContextWithoutClipboard() {
  Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
}

// HTTPS 下仍可能失败：权限被拒、文档没有焦点时 writeText 会拒绝。
function secureContextRejectingWrite() {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
    configurable: true,
  });
}

function secureContextWithClipboard() {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true });
}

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
  koreader: { enabled: true, base_path: '/koreader', allow_registration: false, match_mode: 'binary_hash', path_ignore_extension: false },
  mcp: { public_url: '', allow_lan_http: false },
};

const ROUTES: Record<string, unknown> = {
  '/api/system/config': { config: CONFIG, validation: { valid: true, issues: [] }, capabilities: {} },
  '/api/system/client-connections': {
    base_url: 'http://192.168.1.5:8080',
    endpoints: [{
      key: 'opds-catalog',
      category: 'catalog',
      client_type: 'opds',
      label: 'OPDS',
      url: 'http://192.168.1.5:8080/opds/v1.2/catalog',
      path: '/opds/v1.2/catalog',
      description: '',
      enabled: true,
      health: 'ready',
      auth_note: '',
      diagnostics: [],
      requests: { total: 0, errors: 0, slow: 0, recent: [] },
    }],
    status: { opds_enabled: true, mihon_enabled: false, koreader_enabled: false, koreader_account_count: 0, koreader_enabled_accounts: 0, koreader_match_mode: 'binary_hash' },
  },
  '/api/system/koreader': {
    ...CONFIG.koreader,
    path_match_depth: 0,
    account_count: 1,
    enabled_account_count: 1,
    stats: { configured: true, has_password: false, has_valid_sync_key: true, username: 'reader', total_books: 0, hashed_books: 0, unmatched_progress_count: 0, matched_progress_count: 0 },
  },
  '/api/system/koreader/accounts': [{ id: 1, username: 'reader', sync_key: 'sync-key-1', enabled: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }],
  '/api/system/koreader/devices?limit=20': {
    summary: { device_count: 0, healthy_devices: 0, attention_devices: 0, total_records: 0, matched_records: 0, unmatched_records: 0, conflict_count: 0, error_conflict_count: 0 },
    devices: [],
    conflicts: [],
  },
};

function mockApi() {
  vi.spyOn(apiClient, 'get').mockImplementation(((url: string) => {
    if (url.startsWith('/api/system/logs')) {
      return Promise.resolve({
        data: { items: [{ time: '2026-01-01T00:00:00Z', level: 'INFO', msg: 'scan done', raw: '{"msg":"scan done"}' }], summary: { total: 1, by_level: { INFO: 1 } } },
      });
    }
    if (url === '/api/system/performance') return Promise.reject(new Error('not needed'));
    return Promise.resolve({ data: url in ROUTES ? ROUTES[url] : [], headers: { etag: '"one"' } });
  }) as never);
}

function wrap(node: React.ReactNode) {
  mockApi();
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>{node}</ToastProvider>
    </LocaleProvider>,
  );
}

interface CopySurface {
  name: string;
  // 渲染所在页面并返回复制按钮。
  open: () => Promise<HTMLElement>;
  // 安全上下文里失败时沿用的文案。
  genericFailure: string;
  // true：反馈写在按钮原位；false：反馈走 toast。
  inPlace: boolean;
}

const SURFACES: CopySurface[] = [
  {
    name: '连接页的连接地址',
    open: async () => {
      wrap(<SettingsProvider><SettingsConnectionsPage /></SettingsProvider>);
      return screen.findByRole('button', { name: '复制地址' });
    },
    genericFailure: '复制连接地址失败',
    inPlace: false,
  },
  {
    name: '连接页的外部基址',
    open: async () => {
      wrap(<SettingsProvider><SettingsConnectionsPage /></SettingsProvider>);
      return screen.findByRole('button', { name: '复制基址' });
    },
    genericFailure: '复制连接地址失败',
    inPlace: false,
  },
  {
    name: 'KOReader 同步密钥',
    open: async () => {
      wrap(<SettingsProvider><SettingsKOReaderPage /></SettingsProvider>);
      return screen.findByRole('button', { name: '复制 Sync Key' });
    },
    genericFailure: '复制 Sync Key 失败。',
    inPlace: false,
  },
  {
    name: '日志原文',
    open: async () => {
      wrap(<Logs />);
      return screen.findByRole('button', { name: '复制原文' });
    },
    genericFailure: '复制失败',
    inPlace: true,
  },
  {
    name: 'MCP 接入地址',
    open: async () => {
      wrap(<McpSetupGuide publicUrl="http://192.168.1.5:8080" onOpenDocs={() => {}} />);
      return screen.getByRole('button', { name: '复制地址' });
    },
    genericFailure: '复制失败',
    inPlace: true,
  },
];

async function expectFeedback(surface: CopySurface, text: string) {
  if (surface.inPlace) {
    expect(await screen.findByRole('button', { name: text })).toBeTruthy();
  } else {
    expect(await screen.findByText(text)).toBeTruthy();
  }
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'isSecureContext');
  Reflect.deleteProperty(navigator, 'clipboard');
  window.localStorage.clear();
});

describe.each(SURFACES)('$name 的复制', (surface) => {
  it('非安全上下文里说明复制需要 HTTPS 或 localhost', async () => {
    insecureContextWithoutClipboard();
    fireEvent.click(await surface.open());
    await expectFeedback(surface, INSECURE_REASON);
    expect(screen.queryByText(surface.genericFailure)).toBeNull();
  });

  it('安全上下文里被拒绝时沿用通用失败文案', async () => {
    secureContextRejectingWrite();
    fireEvent.click(await surface.open());
    await expectFeedback(surface, surface.genericFailure);
    expect(screen.queryByText(INSECURE_REASON)).toBeNull();
  });
});

describe('按钮原位的反馈', () => {
  it.each(SURFACES.filter((surface) => surface.inPlace))('$name 成功时照旧显示已复制', async (surface) => {
    secureContextWithClipboard();
    fireEvent.click(await surface.open());
    expect(await screen.findByRole('button', { name: '已复制' })).toBeTruthy();
  });
});
