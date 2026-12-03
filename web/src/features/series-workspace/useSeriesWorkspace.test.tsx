/**
 * @vitest-environment jsdom
 *
 * 守系列工作区：在本系列上执行的命令写完就重读上下文，页面显示的关系与失败任务是重读的结果；推送帧带来的刷新与
 * 自家的重读并发时只落地一次，命令拿到的是最后那次的结局。失败提示照规则：服务端给了原因就说原因，没给就说
 * 这个动作自己的失败文案。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, screen, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';

import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { fetchStub, jsonResponse, networkError, type FetchStub } from '../../test/fetchStub';
import { refusal } from '../../test/libraryFixtures';
import type { SeriesRelation } from '../../api/generated';
import { runSnapshot, seriesContext, seriesListItem, seriesPage, seriesRelation } from '../../test/fixtures';
import { useSeriesFailedTasks } from '../../pages/series-detail/hooks/useSeriesFailedTasks';
import { useSeriesRelations } from '../../pages/series-detail/hooks/useSeriesRelations';
import { useSeriesWorkspace } from './useSeriesWorkspace';

// 会话连接用的 EventSource 桩：push 经它发一帧服务端推送。
class Source {
  static current: Source | undefined;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}

function wrapper({ children }: PropsWithChildren) {
  return (
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <ApplicationSessionProvider identity="1:admin" isAdmin>{children}</ApplicationSessionProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}

const EXISTING = seriesRelation(5, 2, { target_series_name: '续作' });

// 服务端此刻记着的关系，命令改它，上下文按它应答。
let serverRelations: SeriesRelation[];
let stub: FetchStub;

beforeEach(() => {
  vi.stubGlobal('EventSource', Source);
  serverRelations = [EXISTING];
  stub = fetchStub().on('GET', '/api/series/1/context', () => seriesContext(1, { series: { library_id: 3 }, relations: serverRelations }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderWorkspace() {
  return renderHook(() => {
    const workspace = useSeriesWorkspace({ seriesId: '1' });
    return { workspace, relations: useSeriesRelations(workspace) };
  }, { wrapper });
}

describe('series workspace commands', () => {
  it('adding a relation shows the relations the server rereads', async () => {
    stub
      .on('GET', '/api/series/search', seriesPage([seriesListItem(7, { name: '外传' })]))
      .on('POST', '/api/series/1/relations', () => {
        serverRelations = [EXISTING, seriesRelation(6, 7, { target_series_name: '服务端记下的外传', relation_type: 'spinoff' })];
        return jsonResponse({ outcome: 'created', id: 6 }, { status: 201 });
      });
    const view = renderWorkspace();
    await waitFor(() => expect(view.result.current.workspace.relations).toEqual([EXISTING]));
    act(() => view.result.current.relations.onSearchChange('外传'));
    await waitFor(() => expect(view.result.current.relations.relationCandidates).toHaveLength(1));
    act(() => view.result.current.relations.onSelectTarget(7));
    act(() => view.result.current.relations.setRelationType('spinoff'));

    await act(async () => view.result.current.relations.addRelation());

    expect(stub.requests('POST', '/api/series/1/relations')[0].body).toEqual({ target_series_id: 7, relation_type: 'spinoff' });
    expect(view.result.current.workspace.relations).toEqual(serverRelations);
    expect(view.result.current.relations.selectedTargetId).toBeNull();
    expect(screen.getByText(zhCN['series.toast.relationAdded'])).toBeTruthy();
  });

  it('retyping and deleting a relation show what the server rereads after each', async () => {
    // 服务端改类型时顺带改了名字：页面画的是重读的结果，不是按请求意图修补的那一份。
    stub
      .on('PUT', '/api/relations/5', () => {
        serverRelations = [{ ...EXISTING, relation_type: 'prequel', target_series_name: '改名后的续作' }];
        return { id: 5 };
      })
      .on('DELETE', '/api/relations/5', () => {
        serverRelations = [];
        return { id: 5 };
      });
    const view = renderWorkspace();
    await waitFor(() => expect(view.result.current.workspace.relations).toEqual([EXISTING]));

    await act(async () => view.result.current.relations.updateRelation(EXISTING, 'prequel'));
    expect(stub.requests('PUT', '/api/relations/5')[0].body).toEqual({ relation_type: 'prequel' });
    expect(view.result.current.workspace.relations).toEqual([{ ...EXISTING, relation_type: 'prequel', target_series_name: '改名后的续作' }]);
    expect(screen.getByText(zhCN['series.toast.relationUpdated'])).toBeTruthy();

    await act(async () => view.result.current.relations.deleteRelation(EXISTING));
    expect(stub.requests('DELETE', '/api/relations/5')).toHaveLength(1);
    expect(view.result.current.workspace.relations).toEqual([]);
    expect(screen.getByText(zhCN['series.toast.relationDeleted'])).toBeTruthy();
  });

  it('retrying a failed task shows the failed tasks the server rereads', async () => {
    const retried = runSnapshot(31, { task_id: 11, type: 'scrape', message: '刮削失败', retryable: true });
    const stillFailing = runSnapshot(32, { task_id: 12, type: 'scan_series', message: '扫描失败', retryable: true });
    let failed = [retried, stillFailing];
    stub
      .on('GET', '/api/series/1/context', () => seriesContext(1, { failed_tasks: failed }))
      .on('POST', '/api/system/tasks/11/retry', () => {
        failed = [stillFailing];
        return {};
      });
    const view = renderHook(() => {
      const workspace = useSeriesWorkspace({ seriesId: '1' });
      return { workspace, failedTasks: useSeriesFailedTasks(workspace) };
    }, { wrapper });
    await waitFor(() => expect(view.result.current.workspace.failedTasks).toEqual([retried, stillFailing]));

    let retry!: Promise<void>;
    act(() => { retry = view.result.current.failedTasks.retry(11); });
    expect(view.result.current.failedTasks.retryingTaskId).toBe(11);
    await act(async () => retry);

    expect(stub.requests('POST', '/api/system/tasks/11/retry')).toHaveLength(1);
    expect(view.result.current.workspace.failedTasks).toEqual([stillFailing]);
    expect(view.result.current.failedTasks.retryingTaskId).toBeNull();
    expect(screen.getByText(zhCN['series.toast.retryTaskQueued'])).toBeTruthy();
  });

  it.each([
    ['lands', 'success'],
    ['fails', 'failure'],
  ] as const)('a push frame during the reread after a command lands once, and the command reports how the last reread %s', async (_name, last) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let committed = false;
    let pushed = false;
    // 写进去之后、推送到来之前发出的重读都卡住；推送之后的那次按用例应答。
    stub
      .on('GET', '/api/series/1/context', () => {
        if (committed && !pushed) return new Promise<never>(() => {});
        if (pushed && last === 'failure') return jsonResponse({ error: 'context unavailable' }, { status: 500 });
        return seriesContext(1, { series: { library_id: 3 }, relations: committed ? [] : [EXISTING] });
      })
      .on('DELETE', '/api/relations/5', () => {
        committed = true;
        return { id: 5 };
      });
    const view = renderWorkspace();
    await waitFor(() => expect(view.result.current.workspace.relations).toEqual([EXISTING]));
    const contextReads = () => stub.requests('GET', '/api/series/1/context');
    const before = contextReads().length;

    let deleting!: Promise<void>;
    act(() => { deleting = view.result.current.relations.deleteRelation(EXISTING); });
    await waitFor(() => expect(contextReads().length).toBeGreaterThan(before));
    act(() => {
      pushed = true;
      Source.current?.onmessage?.({ data: 'refresh:{}' });
    });
    await act(async () => deleting);

    // 推送之前发出的重读都被取代并中止，落地的只有推送之后的那一次。
    const reads = contextReads().slice(before);
    expect(reads.slice(0, -1).every((req) => req.signal?.aborted)).toBe(true);
    expect(reads.at(-1)?.signal?.aborted).toBe(false);
    if (last === 'success') {
      expect(view.result.current.workspace.relations).toEqual([]);
      expect(screen.getAllByText(zhCN['series.toast.relationDeleted'])).toHaveLength(1);
    } else {
      expect(view.result.current.workspace.relations).toEqual([EXISTING]);
      expect(screen.getAllByText(`${zhCN['series.toast.relationDeleted']} / ${zhCN['series.content.loadFailed']}`)).toHaveLength(1);
      expect(screen.queryByText(zhCN['series.toast.relationDeleted'])).toBeNull();
    }
  });

  it.each([
    ['the server gives a reason', () => jsonResponse(refusal('relation_not_found', '这条关联不存在，可能已被删除。'), { status: 404 }), '这条关联不存在，可能已被删除。'],
    ['the request never reaches the server', networkError(), null],
  ] as const)('a refused relation or retry command says why when %s, and leaves the projection alone', async (_name, reply, reason) => {
    stub
      .on('PUT', '/api/relations/5', reply)
      .on('DELETE', '/api/relations/5', reply)
      .on('POST', '/api/system/tasks/11/retry', reply);
    const view = renderHook(() => {
      const workspace = useSeriesWorkspace({ seriesId: '1' });
      return { workspace, relations: useSeriesRelations(workspace), failedTasks: useSeriesFailedTasks(workspace) };
    }, { wrapper });
    await waitFor(() => expect(view.result.current.workspace.relations).toEqual([EXISTING]));
    const reads = stub.requests('GET', '/api/series/1/context').length;

    await act(async () => view.result.current.relations.updateRelation(EXISTING, 'prequel'));
    await act(async () => view.result.current.relations.deleteRelation(EXISTING));
    await act(async () => view.result.current.failedTasks.retry(11));

    const shown = (fallback: string) => screen.getByText(reason ?? zhCN[fallback]);
    if (reason) expect(screen.getAllByText(reason)).toHaveLength(3);
    else {
      expect(shown('series.toast.relationUpdateFailed')).toBeTruthy();
      expect(shown('series.toast.relationDeleteFailed')).toBeTruthy();
      expect(shown('series.toast.retryTaskFailed')).toBeTruthy();
    }
    expect(stub.requests('GET', '/api/series/1/context')).toHaveLength(reads);
    expect(view.result.current.workspace.relations).toEqual([EXISTING]);
    expect(view.result.current.failedTasks.retryingTaskId).toBeNull();
  });

  it('a refused relation keeps the picked target so it can be added again', async () => {
    stub
      .on('GET', '/api/series/search', seriesPage([seriesListItem(7, { name: '外传' })]))
      .on('POST', '/api/series/1/relations', jsonResponse(refusal('series_not_found', '系列不存在。'), { status: 404 }));
    const view = renderWorkspace();
    await waitFor(() => expect(view.result.current.workspace.series).not.toBeNull());
    act(() => view.result.current.relations.onSearchChange('外传'));
    await waitFor(() => expect(view.result.current.relations.relationCandidates).toHaveLength(1));
    act(() => view.result.current.relations.onSelectTarget(7));

    await act(async () => view.result.current.relations.addRelation());

    expect(screen.getByText('系列不存在。')).toBeTruthy();
    expect(view.result.current.relations.selectedTargetId).toBe(7);
    expect(view.result.current.relations.isAdding).toBe(false);
  });
});
