/**
 * @vitest-environment jsdom
 *
 * 守整理工作台上「后端会拒的动作不摆给普通用户」：健康报告本身读得到，但刮削、重扫、重建
 * 身份索引、KOReader 对账与去重移除在后端一律要管理员，摆着的按钮点下去只换回一句泛化的
 * 失败提示。管理员那侧必须原样保留（反向判据）。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { ApplicationSessionProvider } from '../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse, networkError, responseHandled, type FetchStub, type StubReply } from '../test/fetchStub';
import { scrapeResult } from '../test/fixtures';
import Organize from './Organize';

const mocks = vi.hoisted(() => ({ isAdmin: { value: false } }));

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

class FakeEventSource {
  onmessage: ((event: { data: string }) => void) | null = null;
  close() {}
}

function renderOrganize(isAdmin: boolean, entry = '/organize') {
  mocks.isAdmin.value = isAdmin;
  vi.stubGlobal('EventSource', FakeEventSource);
  stub = fetchStub()
    .on('GET', '/api/libraries', [{ id: 1, name: '主库' }, { id: 2, name: '副库' }])
    .on('GET', '/api/health/report', req => req.query.get('scope') === 'site'
      ? { summary: [{ type: 'unmatched_koreader', severity: 'info', count: 1 }], issues: [{ type: 'unmatched_koreader', path: 'sync.cbz' }], limit: 80 }
      : { summary: [{ type: 'missing_metadata', severity: 'warn', count: 1 }], issues: [ISSUE], limit: 80 })
    .on('GET', '/api/books/duplicates', { groups: [] });
  return render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <ApplicationSessionProvider identity={isAdmin ? '1:admin' : '1:regular'} isAdmin={isAdmin}>
            <Organize />
          </ApplicationSessionProvider>
        </MemoryRouter>
      </ToastProvider>
    </LocaleProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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

  it('搜索无结果时明确提示，不误报提案入队', async () => {
    renderOrganize(true);
    stub.on('POST', '/api/series/7/scrape', scrapeResult('not_found'));
    fireEvent.click(await screen.findByText(zhCN['organize.action.scrape']));
    expect(await screen.findByText(zhCN['series.toast.metadataNotFound'])).toBeTruthy();
  });

  it('从库内进入保留目标资料库，全站指纹重建需另行确认，取消不提交', async () => {
    renderOrganize(true, '/organize?library_id=1');
    await screen.findByText('缺元数据的系列');
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('1');
    const rebuild = screen.getByText(zhCN['organize.identity.rebuild']);
    fireEvent.click(rebuild);
    expect(screen.getByRole('dialog').textContent).toContain('全部资料库');
    fireEvent.click(screen.getByText(zhCN['modal.cancel']));
    expect(stub.requests('POST', '/api/system/rebuild-file-identities')).toHaveLength(0);
  });

  it('切换资料库仍可展开全站同步诊断，只有确认后才提交对账', async () => {
    renderOrganize(true);
    await screen.findByText('缺元数据的系列');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } });
    fireEvent.click(await screen.findByText(/KOReader.*1$/));
    expect(screen.getByRole('link', { name: 'sync.cbz' }).getAttribute('href')).toBe('/settings/koreader');
    const path = '/api/system/koreader/reconcile';
    stub.on('POST', path, {});
    fireEvent.click(screen.getByText(zhCN['organize.action.reconcile']));
    expect(screen.getByRole('dialog').textContent).toContain('全部资料库');
    expect(stub.requests('POST', path)).toHaveLength(0);
    fireEvent.click(screen.getByText(zhCN['modal.confirm']));
    expect(await screen.findByText(zhCN['organize.toast.koreaderQueued'])).toBeTruthy();
  });

  it('管理员点修复：提交刮削并重取报告', async () => {
    renderOrganize(true);
    stub.on('POST', '/api/series/7/scrape', scrapeResult('queued'));
    fireEvent.click(await screen.findByText(zhCN['organize.action.scrape'] as string));

    expect(await screen.findByText('已加入元数据审核队列，待确认字段 3 项')).toBeTruthy();
    expect(stub.requests('POST', '/api/series/7/scrape')).toHaveLength(1);
    expect(stub.requests('GET', '/api/health/report').filter(req => req.query.get('scope') !== 'site')).toHaveLength(2);
  });

  // 失败提示照 web/SPEC.md：服务端给了原因就只显示原因，拿不到响应时显示提交失败。
  it.each<[string, StubReply, string]>([
    ['服务端说明了原因', jsonResponse({ error: 'busy' }, { status: 409 }), 'busy'],
    ['断网', networkError(), zhCN['organize.toast.actionFailed'] as string],
  ])('修复被拒且%s时，提示只说一遍', async (_name, reply, shown) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderOrganize(true);
    stub.on('POST', '/api/series/7/scrape', reply);
    fireEvent.click(await screen.findByText(zhCN['organize.action.scrape'] as string));

    expect(await screen.findByText(shown)).toBeTruthy();
    expect(screen.queryByText('已加入元数据审核队列，待确认字段 3 项')).toBeNull();
  });

  it('修复的答复在切库之后才到：不弹提示，失效照发，重取的是切过去的那个库的报告', async () => {
    const { container } = renderOrganize(true);
    const scrape = Promise.withResolvers<Response>();
    stub
      .on('POST', '/api/series/7/scrape', () => scrape.promise)
      .on('GET', '/api/health/report', (req) => req.query.get('library_id') === '2'
        ? { summary: [{ type: 'empty_pages', severity: 'error', count: 1 }], issues: [{ type: 'empty_pages', severity: 'error', series_id: 9, series_name: '副库的问题系列' }], limit: 80 }
        : { summary: [{ type: 'missing_metadata', severity: 'warn', count: 1 }], issues: [ISSUE], limit: 80 });
    fireEvent.click(await screen.findByText(zhCN['organize.action.scrape'] as string));
    await waitFor(() => expect(stub.requests('POST', '/api/series/7/scrape')).toHaveLength(1));

    fireEvent.change(container.querySelector('select') as HTMLSelectElement, { target: { value: '2' } });
    expect((await screen.findAllByText('副库的问题系列')).length).toBeGreaterThan(0);
    const reads = stub.requests('GET', '/api/health/report').filter(req => req.query.get('scope') !== 'site').length;

    const [late] = stub.requests('POST', '/api/series/7/scrape');
    await act(async () => {
      scrape.resolve(jsonResponse(scrapeResult('queued')));
      await responseHandled(late);
    });
    // 切过库了，迟到的答复不再提示；刮削已经提交，声明的失效照发，报告重取一次，取的是下拉框里现在的副库。
    expect(screen.queryByText('已加入元数据审核队列，待确认字段 3 项')).toBeNull();
    await waitFor(() => expect(stub.requests('GET', '/api/health/report').filter(req => req.query.get('scope') !== 'site')).toHaveLength(reads + 1));
    const refetch = stub.requests('GET', '/api/health/report').filter(req => req.query.get('scope') !== 'site').at(-1)!;
    expect(refetch.query.get('library_id')).toBe('2');
    await act(async () => { await responseHandled(refetch); });
    expect(screen.getAllByText('副库的问题系列').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('缺元数据的系列')).toHaveLength(0);
  });
});
