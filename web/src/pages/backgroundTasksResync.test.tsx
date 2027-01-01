/**
 * @vitest-environment jsdom
 *
 * 守任务中心自己纠正丢帧：推来的帧接不上上一帧就整份重拉，接得上就一个请求都不多发。
 * 丢掉的那一帧若恰好是终态，界面会一直停在过期的进度上——轮询降到 60s 之后更是如此。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ApplicationSessionProvider } from '../session/ApplicationSessionProvider';
import type { RunPush } from '../api/generated';
import { ToastProvider } from '../components/ToastProvider';
import { fetchStub, type FetchStub } from '../test/fetchStub';
import BackgroundTasks from './BackgroundTasks';
import Ops from './Ops';

// 词条只要能渲染出来即可：本文件断言的是发了几个请求，与译文无关。
// 这一份必须是**同一个对象**：取数闭包把 t 收在依赖里，每次渲染换一个新的会让 effect 反复重挂，
// 页面于是自己给自己刷起请求来，而那正是本文件要数的东西。
const i18n = vi.hoisted(() => ({
  t: (key: string) => key,
  locale: 'zh-CN',
  formatDateTime: (value: string) => value,
  formatRelativeTime: (value: string) => value,
}));

vi.mock('../i18n/LocaleProvider', () => ({ useI18n: () => i18n }));

class Source {
  static CLOSED = 2;
  static instances: Source[] = [];
  readyState = 0;
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { Source.instances.push(this); }
  close() {}
}

const EMPTY_LIVE = { active: 0, queued: 0, slots: 2, paused: false, paused_all: false, runs: [] };

function push(frame: RunPush) {
  act(() => {
    Source.instances.at(-1)?.onmessage?.({ data: 'run_live:' + JSON.stringify(frame) });
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Source.instances = [];
});

describe('任务中心的序号缺口', () => {
  let stub: FetchStub;
  // seen 是上一次清点时已收到的请求数；since() 只列它之后新发的请求路径。
  let seen = 0;
  const since = () => stub.calls.slice(seen).map((req) => req.path);

  async function renderPage() {
    vi.stubGlobal('EventSource', Source);
    stub = fetchStub();
    stub.on('GET', '/api/system/tasks/live', EMPTY_LIVE);
    stub.on('GET', '/api/system/tasks/summary', []);
    render(
      <ToastProvider>
        <MemoryRouter>
          <ApplicationSessionProvider identity="1:admin" isAdmin><BackgroundTasks /></ApplicationSessionProvider>
        </MemoryRouter>
      </ToastProvider>,
    );
    // 进页面先各取一次：实况帧与任务清单。
    await waitFor(() => expect(stub.calls).toHaveLength(2));
    seen = stub.calls.length;
  }

  it('接得上上一帧就一个请求都不多发 —— 序号本来就会跳号', async () => {
    await renderPage();

    push({ sequence: 811, prev: 0, live: { active: 1, queued: 0, slots: 2, paused: false, paused_all: false } });
    // 中间那几号被节流水位吞掉了，从没送出来过：链是接着的，不是缺口。
    push({ sequence: 900, prev: 811, live: { active: 2, queued: 0, slots: 2, paused: false, paused_all: false } });

    expect(since()).toEqual([]);
  });

  it('接不上就整份重拉一次：实况帧与任务清单各取一遍', async () => {
    await renderPage();

    push({ sequence: 811, prev: 0, live: { active: 1, queued: 0, slots: 2, paused: false, paused_all: false } });
    expect(since()).toEqual([]);

    // 手里是 811，来的这一帧却说它前面是 813 —— 中间掉了东西。
    push({ sequence: 814, prev: 813, live: { active: 0, queued: 0, slots: 2, paused: false, paused_all: false } });

    await waitFor(() => {
      expect(since()).toContain('/api/system/tasks/live');
      expect(since()).toContain('/api/system/tasks/summary');
    });
  });

  it('重拉过一次之后，接得上的下一帧不再重拉', async () => {
    await renderPage();

    push({ sequence: 811, prev: 0, live: { active: 1, queued: 0, slots: 2, paused: false, paused_all: false } });
    push({ sequence: 814, prev: 813, live: { active: 0, queued: 0, slots: 2, paused: false, paused_all: false } });
    await waitFor(() => expect(since()).not.toEqual([]));
    seen = stub.calls.length;

    push({ sequence: 815, prev: 814, live: { active: 1, queued: 0, slots: 2, paused: false, paused_all: false } });
    expect(since()).toEqual([]);
  });
});

it('opens the requested attempt with its outcome and known targets, without inventing failure details', async () => {
  vi.stubGlobal('EventSource', Source);
  const stub = fetchStub();
  stub.on('GET', '/api/system/tasks/live', EMPTY_LIVE);
  stub.on('GET', '/api/system/tasks/summary', []);
  stub.on('GET', '/api/system/runs/42', {
    run_id: 42, task_id: 5, type: 'transfer_external_library', scope: 'library', scope_id: 7,
    status: 'completed', params: { committed_book_ids: '22' }, metrics: { transferred_files: 1, failed: 1 }, current: 2, total: 2,
    can_pause: false, can_cancel: false, retryable: false,
  });
  stub.on('GET', '/api/system/runs/42/events', { run_id: 42, phases: [], events: [] });
  stub.on('GET', '/api/system/runs/42/samples', { run_id: 42, samples: [] });
  await act(async () => { render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/ops?tab=tasks&run_id=42']}>
        <ApplicationSessionProvider identity="1:admin" isAdmin><Ops /></ApplicationSessionProvider>
      </MemoryRouter>
    </ToastProvider>,
  ); });
  expect(await screen.findByText('logs.task.noEvents')).toBeTruthy();
  expect(screen.getByText('logs.task.partial')).toBeTruthy();
  expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(expect.arrayContaining(['/library/7', '/reader/22']));
  expect(screen.queryByText('common.retry')).toBeNull();
  expect(screen.queryByText('logs.task.failedItems')).toBeNull();
});
