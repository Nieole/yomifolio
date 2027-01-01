// @vitest-environment jsdom
/**
 * 守侧栏「资料库操作」里外壳自己发的请求：扫描（增量与强制）、清理；以及删掉资料库之后侧栏列表随之刷新。
 * 清理被迁移保护挡下时要说明原因，而不是一句笼统的「清理失败」。
 */
import { runSnapshot } from '../../test/fixtures';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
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
  stub.on('GET', '/api/system/config', { config: { scanner: { scan_profile: 'metadata_scan' } } });
  stub.on('GET', '/api/libraries', LIBRARIES);
  stub.on('GET', '/api/auth/status', ADMIN);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function PreviousPage() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Back</button>;
}

function mount() {
  render(<MemoryRouter initialEntries={['/library/2', '/library/1']}><LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}><ToastProvider><AuthProvider>
    <ApplicationSessionProvider identity="admin-1" isAdmin>
      <Routes><Route element={<Layout />}><Route path="*" element={<PreviousPage />} /></Route></Routes>
    </ApplicationSessionProvider>
  </AuthProvider></ToastProvider></LocaleProvider></MemoryRouter>);
}

async function chooseAction(label: string) {
  await screen.findByText('Comics');
  fireEvent.click(screen.getByRole('button', { name: 'Comics: 详情' }));
  if (label === '清理失效记录') fireEvent.click(screen.getByRole('button', { name: '更多维护操作' }));
  await screen.findByText(label);
  fireEvent.click(screen.getByRole('button', { name: label }));
}

async function confirm(label: string) {
  await screen.findByText(label);
  fireEvent.click(screen.getByRole('button', { name: label }));
}

it('queues an incremental scan and reports it queued', async () => {
  stub.on('POST', '/api/libraries/1/scan', jsonResponse({ run_id: 5, outcome: 'started' } satisfies LibraryRunStart, { status: 202 }));
  mount();
  await chooseAction('按当前策略检查变化');
  expect(await screen.findByText('扫描任务已提交。')).toBeTruthy();
  const [req] = stub.requests('POST', '/api/libraries/1/scan');
  expect(req.query.get('force')).toBe('false');
});

it('queues a forced scan after confirmation and shows the server message when it gives one', async () => {
  stub.on('POST', '/api/libraries/1/scan', jsonResponse({ run_id: 5, outcome: 'coalesced', message: '已并入排队中的增量扫描' } satisfies LibraryRunStart, { status: 202 }));
  mount();
  await chooseAction('全量重新扫描');
  await screen.findByText('确认执行');
  expect(stub.requests('POST', '/api/libraries/1/scan')).toEqual([]);
  await confirm('确认执行');
  expect(await screen.findByText('已并入排队中的增量扫描')).toBeTruthy();
  expect(stub.requests('POST', '/api/libraries/1/scan').map((req) => req.query.get('force'))).toEqual(['true']);
});

it('reports a failed scan', async () => {
  stub.on('POST', '/api/libraries/1/scan', networkError());
  mount();
  await chooseAction('按当前策略检查变化');
  expect(await screen.findByText('扫描指令下发失败')).toBeTruthy();
});

it('queues a cleanup after confirmation', async () => {
  stub.on('POST', '/api/libraries/1/cleanup', jsonResponse({ run_id: 6, outcome: 'started' } satisfies LibraryRunStart, { status: 202 }));
  mount();
  await chooseAction('清理失效记录');
  await confirm('确认清理');
  expect(await screen.findByText('清理任务已提交后台处理。')).toBeTruthy();
  expect(stub.requests('POST', '/api/libraries/1/cleanup')).toHaveLength(1);
});

it('explains a cleanup refused by relocation protection in the server\'s words', async () => {
  const explanation = '这个资料库处于迁移保护中，保留着缺失的记录；要恢复自动处理，请先显式恢复。';
  stub.on('POST', '/api/libraries/1/cleanup', jsonResponse(refusal('relocation_protected', explanation), { status: 409 }));
  mount();
  await chooseAction('清理失效记录');
  await confirm('确认清理');
  expect(await screen.findByText(explanation)).toBeTruthy();
  expect(screen.queryByText('清理指令下发失败')).toBeNull();
});

it('reports an unexpected cleanup failure generically', async () => {
  stub.on('POST', '/api/libraries/1/cleanup', jsonResponse(refusal('internal'), { status: 500 }));
  mount();
  await chooseAction('清理失效记录');
  await confirm('确认清理');
  expect(await screen.findByText('清理指令下发失败')).toBeTruthy();
});

it('drops a deleted library from the sidebar after confirmation', async () => {
  let libraries = LIBRARIES;
  stub.on('GET', '/api/libraries', () => libraries);
  stub.on('GET', '/api/libraries/1/removal-impact', { library_id: 1, name: 'Comics', path: '/comics', series: 0, books: 0, custom_fields: 0, progress: 0, relocation_protected: false });
  stub.on('DELETE', '/api/libraries/1', () => {
    libraries = [];
    return libraryDeletion({ deleted: true, library_id: 1 });
  });
  mount();
  await chooseAction('移除资料库');
  await screen.findByText('/comics');
  await confirm('确认移除');
  expect(await screen.findByText('资料库「Comics」已移除')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Comics: 详情' })).toBeNull());
  expect(stub.requests('DELETE', '/api/libraries/1')).toHaveLength(1);
});

it('puts restoration before browsing and keeps cleanup unavailable under protection', async () => {
  stub.on('GET', '/api/libraries', [libraryView({ id: 1, name: 'Comics', relocation_protected: true })]);
  mount();
  await screen.findByText('Comics');
  fireEvent.click(screen.getByRole('button', { name: 'Comics: 详情' }));
  expect(screen.getByText(zhCN['relocation.protection.explanation'])).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '查看异常并恢复自动处理' }));
  fireEvent.click(screen.getByRole('button', { name: '更多维护操作' }));
  expect(screen.queryByRole('button', { name: '清理失效记录' })).toBeNull();
  expect(screen.getByRole('button', { name: '迁移路径' })).toBeTruthy();
});

