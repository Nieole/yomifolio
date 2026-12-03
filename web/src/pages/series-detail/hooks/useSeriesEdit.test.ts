/**
 * @vitest-environment jsdom
 *
 * 本文件守卫「编辑框里的内容归用户」：后台刷新不得顶掉未保存的输入，保存必须带回表单长出来的
 * 那个版本、被拒时输入原样留着。破了的话，用户刚敲的简介与标签被服务端版本悄悄顶掉，或版本跟着
 * 后台刷新走、服务端查不出冲突，后写的照旧静默覆盖先写的。
 */

import { createElement, type PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { ApplicationSessionProvider, useLibraryInvalidation } from '../../../session/ApplicationSessionProvider';

import { fetchStub, hang, jsonResponse, networkError, responseHandled, type FetchStub } from '../../../test/fetchStub';
import type { SeriesContextResponse } from '../../../api/generated';
import { seriesContext } from '../../../test/fixtures';
import { refusal } from '../../../test/libraryFixtures';
import { useSeriesContext } from '../../../features/series-context/useSeriesContext';
import { useSeriesEdit } from '../../../features/series-metadata/useSeriesEdit';

// 服务端此刻的简介，用例可在两次取数之间改它，模拟刮削应用提案后值真的变了。
let serverSummary = new Map<number, string>();
// 服务端此刻的元数据版本，随内容一起变。
let serverVersion = new Map<number, string>();
// 这些系列的上下文里元数据版本是空的：详情载入降级、将来某个新入口忘了带都是这个形状。
let versionMissing = new Set<number>();

function contextOf(seriesId: number): SeriesContextResponse {
  return seriesContext(seriesId, {
    series: { title: `系列${seriesId}标题`, summary: serverSummary.get(seriesId) ?? `系列${seriesId}简介` },
    tags: [{ id: seriesId, name: `标签${seriesId}` }],
    authors: [{ id: seriesId, name: `作者${seriesId}`, role: 'author' }],
    metadata_version: versionMissing.has(seriesId) ? '' : (serverVersion.get(seriesId) ?? `v1-${seriesId}`),
  });
}

let stub: FetchStub;

// 每次取数都新建一份响应对象：内容可以一模一样，引用一定是新的——这正是触发表单重置的东西。
// 编辑器打开时取的全量标签与作者也在这里应答。
function stubServer(): FetchStub {
  return fetchStub()
    .on('GET', /^\/api\/series\/\d+\/context$/, (req) => contextOf(Number(/^\/api\/series\/(\d+)\/context$/.exec(req.path)?.[1])))
    .on('GET', '/api/tags/all', [{ id: 90, name: '全库标签' }])
    .on('GET', '/api/authors/all', [{ id: 91, name: '全库作者', role: 'author' }]);
}

/** saves 列出发出的保存请求的请求体。 */
function saves(): Record<string, unknown>[] {
  return stub.requests('PUT', /^\/api\/series\/info\/\d+$/).map((req) => req.body as Record<string, unknown>);
}

/** 等所有已解决的取数落到状态上。 */
async function flush() {
  await act(async () => {
    // eslint-disable-next-line no-restricted-syntax -- 桩同步应答，读响应与落状态都在这一轮宏任务内完成。
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

// 会话连接用的 EventSource 桩：后台刷新多半直接调会话的失效入口，要模拟服务端推送时经 current 发一帧。
class Source {
  static current: Source | undefined;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Source.current = this; }
  close() {}
}

function SessionWrapper({ children }: PropsWithChildren) {
  return createElement(ApplicationSessionProvider, { identity: '1:regular', isAdmin: false }, children);
}

function renderEditor(seriesId: string, showToast: (message: string, level: 'success' | 'error') => void = vi.fn()) {
  vi.stubGlobal('EventSource', Source);
  return renderHook(
    ({ id }: { id: string }) => {
      const ctx = useSeriesContext({ seriesId: id });
      const edit = useSeriesEdit({
        seriesId: id,
        series: ctx.series,
        tags: ctx.tags,
        authors: ctx.authors,
        links: ctx.links,
        metadataVersion: ctx.metadataVersion,
        reload: ctx.reload,
        showToast,
        t: (key: string) => key,
      });
      return { ctx, edit, invalidate: useLibraryInvalidation() };
    },
    { initialProps: { id: seriesId }, wrapper: SessionWrapper },
  );
}

/** 后台任务完成后会话推进全局刷新水位，打开着的系列页随之静默重取。 */
function backgroundRefresh(result: { current: { invalidate: () => void } }) {
  act(() => result.current.invalidate());
}

beforeEach(() => {
  serverSummary = new Map();
  serverVersion = new Map();
  versionMissing = new Set();
  stub = stubServer();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useSeriesEdit 表单重置', () => {
  it('编辑中后台任务完成触发刷新，用户敲进去的内容原样留着', async () => {
    const { result } = renderEditor('1');
    await flush();

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();
    act(() => {
      result.current.edit.onFormChange('summary', '用户正在写的新简介');
      result.current.edit.onFormChange('tagsInput', ['用户加的标签']);
    });

    // 扫描、刮削、封面重建等任一后台任务完成，都会走到这一步。
    backgroundRefresh(result);
    await flush();

    expect(result.current.edit.editForm.summary).toBe('用户正在写的新简介');
    expect(result.current.edit.editForm.tagsInput).toEqual(['用户加的标签']);
    // 用户在编辑期间点过的锁也是编辑内容的一部分，同样不能被刷新抹掉。
    expect(result.current.edit.lockedFields.has('summary')).toBe(true);
    expect(result.current.edit.isEditing).toBe(true);
  });

  it('非编辑态下后台刷新仍把表单同步到服务端最新值', async () => {
    const { result } = renderEditor('1');
    await flush();
    expect(result.current.edit.editForm.summary).toBe('系列1简介');

    serverSummary.set(1, '刮削应用提案后的简介');
    backgroundRefresh(result);
    await flush();

    expect(result.current.edit.editForm.summary).toBe('刮削应用提案后的简介');
  });

  it('编辑中切到另一个系列，表单换成新系列的值', async () => {
    const { result, rerender } = renderEditor('1');
    await flush();

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();
    act(() => {
      result.current.edit.onFormChange('summary', '写给系列1的简介');
    });

    // 切系列时上下文会先清空再填上新值，表单必须跟到新系列，不能因为「正在编辑」留着上一个系列的内容。
    rerender({ id: '2' });
    await flush();

    expect(result.current.edit.editForm.title).toBe('系列2标题');
    expect(result.current.edit.editForm.summary).toBe('系列2简介');
    expect(result.current.edit.editForm.tagsInput).toEqual(['标签2']);
    expect(result.current.edit.editForm.authorsInput).toEqual([{ name: '作者2', role: 'author' }]);
  });
});

describe('useSeriesEdit 编辑器候选', () => {
  it('进入编辑时取全量标签与作者，其中一个取不到时另一个照常可选', async () => {
    stub.on('GET', '/api/tags/all', jsonResponse({ error: 'tags unavailable' }, { status: 500 }));
    const { result } = renderEditor('1');
    await flush();
    expect(stub.requests('GET', '/api/authors/all')).toHaveLength(0);

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();

    expect(result.current.edit.allTags).toEqual([]);
    expect(result.current.edit.allAuthors).toEqual([{ id: 91, name: '全库作者', role: 'author' }]);
  });
});

describe('useSeriesEdit 候选取数的生命周期', () => {
  it('退出编辑时中止还在途的标签与作者读取，迟到的候选不落地', async () => {
    const lateTags = Promise.withResolvers<unknown>();
    stub.on('GET', '/api/tags/all', () => lateTags.promise).on('GET', '/api/authors/all', () => new Promise(() => {}));
    const { result } = renderEditor('1');
    await flush();
    act(() => result.current.edit.setIsEditing(true));
    await flush();

    act(() => result.current.edit.setIsEditing(false));
    const reads = [...stub.requests('GET', '/api/tags/all'), ...stub.requests('GET', '/api/authors/all')];
    expect(reads.map((req) => req.signal?.aborted)).toEqual([true, true]);
    await act(async () => {
      lateTags.resolve([{ id: 90, name: '全库标签' }]);
      await responseHandled(reads[0]);
    });
    expect(result.current.edit.allTags).toEqual([]);
  });
});

/** 造一个 409 应答，模拟服务端认出「编辑期间有人改过」。 */
function conflictResponse(currentVersion: string) {
  return jsonResponse(refusal('series_metadata_changed', 'conflict', { current_version: currentVersion }), { status: 409 });
}

describe('useSeriesEdit 并发保存', () => {
  it('the draft uses edit values and preserves explicit clears in its save request', async () => {
    stub.on('PUT', '/api/series/info/1', {});
    const { result } = renderEditor('1');
    await flush();
    expect(result.current.edit.editForm.summary).toBe('系列1简介');
    act(() => result.current.edit.setIsEditing(true));
    act(() => {
      result.current.edit.onFormChange('summary', '');
      result.current.edit.onFormChange('rating', 0);
      result.current.edit.onFormChange('tagsInput', []);
    });
    await act(async () => result.current.edit.save());
    const [req] = stub.requests('PUT', '/api/series/info/1');
    expect(req.headers.get('Content-Type')).toBe('application/json');
    expect(saves()[0]).toMatchObject({ summary: '', rating: 0, tags: [] });
  });

  it('a failed production context refresh preserves the committed save and exposes its warning', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stub.on('PUT', '/api/series/info/1', {});
    const showToast = vi.fn();
    const { result } = renderEditor('1', showToast);
    await flush();
    act(() => result.current.edit.setIsEditing(true));
    act(() => result.current.edit.onFormChange('summary', 'Committed edit'));
    stub.on('GET', '/api/series/1/context', jsonResponse({ error: 'context unavailable' }, { status: 500 }));
    await act(async () => result.current.edit.save());
    expect(saves()[0]).toMatchObject({ summary: 'Committed edit' });
    expect(result.current.edit.isEditing).toBe(false);
    expect(showToast).toHaveBeenCalledWith('series.toast.savedRefreshFailed', 'error');
    expect(result.current.ctx.error).not.toBeNull();
  });

  it('保存之后的刷新被服务端推送打断、最后那次刷新失败时，照样提示已保存但刷新失败', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stub.on('PUT', '/api/series/info/1', {});
    const showToast = vi.fn();
    const { result } = renderEditor('1', showToast);
    await flush();
    act(() => result.current.edit.setIsEditing(true));
    act(() => result.current.edit.onFormChange('summary', 'Committed edit'));
    // 推送到来之前发出的刷新都卡住，之后发出的都失败。
    let pushed = false;
    stub.on('GET', '/api/series/1/context', (req) => (pushed ? jsonResponse({ error: 'context unavailable' }, { status: 500 }) : hang()(req)));
    const contextReads = () => stub.requests('GET', '/api/series/1/context').length;
    const loaded = contextReads();

    let saving!: Promise<void>;
    act(() => { saving = result.current.edit.save(); });
    await waitFor(() => expect(contextReads()).toBeGreaterThan(loaded));
    act(() => {
      pushed = true;
      Source.current?.onmessage?.({ data: 'refresh:{"series_id":1}' });
    });
    await act(async () => { await saving; });

    expect(saves()[0]).toMatchObject({ summary: 'Committed edit' });
    expect(result.current.edit.isEditing).toBe(false);
    expect(showToast).toHaveBeenCalledWith('series.toast.savedRefreshFailed', 'error');
    expect(showToast).not.toHaveBeenCalledWith(expect.stringContaining('series.toast.saveFailed'), 'error');
  });

  it('保存带回表单长出来的那个版本，编辑期间的后台刷新不改这个基线', async () => {
    stub.on('PUT', '/api/series/info/1', {});
    const { result } = renderEditor('1');
    await flush();

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();
    act(() => {
      result.current.edit.onFormChange('summary', '我写的简介');
    });

    // 编辑期间别人改了这个系列，后台刷新把上下文换成了新内容与新版本。
    serverSummary.set(1, '别人写的简介');
    serverVersion.set(1, 'v2-1');
    backgroundRefresh(result);
    await flush();

    await act(async () => {
      await result.current.edit.save();
    });

    // 必须还是打开编辑器时那一版。跟着刷新走就等于替用户认领了别人的改动，
    // 服务端查不出冲突，后写的照旧静默覆盖先写的。
    expect(saves()[0]).toMatchObject({ expected_version: 'v1-1' });
  });

  it('服务端报冲突时保存不落地，弹窗与用户敲进去的内容原样留着', async () => {
    stub.on('PUT', '/api/series/info/1', conflictResponse('v2-1'));
    const showToast = vi.fn();
    const { result } = renderEditor('1', showToast);
    await flush();

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();
    act(() => {
      result.current.edit.onFormChange('summary', '用户敲了半天的简介');
      result.current.edit.onFormChange('tagsInput', ['用户加的标签']);
    });

    await act(async () => {
      await result.current.edit.save();
    });

    expect(result.current.edit.hasConflict).toBe(true);
    expect(result.current.edit.isEditing).toBe(true);
    expect(result.current.edit.editForm.summary).toBe('用户敲了半天的简介');
    expect(result.current.edit.editForm.tagsInput).toEqual(['用户加的标签']);
    expect(showToast).toHaveBeenCalledWith('series.toast.saveConflict', 'error');
  });

  it('别的原因的 409 按保存失败提示，不当成元数据冲突', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stub.on('PUT', '/api/series/info/1', jsonResponse(refusal('relocation_protected', '迁移保护中'), { status: 409 }));
    const showToast = vi.fn();
    const { result } = renderEditor('1', showToast);
    await flush();
    act(() => result.current.edit.setIsEditing(true));
    await flush();

    await act(async () => {
      await result.current.edit.save();
    });

    expect(result.current.edit.hasConflict).toBe(false);
    expect(showToast).toHaveBeenCalledWith('series.toast.saveFailed: 迁移保护中', 'error');
  });

  it('看过冲突提示后再存一次，以服务端最新版本为基线覆盖', async () => {
    let saveAttempts = 0;
    stub.on('PUT', '/api/series/info/1', () => (saveAttempts++ === 0 ? conflictResponse('v2-1') : {}));
    const { result } = renderEditor('1');
    await flush();

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();
    act(() => {
      result.current.edit.onFormChange('summary', '我写的简介');
    });

    await act(async () => {
      await result.current.edit.save();
    });
    expect(result.current.edit.hasConflict).toBe(true);

    await act(async () => {
      await result.current.edit.save();
    });
    await flush();

    expect(saves()[1]).toMatchObject({ expected_version: 'v2-1', summary: '我写的简介' });
    expect(result.current.edit.isEditing).toBe(false);
    expect(result.current.edit.hasConflict).toBe(false);
  });

  it('拿不到元数据版本时不保存，请求根本不发出去', async () => {
    // 带空版本发出去，服务端就跳过并发校验、后写的静默覆盖先写的，界面上那句「有人改过了」
    // 再也不会出现——用户以为自己受着保护。拿不到版本就不让存，把失效摆到明面上。
    const showToast = vi.fn();
    versionMissing.add(1);
    const { result } = renderEditor('1', showToast);
    await flush();

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();
    act(() => {
      result.current.edit.onFormChange('summary', '我写的简介');
    });

    await act(async () => {
      await result.current.edit.save();
    });

    expect(saves()).toHaveLength(0);
    expect(showToast).toHaveBeenCalledWith('series.toast.saveNoVersion', 'error');
    // 保存没成功，编辑态与用户敲进去的内容都得留着。
    expect(result.current.edit.isEditing).toBe(true);
    expect(result.current.edit.editForm.summary).toBe('我写的简介');
  });

  it('没人插队时保存照常成功，不留冲突态', async () => {
    stub.on('PUT', '/api/series/info/1', {});
    const { result } = renderEditor('1');
    await flush();

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();
    act(() => {
      result.current.edit.onFormChange('summary', '我写的简介');
    });

    await act(async () => {
      await result.current.edit.save();
    });
    await flush();

    expect(saves()[0]).toMatchObject({ expected_version: 'v1-1', summary: '我写的简介' });
    expect(result.current.edit.isEditing).toBe(false);
    expect(result.current.edit.hasConflict).toBe(false);
  });

  it.each([
    ['服务端拒绝时提示它给的原因', jsonResponse({ error: '标题过长' }, { status: 400 }), 'series.toast.saveFailed: 标题过长'],
    ['请求没到服务端时提示本地化的兜底文案', networkError(), 'series.toast.saveFailed: series.toast.saveFailed'],
  ])('%s，编辑态与输入原样留着', async (_name, reply, toast) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stub.on('PUT', '/api/series/info/1', reply);
    const showToast = vi.fn();
    const { result } = renderEditor('1', showToast);
    await flush();

    act(() => {
      result.current.edit.setIsEditing(true);
    });
    await flush();
    act(() => {
      result.current.edit.onFormChange('summary', '我写的简介');
    });

    await act(async () => {
      await result.current.edit.save();
    });

    expect(showToast).toHaveBeenCalledWith(toast, 'error');
    expect(result.current.edit.hasConflict).toBe(false);
    expect(result.current.edit.isEditing).toBe(true);
    expect(result.current.edit.editForm.summary).toBe('我写的简介');
  });
});
