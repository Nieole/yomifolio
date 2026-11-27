/**
 * @vitest-environment jsdom
 *
 * 守整理工作台上「后端会拒的动作不摆给普通用户」：健康报告本身读得到，但刮削、重扫、重建
 * 身份索引、KOReader 对账与去重移除在后端一律要管理员，摆着的按钮点下去只换回一句泛化的
 * 失败提示。管理员那侧必须原样保留（反向判据）。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, type FetchStub } from '../test/fetchStub';
import Organize from './Organize';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), isAdmin: { value: false } }));

// 去重面板（票 14）过渡期仍走 apiClient：它的取数在这层答空，同时在 fetchStub 上也备好同一条路由。
vi.mock('../api/client', () => ({
  apiClient: {
    get: mocks.get,
    post: mocks.post,
    defaults: { headers: { common: {} as Record<string, string> } },
  },
  isAxiosError: () => false,
  isCancel: () => false,
  getApiErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

// 只替掉「当前登录的是谁」，页面自己的判定照跑。
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: mocks.isAdmin.value }) }));

const ISSUE = {
  type: 'missing_metadata',
  severity: 'warn',
  library_id: 1,
  library_name: '主库',
  series_id: 7,
  series_name: '缺元数据的系列',
  last_run_id: 7,
};

let stub: FetchStub;

function renderOrganize(isAdmin: boolean) {
  mocks.isAdmin.value = isAdmin;
  mocks.get.mockResolvedValue({ data: {} });
  stub = fetchStub()
    .on('GET', '/api/libraries', [{ id: 1, name: '主库' }])
    .on('GET', '/api/health/report', { summary: [{ type: 'missing_metadata', severity: 'warn', count: 1 }], issues: [ISSUE], limit: 80 })
    .on('GET', '/api/books/duplicates', {});
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter>
          <Organize />
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('整理工作台的管理员动作', () => {
  it('普通用户看得到问题，但看不到任何修复动作', async () => {
    renderOrganize(false);
    expect(await screen.findByText('缺元数据的系列')).toBeTruthy();

    expect(screen.queryByText(zhCN['organize.action.scrape'] as string)).toBeNull();
    expect(screen.queryByText(zhCN['organize.identity.rebuild'] as string)).toBeNull();
    expect(screen.queryByText(zhCN['organize.openSourceTask'] as string)).toBeNull();
    expect(screen.queryByText(zhCN['dedup.title'] as string)).toBeNull();
    // 反向判据：只读的入口照旧留着。
    expect(screen.queryByText(zhCN['organize.openSeries'] as string)).toBeTruthy();
  });

  it('管理员一切照旧：修复、来源任务与去重面板都在', async () => {
    renderOrganize(true);
    expect(await screen.findByText('缺元数据的系列')).toBeTruthy();

    expect(screen.queryByText(zhCN['organize.action.scrape'] as string)).toBeTruthy();
    expect(screen.queryByText(zhCN['organize.identity.rebuild'] as string)).toBeTruthy();
    expect(screen.queryByText(zhCN['organize.openSourceTask'] as string)).toBeTruthy();
    expect(screen.queryByText(zhCN['dedup.title'] as string)).toBeTruthy();
  });

  it('管理员点修复：提交刮削并重取报告', async () => {
    renderOrganize(true);
    stub.on('POST', '/api/series/7/scrape', { status: 'queued' });
    fireEvent.click(await screen.findByText(zhCN['organize.action.scrape'] as string));

    expect(await screen.findByText(zhCN['organize.toast.scrapeQueued'] as string)).toBeTruthy();
    expect(stub.requests('POST', '/api/series/7/scrape')).toHaveLength(1);
    expect(stub.requests('GET', '/api/health/report')).toHaveLength(2);
  });

  it('修复被拒时提示提交失败', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderOrganize(true);
    stub.on('POST', '/api/series/7/scrape', jsonResponse({ error: 'busy' }, { status: 409 }));
    fireEvent.click(await screen.findByText(zhCN['organize.action.scrape'] as string));

    expect(await screen.findByText(zhCN['organize.toast.actionFailed'] as string)).toBeTruthy();
    expect(screen.queryByText(zhCN['organize.toast.scrapeQueued'] as string)).toBeNull();
  });
});