it('links each library scan to its own run', async () => {
  stub.on('GET', '/api/system/tasks', ({ query }) => {
    if (query.get('scope') !== 'library' || query.get('scope_id') !== '1' || query.get('type') !== 'scan_library') return [];
    return [83, 71].map(id => runSnapshot(id, { type: 'scan_library', scope: 'library', scope_id: 1 }));
  });
  mount();
  await chooseAction('扫描记录');
  for (const id of [83, 71]) {
    await screen.findByText(new RegExp('#' + id));
    const link = screen.getByRole('link', { name: new RegExp('#' + id) });
    expect(link.getAttribute('href')).toBe('/ops?tab=tasks&run_id=' + id);
  }
});

it('dismisses a pending confirmation on history navigation to another library', async () => {
  stub.on('GET', '/api/libraries', [...LIBRARIES, libraryView({ id: 2, name: 'Other' })]);
  mount();
  const back = await screen.findByText('Back');
  await chooseAction('全量重新扫描');
  await screen.findByText('确认执行');
  expect(screen.getByRole('button', { name: '确认执行' })).toBeTruthy();
  fireEvent.click(back);
  expect(screen.queryByRole('button', { name: '确认执行' })).toBeNull();
  expect(stub.requests('POST', /\/scan$/)).toEqual([]);
});

it.each([
  ['fast_scan', '快速扫描', '不读取归档元数据'],
  ['metadata_scan', '元数据扫描', '页数'],
  ['identity_scan', '身份扫描', '指纹'],
  ['repair_scan', '修复扫描', '强制处理'],
])('explains the active %s and cancels without starting a run', async (scan_profile, label, detail) => {
  stub.on('GET', '/api/system/config', { config: { scanner: { scan_profile } } });
  mount();
  await chooseAction('全量重新扫描');
  await screen.findByText('确认执行');
  const dialog = screen.getByRole('dialog');
  for (const text of ['Comics', label, detail, '所有', '磁盘']) expect(dialog.textContent).toContain(text);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(stub.requests('POST', /\/scan$/)).toEqual([]);
});

it('requires confirmation even on a routine check when repair forces all files', async () => {
  stub.on('GET', '/api/system/config', { config: { scanner: { scan_profile: 'repair_scan' } } });
  stub.on('POST', '/api/libraries/1/scan', jsonResponse({ run_id: 5, outcome: 'started' }, { status: 202 }));
  mount();
  await chooseAction('按当前策略检查变化');
  await screen.findByText('确认执行');
  expect((screen.getByRole('dialog')).textContent).toContain('强制处理');
  expect(stub.requests('POST', /\/scan$/)).toEqual([]);
  await confirm('确认执行');
  expect(await screen.findByText('扫描任务已提交。')).toBeTruthy();
  expect(stub.requests('POST', '/api/libraries/1/scan')[0].query.get('force')).toBe('false');
});

it('stops when the scan profile is unavailable', async () => {
  stub.on('GET', '/api/system/config', networkError());
  mount();
  await chooseAction('全量重新扫描');
  expect(await screen.findByText('无法确认当前扫描等级，未提交扫描。')).toBeTruthy();
  expect(stub.requests('POST', /\/scan$/)).toEqual([]);
});

it('shows the scope and permanent consequences before removing a library', async () => {
  stub.on('GET', '/api/libraries/1/removal-impact', { library_id: 1, name: 'Comics', path: '/comics', series: 2, books: 13, custom_fields: 0, progress: 1, relocation_protected: false });
  mount();
  await chooseAction('移除资料库');
  expect(await screen.findByText('/comics')).toBeTruthy();
  const dialog = screen.getByRole('dialog').textContent;
  for (const fact of ['系列 2', '书籍 13', '系列自定义字段 0', '阅读进度 1', '原文件保留在磁盘', '重新扫描无法恢复']) expect(dialog).toContain(fact);
  await confirm('取消');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('blocks incomplete impact and offers a fresh check', async () => {
  stub.on('GET', '/api/libraries/1/removal-impact', { library_id: 1, name: 'Comics', path: '/comics', series: 2, books: 13, relocation_protected: false });
  mount();
  await chooseAction('移除资料库');
  expect(await screen.findByText(/无法确认移除范围/)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '确认移除' }).disabled).toBe(true);
  stub.on('GET', '/api/libraries/1/removal-impact', { library_id: 1, name: 'Comics', path: '/comics', series: 2, books: 13, custom_fields: 0, progress: 1, relocation_protected: false });
  await confirm('重试');
  expect(await screen.findByText('/comics')).toBeTruthy();
});

it('routes a newly protected library to restoration even after confirmation', async () => {
  stub.on('GET', '/api/libraries/1/removal-impact', { library_id: 1, name: 'Comics', path: '/comics', series: 2, books: 13, custom_fields: 0, progress: 1, relocation_protected: false });
  stub.on('DELETE', '/api/libraries/1', jsonResponse(refusal('relocation_protected', '迁移保护中'), { status: 409 }));
  mount();
  await chooseAction('移除资料库');
  await screen.findByText('/comics');
  await confirm('确认移除');
  await screen.findByText(zhCN['restoration.open']);
  const recovery = screen.getByRole('link', { name: zhCN['restoration.open'] });
  expect(recovery.getAttribute('href')).toBe('/library/1?restoration=1');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '确认移除' }).disabled).toBe(true);
});
