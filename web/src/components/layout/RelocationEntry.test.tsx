// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { fetchStub, type FetchStub } from '../../test/fetchStub';
import { libraryView } from '../../test/libraryFixtures';
import type { ReactElement } from 'react';
import { RelocationEntry } from './RelocationEntry';

vi.mock('../../i18n/LocaleProvider', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
let stub: FetchStub;
beforeEach(() => { stub = fetchStub(); });
afterEach(cleanup);
// answerGets 按完整 URL（路径加查询串）应答 GET。
function answerGets(reply: (url: string) => unknown) {
  stub.on('GET', /^\/api\//, (req) => reply(req.url.pathname + req.url.search));
}
const gets = () => stub.requests('GET', /^\/api\//).map((req) => req.url.pathname + req.url.search);
// 两个弹窗都是懒加载的，渲染前先把模块载好：等待期限只该覆盖弹窗读数据、渲染，不该替测试环境等 Vite
// 现场转换并执行整棵模块——机器一忙，单这一步就耗光 findBy 的期限，页面一直停在 common.loading。
beforeAll(async () => {
  await Promise.all([import('./RelocationModal'), import('./RestorationModal')]);
});
// 打开弹窗的渲染放进 async act：模块已载好，懒加载在 act 里就解析，不会先提交 Suspense 后备、再按 React 的
// FALLBACK_THROTTLE_MS 节流空等才揭示；冷 worker 里首次渲染弹窗的 CPU 也不再挤在随后 findBy 的期限里。
async function renderEntry(ui: ReactElement) {
  await act(async () => {
    render(ui);
  });
}

it('opens the requested historical plan instead of the latest, and dismisses the deep link', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : {
    id: 12, library_id: 4, source_root: '/old', target_root: '/historical', status: 'checked', samples: [],
    series_count: 0, book_count: 0, blocker_count: 0, anomaly_count: 0, policy_count: 0,
  });
  await renderEntry(<MemoryRouter initialEntries={['/library/4?relocation_plan=12']}><RelocationEntry isAdmin libraries={[libraryView({ id: 4, name: 'Books', path: '/current' })]} selectedID={null} onClose={vi.fn()} /></MemoryRouter>);
  await screen.findByText('relocation.checkedHint');
  expect(gets()).toContain('/api/relocation-plans/12');
  expect(gets().some((url) => url.includes('latest'))).toBe(false);
  expect((screen.getByDisplayValue('/historical') as HTMLInputElement).value).toBe('/historical');
  fireEvent.click(screen.getByText('relocation.close'));
  await waitFor(() => expect(screen.queryByText('relocation.checkedHint')).toBeNull());
  expect(stub.requests('POST', /^\/api\//)).toEqual([]);
});

it('does not load host paths for a regular user opening a deep link', () => {
  render(<MemoryRouter initialEntries={['/library/4?relocation_plan=12']}><RelocationEntry isAdmin={false} libraries={[libraryView({ id: 4, name: 'Books', path: '/current' })]} selectedID={null} onClose={vi.fn()} /></MemoryRouter>);
  expect(stub.calls).toEqual([]);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens an edit redirect with only the proposed root and leaves the checked plan uncommittable until rechecked', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : {
    id: 12, library_id: 4, source_root: '/old', target_root: '/historical', status: 'checked', samples: [],
    series_count: 1, book_count: 2, blocker_count: 0, anomaly_count: 0, policy_count: 0,
  });
  await renderEntry(<MemoryRouter><RelocationEntry isAdmin libraries={[libraryView({ id: 4, name: 'Books', path: '/old' })]} selectedID={4} initialTarget="/proposed" onClose={vi.fn()} /></MemoryRouter>);
  await screen.findByDisplayValue('/proposed');
  expect((screen.getByText('relocation.commit') as HTMLButtonElement).disabled).toBe(true);
  expect(stub.requests('POST', /^\/api\//)).toEqual([]);
});

it('routes an administrator restoration deep link to the exact restoration check', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : url.endsWith('/40') ? { id: 40, purpose: 'restoration', protection_id: 30, library_id: 4, status: 'checked', samples: [], anomaly_count: 0, blocker_count: 0 } : { protection: { operation_id: 30, scan_mode: 'watch', scan_interval: 20, scan_formats: 'cbz' } });
  await renderEntry(<MemoryRouter initialEntries={['/library/4?restoration_plan=40']}><RelocationEntry isAdmin libraries={[libraryView({ id: 4, name: 'Books', path: '/current', relocation_protected: true })]} selectedID={null} onClose={vi.fn()} /></MemoryRouter>);
  await screen.findByRole('button', { name: 'restoration.release' });
  expect(gets()).toContain('/api/relocation-plans/40');
  expect(screen.queryByText('relocation.commit')).toBeNull();
  fireEvent.click(screen.getByText('relocation.close'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('never loads restoration facts for regular users', () => {
  render(<MemoryRouter initialEntries={['/library/4?restoration=1']}><RelocationEntry isAdmin={false} libraries={[libraryView({ id: 4, name: 'Books', path: '/current', relocation_protected: true })]} selectedID={null} onClose={vi.fn()} /></MemoryRouter>);
  expect(stub.calls).toEqual([]);
  expect(screen.queryByRole('dialog')).toBeNull();
});
