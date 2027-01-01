/**
 * @vitest-environment jsdom
 *
 * 守「整屏都是管理动作的页面，普通用户既看不见入口，也进不去路由」：任务与日志、设置两屏要的
 * 接口全落在后端 isAdminOnlyPath 里，审核中心整屏只有裁决提案这一件事——采纳与驳回同样只给
 * 管理员。漏一道守卫就是整屏 403 或一排点了必失败的按钮，看着像系统坏了而不是没权限。
 * 判据必须问真的 App 路由表与真的 Layout 侧栏——复刻一份守卫逻辑来测，等于不测。
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { libraryView } from '../test/libraryFixtures';
import App from '../App';
import { PreferenceScope } from '../session/PreferenceScope';
import { AuthProvider } from './AuthProvider';
import { loadLocaleMessages } from '../i18n/LocaleProvider';
import { ToastProvider } from '../components/ToastProvider';
import { messages as zhCN } from '../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, type FetchStub } from '../test/fetchStub';

// 页面本身只用来认「进没进去」，替成标记避免为它们搭各自的数据依赖。
vi.mock('../pages/Dashboard', () => ({ default: () => <div>home-page</div> }));
vi.mock('../pages/LibraryDirectory', () => ({ default: () => <div>directory-page</div> }));
vi.mock('../pages/Ops', () => ({ default: () => <div>ops-page</div> }));
vi.mock('../pages/settings/SettingsMaintenancePage', () => ({ SettingsMaintenancePage: () => <div>tools-page</div> }));
vi.mock('../pages/Settings', () => ({ default: () => <div>settings-page</div> }));
vi.mock('../pages/ReviewCenter', () => ({ default: () => <div>reviews-page</div> }));

// jsdom 没有 EventSource；Layout 挂载即订阅 SSE，不替它整棵树都渲染不出来。
class FakeEventSource {
  static readonly CLOSED = 2;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close() {}
}

function statusOf(role: 'admin' | 'regular') {
  return {
    setup_required: false,
    authenticated: true,
    csrf_token: 'csrf',
    user: { id: role === 'admin' ? 1 : 2, username: role, role, display_name: role, must_change_password: false },
  };
}

let stub: FetchStub;

// 只替掉 HTTP 那一层：守卫的判定要跑真的 AuthProvider / App / Layout，换掉它们就等于不测本 bug。
// mockApi 对普通用户只注册他加载外壳时该打的接口，外壳一旦去问管理端点，就因为没注册应答而让用例失败。
function mockApi(role: 'admin' | 'regular') {
  stub = fetchStub();
  if (role === 'admin') stub.on('GET', /^\/api\//, {});
  stub.on('GET', '/api/auth/status', statusOf(role));
  stub.on('GET', '/api/libraries', []);
}

// 渲染放进 async act：act 等 React 把读桩、解析懒加载路由这些能做完的都做完才返回，冷 worker 里首次渲染整个
// 外壳的 CPU 因此不再挤在随后 findBy 的期限里——机器一忙，那一段就能耗光它。
async function renderApp(path: string) {
  await loadLocaleMessages('zh-CN');
  await act(async () => {
    render(
      <AuthProvider>
        <PreferenceScope>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <App />
            </MemoryRouter>
          </ToastProvider>
        </PreferenceScope>
      </AuthProvider>,
    );
  });
}

// 侧栏入口按可点的链接找：分组标题与页面标题也可能是同一串文字，只有 <a> 才是「点得到的入口」。
function sidebarLink(label: string) {
  return screen.queryAllByRole('link', { name: new RegExp(label) });
}

beforeAll(async () => {
  await Promise.all([loadLocaleMessages('en-US'), import('../pages/LibraryDirectory'), import('../pages/Preferences')]);
});
beforeEach(() => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN');
  vi.stubGlobal('EventSource', FakeEventSource);
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('管理端点撑起来的页面', () => {
  it('普通用户的侧边栏没有「任务与日志」与「系统设置」入口', async () => {
    mockApi('regular');
    await renderApp('/');
    await screen.findByText('home-page');

    expect(sidebarLink('任务与日志')).toHaveLength(0);
    expect(sidebarLink('系统设置')).toHaveLength(0);
    expect(sidebarLink('待办审核')).toHaveLength(0);

    expect(screen.queryByRole('button', { name: '管理与维护' })).toBeNull();
    // 反向判据：普通入口照旧在，别把侧栏整个关掉。
    expect(sidebarLink('首页').length).toBeGreaterThan(0);
    expect(sidebarLink('合集').length).toBeGreaterThan(0);
  });

  it('箭头只折叠库名，折叠侧栏后的资料库链接仍可进完整列表', async () => {
    mockApi('regular');
    stub.on('GET', '/api/libraries', [libraryView({ id: 3, name: 'Forest' })]);
    await renderApp('/');
    expect(screen.getByRole('link', { name: 'Forest' }).getAttribute('href')).toBe('/library/3');
    expect(screen.queryByRole('button', { name: 'Forest: 详情' })).toBeNull();
    expect(screen.queryByRole('button', { name: '添加新资料库' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '收起资料库' }));
    expect(sidebarLink('Forest')).toHaveLength(0);
    expect(screen.getByText('home-page')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '折叠侧边栏' }));
    const directory = screen.getByRole('link', { name: '资料库' });
    fireEvent.focus(directory);
    expect(screen.getByRole('tooltip').textContent).toBe('资料库');
    fireEvent.click(directory);
    expect(await screen.findByText('directory-page')).toBeTruthy();
    expect(directory.getAttribute('aria-current')).toBe('page');
  });

  it('普通用户直接输 /ops 会被送回首页，并被告知这是管理员页面', async () => {
    mockApi('regular');
    await renderApp('/ops');

    expect(await screen.findByText('home-page')).toBeTruthy();
    expect(screen.queryByText('ops-page')).toBeNull();
    expect(await screen.findByText(zhCN['auth.adminOnly.toast'] as string)).toBeTruthy();
  });

  it('普通用户走旧书签 /logs 也进不去任务与日志', async () => {
    mockApi('regular');
    await renderApp('/logs');

    expect(await screen.findByText('home-page')).toBeTruthy();
    expect(screen.queryByText('ops-page')).toBeNull();
  });

  it('普通用户直接输 /reviews 会被送回首页，并被告知这是管理员页面', async () => {
    mockApi('regular');
    await renderApp('/reviews');

    expect(await screen.findByText('home-page')).toBeTruthy();
    expect(screen.queryByText('reviews-page')).toBeNull();
    expect(await screen.findByText(zhCN['auth.adminOnly.toast'] as string)).toBeTruthy();
  });

  it('普通用户直接输 /settings 会被送回首页', async () => {
    mockApi('regular');
    await renderApp('/settings');

    expect(await screen.findByText('home-page')).toBeTruthy();
    expect(screen.queryByText('settings-page')).toBeNull();
  });

  it('普通用户加载外壳时不会去问管理端点', async () => {
    mockApi('regular');
    await renderApp('/');
    await screen.findByText('home-page');

    const requested = () => stub.calls.map((req) => req.path);
    await waitFor(() => expect(requested()).toContain('/api/libraries'));
    expect(requested().filter((url) => url.startsWith('/api/system/'))).toHaveLength(0);
  });

  it('管理员展开管理区后可见所有入口，重新进站保留选择', async () => {
    mockApi('admin');
    await renderApp('/ops');

    expect(await screen.findByText('ops-page')).toBeTruthy();
    expect(sidebarLink('任务与日志')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '管理与维护' }));
    expect(sidebarLink('任务与日志').length).toBeGreaterThan(0);
    expect(sidebarLink('系统设置').length).toBeGreaterThan(0);
    expect(sidebarLink('待办审核').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '管理与维护' })).toBeTruthy();

    cleanup();
    await renderApp('/settings');
    expect(await screen.findByText('settings-page')).toBeTruthy();
    expect(screen.getByRole('link', { name: '系统设置' }).getAttribute('aria-current')).toBe('page');

    cleanup();
    await renderApp('/reviews');
    expect(await screen.findByText('reviews-page')).toBeTruthy();
  });
});

it('未知地址保留提示并可打开资料库', async () => {
  mockApi('regular');
  await renderApp('/unknown/page');
  expect(screen.getByRole('alert').textContent).toContain('地址无效');
  await act(async () => { fireEvent.click(screen.getByRole('link', { name: '浏览资料库' })); });
  expect(await screen.findByText('directory-page')).toBeTruthy();
});

it('普通用户从账户菜单调整浏览与阅读偏好，系统设置只给管理员', async () => {
  mockApi('regular');
  await renderApp('/');
  fireEvent.click(screen.getByRole('button', { name: '账户' }));
  expect(sidebarLink('系统设置')).toHaveLength(0);
  await act(async () => { fireEvent.click(screen.getByRole('link', { name: '个人偏好' })); });
  expect(screen.getByRole('heading', { name: '个人偏好' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('资料库视图'), { target: { value: 'compact' } });
  fireEvent.change(screen.getByLabelText('阅读模式'), { target: { value: 'paged' } });
  cleanup();
  await renderApp('/preferences');
  expect(await screen.findByDisplayValue('紧凑')).toBeTruthy();
  expect(screen.getByDisplayValue('翻页')).toBeTruthy();
});

it('旧设备偏好只随首次登录的用户恢复，换人后不会覆盖', async () => {
  localStorage.setItem('manga_manager_library_view_mode', 'compact');
  localStorage.setItem('yomifolio_read_mode', '"paged"');
  localStorage.setItem('yomifolio_theme', 'paper');
  mockApi('regular');
  await renderApp('/preferences');
  expect(await screen.findByDisplayValue('紧凑')).toBeTruthy();
  expect(screen.getByDisplayValue('翻页')).toBeTruthy();
  expect(screen.getByDisplayValue('Paper')).toBeTruthy();
  cleanup();

  mockApi('admin');
  await renderApp('/preferences');
  expect(await screen.findByDisplayValue('大图')).toBeTruthy();
  expect(screen.getByDisplayValue('瀑布流')).toBeTruthy();
  expect(screen.getByDisplayValue('Midnight')).toBeTruthy();
  await act(async () => { fireEvent.change(screen.getByLabelText('界面语言'), { target: { value: 'en-US' } }); });
  expect(await screen.findByText('Personal preferences')).toBeTruthy();
  cleanup();

  mockApi('regular');
  await renderApp('/preferences');
  expect(await screen.findByDisplayValue('紧凑')).toBeTruthy();
  expect(screen.getByDisplayValue('Paper')).toBeTruthy();
  expect(screen.getByText('个人偏好')).toBeTruthy();
});

it('阅读分组的折叠选择在同账号重载后保留', async () => {
  mockApi('regular');
  await renderApp('/');
  fireEvent.click(screen.getByRole('button', { name: '我的阅读', expanded: true }));
  cleanup();
  await renderApp('/');
  expect(screen.getByRole('button', { name: '我的阅读' }).getAttribute('aria-expanded')).toBe('false');
});

it.each([
  [1, 1, '首扫 · 失败 · 1 / 4'],
  [1, 4, '首扫部分失败 · 4 / 4'],
  [4, 4, '首扫 · 失败 · 4 / 4'],
  [0, 4, '首扫 · 完成 · 4 / 4'],
] as const)('首个管理员自动进入建库预览，导航刷新失败后仅重试首扫，失败数 %i，处理数 %i', async (failures, processed, expected) => {
  mockApi('admin');
  stub.on('GET', '/api/auth/status', { setup_required: true, authenticated: false });
  stub.on('POST', '/api/auth/setup', { ...statusOf('admin'), account_committed: true, warnings: [] });
  await renderApp('/');
  await waitFor(() => expect(document.getElementById('setup-username')).toBeTruthy());
  for (const [id, value] of [['setup-username', 'admin'], ['setup-password', 'password1'], ['setup-confirm', 'password1']]) {
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  }
  await act(async () => { fireEvent.submit(document.querySelector('form')!); });
  await screen.findByText('home-page');
  await screen.findByText('预览系列与分卷');
  stub.on('POST', '/api/libraries', {
    ...libraryView({ id: 4, name: 'Forest' }), saved: true,
    initial_scan: { admitted: false }, warnings: ['initial_scan_not_admitted'],
  });
  stub.on('GET', '/api/libraries', jsonResponse({}, { status: 500 }));
  stub.on('POST', '/api/libraries/4/scan', { run_id: 42, outcome: 'started' });
  stub.on('GET', '/api/system/runs/42', {
    run_id: 42, task_id: 3, type: 'scan_library', scope: 'library', scope_id: 4,
    status: failures ? 'failed' : 'completed', current: processed, total: 4, metrics: { discovered_archives: 4, processed_archives: processed, failed_archives: failures },
  });
  await act(async () => { fireEvent.submit(document.getElementById('library-form-modal')!); });
  await screen.findByText('首扫未启动');
  await act(async () => { fireEvent.click(screen.getByText('启动首扫')); });
  await screen.findByText(expected);
  expect(screen.getByText('查看本次运行').getAttribute('href')).toBe('/ops?tab=tasks&run_id=42');
  expect(stub.requests('POST', '/api/libraries')).toHaveLength(1);
  expect(stub.requests('POST', '/api/libraries/4/scan')).toHaveLength(1);
});

it('普通用户不能通过建库事件进入首个管理员的建库引导', async () => {
  mockApi('regular');
  await renderApp('/');
  await screen.findByText('home-page');
  await act(async () => { window.dispatchEvent(new Event('yomifolio:open-add-library')); });
  expect(screen.queryByText('预览系列与分卷')).toBeNull();
});

it.each(['/maintenance', '/settings/maintenance'])('管理员从 %s 进入独立的维护工具', async path => {
  mockApi('admin');
  await renderApp(path);
  expect(await screen.findByText('tools-page')).toBeTruthy();
  expect(screen.queryByText('settings-page')).toBeNull();
});

it.each(['/maintenance', '/settings/maintenance'])('普通账号无法通过 %s 使用维护工具', async path => {
  mockApi('regular');
  await renderApp(path);
  expect(await screen.findByText('home-page')).toBeTruthy();
  expect(await screen.findByText(zhCN['auth.adminOnly.toast'] as string)).toBeTruthy();
  expect(sidebarLink('维护工具')).toHaveLength(0);
});
