// @vitest-environment jsdom
/**
 * 守侧栏「资料库操作」里外壳自己发的三个请求：扫描（增量与强制）、清理、AI 分组；以及删掉资料库之后侧栏列表随之刷新。
 * 清理被迁移保护挡下时要说明原因，而不是一句笼统的「清理失败」。
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Layout from '../Layout';
import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import type { LibraryRunStart } from '../../api/generated';
import { ToastProvider } from '../ToastProvider';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse, networkError, type FetchStub } from '../../test/fetchStub';
import { libraryDeletion, libraryView, refusal } from '../../test/libraryFixtures';

const LIBRARIES = [libraryView({ id: 1, name: 'Comics', path: '/comics' })];
const ADMIN = { authenticated: true, setup_required: false, csrf_token: 'csrf', user: { id: 1, username: 'admin', role: 'admin', display_name: 'Admin', must_change_password: false } };

let stub: FetchStub;

beforeEach(() => {
  vi.stubGlobal('EventSource', class { close() {} });
  // jsdom 不做布局；给资料库操作浮层一个可见的锚点，不在这里验证几何避让。
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON: () => ({}),
  });
  stub = fetchStub();
  stub.on('GET', /^\/api\//, {});
  stub.on('GET', '/api/libraries', LIBRARIES);
  stub.on('GET', '/api/auth/status', ADMIN);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function mount() {
  render(<MemoryRouter><LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}><ToastProvider><AuthProvider>
    <ApplicationSessionProvider identity="admin-1" isAdmin>
      <Routes><Route element={<Layout />}><Route path="*" element={<div>Page</div>} /></Route></Routes>
    </ApplicationSessionProvider>
  </AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>);
}

async function chooseAction(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'Comics: 详情' }));
  fireEvent.click(await screen.findByRole('button', { name: label }));
}

async function confirm(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: label }));
}

it('queues an incremental scan and reports it queued', async () => {
  stub.on('POST', '/api/libraries/1/scan', jsonResponse({ run_id: 5, outcome: 'started' } satisfies LibraryRunStart, { status: 202 }));
  mount();
  await chooseAction('重新扫描增量');
  expect(await screen.findByText('增量扫描任务已提交。')).toBeTruthy();
  const [req] = stub.requests('POST', '/api/libraries/1/scan');
  expect(req.query.get('force')).toBe('false');
});

it('queues a forced scan after confirmation and shows the server message when it gives one', async () => {
  stub.on('POST', '/api/libraries/1/scan', jsonResponse({ run_id: 5, outcome: 'coalesced', message: '已并入排队中的增量扫描' } satisfies LibraryRunStart, { status: 202 }));
  mount();
  await chooseAction('强制全量读取');
  expect(stub.requests('POST', '/api/libraries/1/scan')).toEqual([]);
  await confirm('确认执行');
  expect(await screen.findByText('已并入排队中的增量扫描')).toBeTruthy();
  expect(stub.requests('POST', '/api/libraries/1/scan').map((req) => req.query.get('force'))).toEqual(['true']);
});

it('reports a failed scan', async () => {
  stub.on('POST', '/api/libraries/1/scan', networkError());
  mount();
  await chooseAction('重新扫描增量');
  expect(await screen.findByText('扫描指令下发失败')).toBeTruthy();
});

it('queues a cleanup after confirmation', async () => {
  stub.on('POST', '/api/libraries/1/cleanup', jsonResponse({ run_id: 6, outcome: 'started' } satisfies LibraryRunStart, { status: 202 }));
  mount();
  await chooseAction('清理失效资源');
  await confirm('确认清理');
  expect(await screen.findByText('清理任务已提交后台处理。')).toBeTruthy();
  expect(stub.requests('POST', '/api/libraries/1/cleanup')).toHaveLength(1);
});

it('explains a cleanup refused by relocation protection in the server\'s words', async () => {
  const explanation = '这个资料库处于迁移保护中，保留着缺失的记录；要恢复自动处理，请先显式恢复。';
  stub.on('POST', '/api/libraries/1/cleanup', jsonResponse(refusal('relocation_protected', explanation), { status: 409 }));
  mount();
  await chooseAction('清理失效资源');
  await confirm('确认清理');
  expect(await screen.findByText(explanation)).toBeTruthy();
  expect(screen.queryByText('清理指令下发失败')).toBeNull();
});

it('reports an unexpected cleanup failure generically', async () => {
  stub.on('POST', '/api/libraries/1/cleanup', jsonResponse(refusal('internal'), { status: 500 }));
  mount();
  await chooseAction('清理失效资源');
  await confirm('确认清理');
  expect(await screen.findByText('清理指令下发失败')).toBeTruthy();
});

it('queues AI grouping after confirmation', async () => {
  stub.on('POST', '/api/libraries/1/ai-grouping', jsonResponse({ run_id: 9, outcome: 'started' } satisfies LibraryRunStart, { status: 202 }));
  mount();
  await chooseAction('AI 智能分组');
  await confirm('开始计算');
  expect(await screen.findByText('AI 智能分组审核任务已提交后台计算。')).toBeTruthy();
  expect(stub.requests('POST', '/api/libraries/1/ai-grouping')).toHaveLength(1);
});

it('explains an AI grouping refused because one is already running in the server\'s words', async () => {
  const explanation = '同样的任务已在运行，等它结束后再试。';
  stub.on('POST', '/api/libraries/1/ai-grouping', jsonResponse(refusal('task_already_running', explanation), { status: 409 }));
  mount();
  await chooseAction('AI 智能分组');
  await confirm('开始计算');
  expect(await screen.findByText(explanation)).toBeTruthy();
  expect(screen.queryByText(zhCN['layout.toast.aiGroupingFailed'])).toBeNull();
});

it('drops a deleted library from the sidebar after confirmation', async () => {
  let libraries = LIBRARIES;
  stub.on('GET', '/api/libraries', () => libraries);
  stub.on('DELETE', '/api/libraries/1', () => {
    libraries = [];
    return libraryDeletion({ deleted: true, library_id: 1 });
  });
  mount();
  await chooseAction('删除此资料库');
  await confirm('确认删除');
  expect(await screen.findByText('资料库「Comics」已删除')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Comics: 详情' })).toBeNull());
  expect(stub.requests('DELETE', '/api/libraries/1')).toHaveLength(1);
});
