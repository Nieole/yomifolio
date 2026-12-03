// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchStub, jsonResponse, type FetchStub, type StubReply } from '../../test/fetchStub';
import { refusal } from '../../test/libraryFixtures';
import { RestorationModal } from './RestorationModal';

vi.mock('../../i18n/LocaleProvider', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

let stub: FetchStub;
// answerGets 按完整 URL（路径加查询串）应答 GET：返回 Response 原样应答，其余按 200 JSON。
function answerGets(reply: (url: string) => unknown) {
  stub.on('GET', /^\/api\//, (req) => reply(req.url.pathname + req.url.search));
}
// answerPosts 给所有 POST 同一个应答。
function answerPosts(reply: StubReply) {
  stub.on('POST', /^\/api\//, reply);
}
const gets = () => stub.requests('GET', /^\/api\//).map((req) => req.url.pathname + req.url.search);
const posted = (path: string) => stub.requests('POST', path).map((req) => req.body);
const posts = () => stub.requests('POST', /^\/api\//);

const library = { id: 1, name: 'Books', path: '/new' };
const protection = { library_id: 1, operation_id: 30, plan_id: 12, anomaly_count: 2, scan_mode: 'watch', scan_interval: 17, scan_formats: 'cbz' };
const plan = { id: 40, purpose: 'restoration', protection_id: 30, library_id: 1, library_name: 'Books', library_root: '/new', source_root: '/new', target_root: '/new', run_id: 41, status: 'checked', series_count: 1, book_count: 2, blocker_count: 0, anomaly_count: 0, policy_count: 0, anomaly_counts: {}, samples: [], created_at: '', updated_at: '' };
beforeEach(() => {
  stub = fetchStub();
  answerGets((url) => url.includes('details') ? { items: [], total: 0, offset: 0, limit: 50 } : { protection, accepted: { ...plan, id: 12, anomaly_count: 2 }, check: plan });
  answerPosts({ id: 50, purpose: 'restoration', plan_id: 40, library_id: 1, status: 'completed', protected: false });
});
afterEach(cleanup);

// 放行按钮在页脚里从第一帧就在（加载时禁用着），等它等于什么都没等：随后对事实与设置的同步断言就和读数据的
// 那次重渲染赛跑。等保护事实渲染出来，再按角色同步取按钮。
async function loadedRelease() {
  await screen.findByText('restoration.originalSettings');
  return screen.getByRole('button', { name: 'restoration.release' });
}

it('keeps a clean recheck protected until the administrator explicitly releases with selected settings', async () => {
  render(<RestorationModal library={library} onClose={vi.fn()} />);
  const release = await loadedRelease();
  expect((release as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText('restoration.originalSettings')).toBeTruthy();
  expect((screen.getByLabelText('restoration.scanMode') as HTMLSelectElement).value).toBe('watch');
  expect(posts()).toEqual([]);
  fireEvent.click(screen.getByLabelText('restoration.confirm'));
  fireEvent.click(release);
  await waitFor(() => expect(posted('/api/libraries/1/relocation-restoration/release')).toEqual([{ plan_id: 40, confirm_release: true, accept_loss_risk: false, scan_mode: 'watch', scan_interval: 17, scan_formats: 'cbz' }]));
  await screen.findByText('restoration.completed');
  expect((screen.getByRole('button', { name: 'restoration.recheck' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'restoration.recheck' }));
  expect(posts()).toHaveLength(1);
});

it('requires separate loss-risk consent for remaining anomalies and clears both consents when settings change', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : { protection, check: { ...plan, anomaly_count: 1 } });
  render(<RestorationModal library={library} onClose={vi.fn()} />);
  const release = await loadedRelease();
  fireEvent.click(screen.getByLabelText('restoration.confirm'));
  expect((release as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('restoration.acceptLossRisk'));
  expect((release as HTMLButtonElement).disabled).toBe(false);
  fireEvent.change(screen.getByLabelText('restoration.scanMode'), { target: { value: 'none' } });
  expect((screen.getByLabelText('restoration.confirm') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByLabelText('restoration.acceptLossRisk') as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByLabelText('restoration.confirm'));
  fireEvent.click(screen.getByLabelText('restoration.acceptLossRisk'));
  fireEvent.click(release);
  await waitFor(() => expect(posted('/api/libraries/1/relocation-restoration/release')).toEqual([expect.objectContaining({ accept_loss_risk: true, scan_mode: 'none' })]));
});

it('starts a fresh read-only check, clears consent, shows bounded current details and allows cancellation', async () => {
  answerGets((url) => url.includes('details') ? { items: [{ ordinal: 1, kind: 'anomaly', reason: 'missing', source_path: '/new/missing.cbz' }], total: 51, offset: 0, limit: 50 } : url.includes('tasks/live') ? { runs: [{ run_id: 41, can_cancel: true }] } : url === '/api/relocation-plans/40' ? { ...plan, status: 'checking' } : { protection, accepted: { ...plan, id: 12, anomaly_count: 2 }, check: plan });
  answerPosts({ ...plan, status: 'checking' });
  render(<RestorationModal library={library} onClose={vi.fn()} />);
  await screen.findByText('/new/missing.cbz');
  expect(gets()).toContain('/api/relocation-plans/40/details?kind=anomaly&offset=0&limit=50');
  fireEvent.click(screen.getByLabelText('restoration.confirm'));
  fireEvent.click(screen.getByRole('button', { name: 'restoration.recheck' }));
  await waitFor(() => expect(posted('/api/libraries/1/relocation-restoration/checks')).toEqual([{}]));
  expect((screen.getByLabelText('restoration.confirm') as HTMLInputElement).checked).toBe(false);
  // 等按钮出现按文本找：按角色找要给整个弹窗每个按钮算可访问名，机器一忙，单次落空的检查就能耗光期限。
  await screen.findByText('relocation.cancelCheck');
  const cancel = screen.getByRole('button', { name: 'relocation.cancelCheck' });
  fireEvent.click(cancel);
  await waitFor(() => expect(posted('/api/system/runs/41/cancel')).toEqual([undefined]));
  expect(posts().some((req) => req.path.endsWith('/release'))).toBe(false);
});

it('blocks a rejected stale confirmation until a new check and never retries release automatically', async () => {
  answerPosts(jsonResponse(refusal('relocation_stale_plan', '检查之后文件、记录、设置或迁移保护已经变化，请重新检查后再确认。'), { status: 409 }));
  render(<RestorationModal library={library} onClose={vi.fn()} />);
  const release = await loadedRelease();
  fireEvent.click(screen.getByLabelText('restoration.confirm'));
  fireEvent.click(release);
  expect((await screen.findByRole('alert')).textContent).toBe('检查之后文件、记录、设置或迁移保护已经变化，请重新检查后再确认。');
  expect((release as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByLabelText('restoration.confirm') as HTMLInputElement).checked).toBe(false);
  expect(posts()).toHaveLength(1);
});

it('does not let an ordinary migration check or another protection generation authorize restoration', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : { protection, check: { ...plan, protection_id: 29 } });
  const { unmount } = render(<RestorationModal library={library} onClose={vi.fn()} />);
  await screen.findByText('restoration.stale');
  expect((screen.getByLabelText('restoration.confirm') as HTMLInputElement).disabled).toBe(true);
  unmount();
  answerGets(() => ({ protection, check: { ...plan, purpose: undefined } }));
  render(<RestorationModal library={library} onClose={vi.fn()} />);
  await screen.findByText('restoration.invalidCheck');
  expect((screen.getByRole('button', { name: 'restoration.release' }) as HTMLButtonElement).disabled).toBe(true);
});

it('reopens the exact consumed check and reports durable recovery without offering a release', async () => {
  answerGets((url) => url.endsWith('/40') ? { ...plan, status: 'consumed', operation_id: 50 } : url.includes('operations') ? { id: 50, library_id: 1, purpose: 'restoration', status: 'paths_committed', code: 'restoration_recovering', protected: true } : url.includes('details') ? { items: [], total: 0 } : { protection, check: { ...plan, id: 60 } });
  const close = vi.fn();
  render(<RestorationModal library={library} planID={40} onClose={close} />);
  await screen.findByText('restoration.recovering');
  expect(screen.getByText('restoration.outcome.restoration_recovering')).toBeTruthy();
  expect(gets()).toContain('/api/relocation-plans/40');
  expect((screen.getByRole('button', { name: 'restoration.release' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'relocation.close' }));
  expect(close).toHaveBeenCalledOnce();
  expect(posts()).toEqual([]);
});

it('ignores a late prior-library response and starts the new library without inherited consent', async () => {
  let resolveOld: (value: unknown) => void = () => {};
  answerGets((url) => url.includes('/libraries/1/') ? new Promise((resolve) => { resolveOld = resolve; }) : url.includes('details') ? { items: [], total: 0 } : { protection: { ...protection, library_id: 2, operation_id: 60 }, check: { ...plan, id: 70, library_id: 2, protection_id: 60, library_root: '/other' } });
  const { rerender } = render(<RestorationModal library={library} onClose={vi.fn()} />);
  rerender(<RestorationModal library={{ id: 2, name: 'Other', path: '/other' }} onClose={vi.fn()} />);
  await waitFor(() => expect((screen.getByLabelText('restoration.scanMode') as HTMLSelectElement).value).toBe('watch'));
  resolveOld({ protection, check: plan });
  fireEvent.click(screen.getByLabelText('restoration.confirm'));
  fireEvent.click(screen.getByRole('button', { name: 'restoration.release' }));
  await waitFor(() => expect(posted('/api/libraries/2/relocation-restoration/release')).toEqual([expect.objectContaining({ plan_id: 70 })]));
});

it('keeps historical and current facts distinct, paginates by 50, and retries failed detail loading', async () => {
  let fail = true;
  answerGets((url) => {
    if (url.includes('/12/details') && fail) return offline();
    return url.includes('details') ? { items: [], total: 101, offset: url.includes('offset=50') ? 50 : 0, limit: 50 } : { protection, accepted: { ...plan, id: 12, anomaly_count: 2 }, check: plan };
  });
  render(<RestorationModal library={library} onClose={vi.fn()} />);
  await screen.findByText('restoration.historicalCounts');
  fireEvent.click(screen.getByRole('button', { name: 'restoration.historicalDetails' }));
  await screen.findByText('relocation.detailsError');
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'relocation.retryDetails' }));
  await screen.findByText('1–50 / 101');
  fireEvent.click(screen.getByRole('button', { name: 'relocation.next' }));
  await waitFor(() => expect(gets()).toContain('/api/relocation-plans/12/details?kind=anomaly&offset=50&limit=50'));
  fireEvent.click(screen.getByRole('button', { name: 'restoration.currentDetails' }));
  await waitFor(() => expect(gets()).toContain('/api/relocation-plans/40/details?kind=anomaly&offset=0&limit=50'));
  expect(posts()).toEqual([]);
});

it('refreshes protection generation on a new check without carrying old settings or consent', async () => {
  let reads = 0;
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : { protection: reads++ === 0 ? protection : { ...protection, operation_id: 80, scan_mode: 'interval', scan_interval: 25 }, check: plan });
  answerPosts({ ...plan, id: 90, protection_id: 80 });
  render(<RestorationModal library={library} onClose={vi.fn()} />);
  await waitFor(() => expect((screen.getByLabelText('restoration.confirm') as HTMLInputElement).disabled).toBe(false));
  fireEvent.click(screen.getByLabelText('restoration.confirm'));
  fireEvent.click(screen.getByRole('button', { name: 'restoration.recheck' }));
  await waitFor(() => expect((screen.getByLabelText('restoration.scanMode') as HTMLSelectElement).value).toBe('interval'));
  expect((screen.getByLabelText('restoration.scanInterval') as HTMLInputElement).value).toBe('25');
  expect((screen.getByLabelText('restoration.confirm') as HTMLInputElement).checked).toBe(false);
});

it('explains a refused recheck in the server\'s words, and an unreachable server in its own', async () => {
  answerPosts(jsonResponse(refusal('relocation_check_queued', '这个资料库已经排着一次检查，请等它结束后查看结果。'), { status: 409 }));
  render(<RestorationModal library={library} onClose={vi.fn()} />);
  await loadedRelease();
  fireEvent.click(screen.getByRole('button', { name: 'restoration.recheck' }));
  expect((await screen.findByRole('alert')).textContent).toBe('这个资料库已经排着一次检查，请等它结束后查看结果。');

  answerPosts(offline);
  fireEvent.click(screen.getByRole('button', { name: 'restoration.recheck' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('restoration.checkError'));
});
