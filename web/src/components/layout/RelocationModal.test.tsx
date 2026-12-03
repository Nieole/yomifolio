// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchStub, jsonResponse, responseHandled, type FetchStub, type StubReply } from '../../test/fetchStub';
import { refusal } from '../../test/libraryFixtures';
import { RelocationModal } from './RelocationModal';

vi.mock('../../i18n/LocaleProvider', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
const directory = { current: '/new', parent: '/', dirs: [], drives: [] };
const notFound = () => jsonResponse(refusal('relocation_not_found', '找不到这个资料库、迁移检查或迁移操作。'), { status: 404 });
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

let stub: FetchStub;
// answerGets 按完整 URL（路径加查询串）应答 GET：返回 Response 原样应答，其余按 200 JSON。
function answerGets(reply: (url: string) => unknown) {
  stub.on('GET', /^\/api\//, (req) => reply(req.url.pathname + req.url.search));
  stub.on('GET', '/api/browse-dirs', directory);
}
// answerPosts 给所有 POST 同一个应答。
function answerPosts(reply: StubReply) {
  stub.on('POST', /^\/api\//, reply);
}
const gets = () => stub.requests('GET', /^\/api\//).map((req) => req.url.pathname + req.url.search);
const posted = (path: string) => stub.requests('POST', path).map((req) => req.body);
const posts = () => stub.requests('POST', /^\/api\//);

const library = { id: 1, name: 'My Library', path: '/old' };
const plan = { id: 12, library_id: 1, library_name: 'My Library', library_root: '/old', source_root: '/old', target_root: '/new',
  run_id: 7, status: 'checked', series_count: 1, book_count: 2, blocker_count: 1, anomaly_count: 2, policy_count: 0,
  anomaly_counts: { missing: 2 }, samples: [], created_at: '', updated_at: '' };

it('never presents a restoration check as a migration confirmation', async () => {
  answerGets(() => ({ ...plan, purpose: 'restoration', blocker_count: 0 }));
  render(<RelocationModal library={library} planID={12} onClose={vi.fn()} />);
  await screen.findByText('restoration.useRestoration');
  expect(screen.queryByText('relocation.commit')).toBeNull();
  expect(screen.getByRole('link', { name: 'restoration.open' }).getAttribute('href')).toBe('/library/1?restoration_plan=12');
});

beforeEach(() => {
  stub = fetchStub();
  answerGets((url) => {
    if (url.includes('latest')) return notFound();
    if (url.includes('details')) return { items: [], total: 0, offset: 0, limit: 50 };
    return plan;
  });
  answerPosts(plan);
});
afterEach(cleanup);

it('requires explicit consent bound to the displayed anomalous plan', async () => {
  answerGets((url) => url.includes('details')
    ? { items: [], total: 0, offset: 0, limit: 50 }
    : { ...plan, blocker_count: 0 });
  answerPosts({ id: 30, plan_id: 12, status: 'completed', protected: true, series_count: 1, book_count: 2 });
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  const confirm = await screen.findByText('relocation.commit');
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('relocation.protection.acceptAnomalies'));
  fireEvent.change(screen.getByPlaceholderText('directoryPicker.placeholder'), { target: { value: '/other' } });
  fireEvent.change(screen.getByPlaceholderText('directoryPicker.placeholder'), { target: { value: '/new' } });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('relocation.protection.acceptAnomalies'));
  fireEvent.click(confirm);
  await waitFor(() => expect(posted('/api/relocation-plans/12/commit')).toEqual([{ accept_anomalies: true }]));
  await screen.findByText('relocation.protection.active');
});

it('reopens durable protection with original automatic settings', async () => {
  answerGets((url) => url.includes('details')
    ? { items: [], total: 0, offset: 0, limit: 50 }
    : { ...plan, status: 'consumed', protection: { scan_mode: 'watch', scan_interval: 17, scan_formats: 'cbz' } });
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  await screen.findByText('relocation.protection.active');
  expect(screen.getByText('relocation.protection.originalSettings')).toBeTruthy();
  expect(screen.queryByText('relocation.protection.acceptAnomalies')).toBeNull();
});

it('requires explicit historical source selection and invalidates a preview when source changes', async () => {
  answerGets((url) => url.includes('source-roots') ? {
    library_root: '/new', records_outside_current_root: true, candidates: ['/old/deep', '/old'],
  } : url.includes('details') ? { items: [], total: 0 } : { ...plan, library_root: '/new', source_root: '/old', blocker_count: 0, anomaly_count: 0 });
  render(<RelocationModal library={{ ...library, path: '/new' }} onClose={vi.fn()} />);
  await screen.findByText('relocation.repair.candidateHint');
  const source = screen.getByRole('textbox', { name: 'relocation.repair.sourceInput' }) as HTMLInputElement;
  expect(source.value).toBe('/old');
  fireEvent.change(source, { target: { value: '/old/deep' } });
  expect((screen.getByText('relocation.commit') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '/old' }));
  expect(source.value).toBe('/old');
  fireEvent.click(screen.getByText('relocation.check'));
  await waitFor(() => expect(posted('/api/libraries/1/relocation-plans')).toEqual([{ source_root: '/old', target_root: '/new' }]));
});

it('never silently chooses a candidate when repairing a single series', async () => {
  answerGets((url) => url.includes('latest') ? notFound() : {
    library_root: '/new', records_outside_current_root: true, candidates: ['/old/deep/series', '/old/deep', '/old'],
  });
  render(<RelocationModal library={{ ...library, path: '/new' }} initialTarget="/new" onClose={vi.fn()} />);
  await screen.findByText('relocation.repair.candidateHint');
  expect((screen.getByRole('textbox', { name: 'relocation.repair.sourceInput' }) as HTMLInputElement).value).toBe('');
  expect((screen.getByText('relocation.check') as HTMLButtonElement).disabled).toBe(true);
});

it('does not reuse an old operation source as a new repair choice after the library root changes', async () => {
  answerGets((url) => url.includes('source-roots') ? {
    library_root: '/third', records_outside_current_root: true, candidates: ['/new/deep', '/new'],
  } : url.includes('details') ? { items: [], total: 0 } : { ...plan, status: 'consumed' });
  render(<RelocationModal library={{ ...library, path: '/third' }} onClose={vi.fn()} />);
  await screen.findByText('relocation.repair.candidateHint');
  expect((screen.getByRole('textbox', { name: 'relocation.repair.sourceInput' }) as HTMLInputElement).value).toBe('');
  expect((screen.getByText('relocation.check') as HTMLButtonElement).disabled).toBe(true);
});

it('chooses a server directory and starts a read-only preview', async () => {
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText('directoryPicker.browse'));
  await screen.findByText('directoryPicker.chooseCurrent');
  fireEvent.click(screen.getByText('directoryPicker.chooseCurrent'));
  fireEvent.click(screen.getByText('relocation.check'));
  await waitFor(() => expect(posted('/api/libraries/1/relocation-plans')).toEqual([{ target_root: '/new' }]));
  await screen.findByText('relocation.checkedHint');
  expect(screen.getByText('relocation.blockers')).toBeTruthy();
});

it('closing keeps the run, and reopening retrieves the persisted result and bounded details', async () => {
  answerGets((url) => {
    if (url.includes('details')) return { items: [{ ordinal: 1, kind: 'anomaly', record_type: 'book', record_id: 4, source_path: '/old/a.cbz', target_path: '/new/a.cbz', reason: 'missing' }], total: 60, offset: 0, limit: 50 };
    return { ...plan, status: 'checking' };
  });
  const onClose = vi.fn();
  const view = render(<RelocationModal library={library} onClose={onClose} />);
  await screen.findByText('relocation.cancelCheck');
  fireEvent.click(screen.getByText('relocation.close'));
  expect(onClose).toHaveBeenCalled();
  expect(posts()).toEqual([]);
  view.unmount();
  answerGets((url) => {
    if (url.includes('details')) return { items: [{ ordinal: 1, kind: 'anomaly', record_type: 'book', record_id: 4, source_path: '/old/a.cbz', target_path: '/new/a.cbz', reason: 'missing' }], total: 60, offset: 0, limit: 50 };
    return plan;
  });
  render(<RelocationModal library={library} onClose={onClose} />);
  await screen.findByText('relocation.checkedHint');
  fireEvent.click(screen.getByText('relocation.anomalies'));
  await screen.findByText('/new/a.cbz');
  fireEvent.click(screen.getByText('relocation.next'));
  await waitFor(() => expect(gets()).toContain('/api/relocation-plans/12/details?kind=anomaly&offset=50&limit=50'));
});

it('cancels by run id and shows errors while reading a page', async () => {
  answerGets((url) => url.includes('details') ? offline() : { ...plan, status: 'checking' });
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.cancelCheck'));
  await waitFor(() => expect(posted('/api/system/runs/7/cancel')).toEqual([undefined]));
  await screen.findByText('relocation.detailsError');
});

it('keeps a failed detail page navigable and allows retry', async () => {
  let fail = true;
  answerGets((url) => {
    if (url.includes('offset=50') && fail) return offline();
    if (url.includes('details')) return { items: [], total: 60, offset: 0, limit: 50 };
    return plan;
  });
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.next'));
  await screen.findByText('relocation.detailsError');
  fail = false;
  fireEvent.click(screen.getByText('relocation.retryDetails'));
  await waitFor(() => expect(screen.queryByText('relocation.detailsError')).toBeNull());
  fireEvent.click(screen.getByText('relocation.previous'));
  await waitFor(() => expect(gets().at(-1)).toBe('/api/relocation-plans/12/details?kind=blocker&offset=0&limit=50'));
});

it('ignores a slow detail response after switching categories', async () => {
  let resolveOld: (value: unknown) => void = () => {};
  answerGets((url) => {
    if (url.includes('kind=blocker')) return new Promise((resolve) => { resolveOld = resolve; });
    if (url.includes('details')) return { items: [{ ordinal: 2, kind: 'anomaly', target_path: '/new/missing.cbz', reason: 'missing' }], total: 1 };
    return plan;
  });
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.anomalies'));
  await screen.findByText('/new/missing.cbz');
  resolveOld({ items: [{ ordinal: 1, kind: 'blocker', target_path: '/stale/conflict.cbz', reason: 'record_occupied' }], total: 1 });
  await waitFor(() => expect(screen.queryByText('/stale/conflict.cbz')).toBeNull());
  expect(screen.getByText('/new/missing.cbz')).toBeTruthy();
});

it('keeps the selected detail page when the active category is clicked again', async () => {
  answerGets((url) => url.includes('details') ? { items: [{ ordinal: 1, kind: 'blocker', target_path: '/occupied/book.cbz', reason: 'record_occupied' }], total: 1 } : plan);
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  await screen.findByText('/occupied/book.cbz');
  fireEvent.click(screen.getByText('relocation.blockers'));
  expect(screen.getByText('/occupied/book.cbz')).toBeTruthy();
});


it('compares the actual IO limits when custom policies conflict', async () => {
  const before = { storage_profile: 'custom', io_policy: { scan_concurrency: 1, archive_open_concurrency: 2, cover_concurrency: 3, hash_concurrency: 4,
    pause_background_when_reading: true, idle_only_heavy_tasks: false, disable_same_disk_page_cache: true } };
  const after = { storage_profile: 'custom', io_policy: { scan_concurrency: 5, archive_open_concurrency: 6, cover_concurrency: 7, hash_concurrency: 8,
    pause_background_when_reading: false, idle_only_heavy_tasks: true, disable_same_disk_page_cache: false } };
  answerGets((url) => url.includes('details') ? {
    items: [{ ordinal: 1, kind: 'blocker', reason: 'policy_conflict', source_path: '/old', target_path: '/new', policy_before: before, policy_after: after }], total: 1,
  } : plan);
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.blockers'));
  await screen.findByText('relocation.reason.policy_conflict');
  expect(screen.getByText('relocation.policy.destinationExisting')).toBeTruthy();
  expect(screen.getByText('relocation.policy.destinationProposed')).toBeTruthy();
  for (const [label, numbers, flags] of [
    ['relocation.policy.before', ['1', '2', '3', '4'], ['relocation.policy.enabled', 'relocation.policy.disabled', 'relocation.policy.enabled']],
    ['relocation.policy.after', ['5', '6', '7', '8'], ['relocation.policy.disabled', 'relocation.policy.enabled', 'relocation.policy.disabled']],
  ] as const) {
    const panel = within(screen.getByRole('region', { name: label }));
    expect(panel.getByText('settings.library.storageProfile.custom')).toBeTruthy();
    for (const value of numbers) expect(panel.getByText(value)).toBeTruthy();
    const labels = ['scanConcurrency', 'archiveOpenConcurrency', 'coverConcurrency', 'hashConcurrency', 'pauseWhenReading', 'idleOnlyHeavyTasks', 'disableSameDiskPageCache'];
    labels.forEach((key) => expect(panel.getByText(`relocation.policy.${key}`)).toBeTruthy());
    const booleanValues = panel.getAllByText(/relocation.policy.(enabled|disabled)/).map((node) => node.textContent);
    expect(booleanValues).toEqual(flags);
  }
  expect(posts()).toEqual([]);
});

it('confirms only the checked server plan and disables committing an edited destination', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : { ...plan, blocker_count: 0, anomaly_count: 0 });
  answerPosts({ id: 5, plan_id: 12, library_id: 1, run_id: 9, status: 'completed', source_root: '/old', target_root: '/new', series_count: 1, book_count: 2, code: '' });
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  const commit = await screen.findByText('relocation.commit');
  const target = screen.getByRole('textbox');
  fireEvent.change(target, { target: { value: '/other' } });
  expect((commit as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(target, { target: { value: '/new' } });
  fireEvent.click(commit);
  await screen.findByText('relocation.operation.completed');
  expect(posted('/api/relocation-plans/12/commit')).toEqual([{}]);
  expect(screen.queryByText('relocation.cancelCheck')).toBeNull();
});

it('leaves a commit that answers after the modal closed unreported', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : { ...plan, blocker_count: 0, anomaly_count: 0 });
  const answer = Promise.withResolvers<Response>();
  stub.on('POST', '/api/relocation-plans/12/commit', () => answer.promise);
  const onCompleted = vi.fn();
  const view = render(<RelocationModal library={library} onCompleted={onCompleted} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.commit'));
  await waitFor(() => expect(posted('/api/relocation-plans/12/commit')).toHaveLength(1));
  view.unmount();
  answer.resolve(jsonResponse({ id: 5, plan_id: 12, library_id: 1, run_id: 9, status: 'completed', series_count: 1, book_count: 2, code: '' }));
  await responseHandled(stub.requests('POST', '/api/relocation-plans/12/commit')[0]);
  expect(onCompleted).not.toHaveBeenCalled();
});

it('reopens a persisted commit and shows its real stage without offering cancellation or a second commit', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : url.includes('relocation-operations') ? {
    id: 5, status: 'paths_committed', series_count: 1, book_count: 2, code: '',
  } : { ...plan, blocker_count: 0, anomaly_count: 0, operation_id: 5 });
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  await screen.findByText('relocation.operation.paths_committed');
  expect(screen.getByText('relocation.noCancelCommit')).toBeTruthy();
  expect(screen.queryByText('relocation.commit')).toBeNull();
  expect(screen.queryByText('relocation.cancelCheck')).toBeNull();
  expect((screen.getByRole('textbox') as HTMLInputElement).closest('fieldset')?.disabled).toBe(true);
});


it('shows a cancellable commit revalidation run and cancels by its run identifier', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : url.includes('tasks/live') ? { runs: [{ run_id: 9, phase: 'revalidate', current: 1, total: 2, can_cancel: true }] } : url.includes('relocation-operations') ? {
    id: 5, run_id: 9, status: 'pending', series_count: 1, book_count: 2, code: '',
  } : { ...plan, operation_id: 5 });
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.cancelCommit'));
  await waitFor(() => expect(posted('/api/system/runs/9/cancel')).toEqual([undefined]));
  expect(screen.getByText(/settings.maintenance.taskPhase.revalidate/)).toBeTruthy();
});

it('requires a new check after a stale confirmation, in the server\'s words, instead of retrying an old plan', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : { ...plan, blocker_count: 0, anomaly_count: 0 });
  answerPosts(jsonResponse(refusal('relocation_stale_plan', '检查之后文件、记录、设置或迁移保护已经变化，请重新检查后再确认。'), { status: 409 }));
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.commit'));
  expect((await screen.findByRole('alert')).textContent).toBe('检查之后文件、记录、设置或迁移保护已经变化，请重新检查后再确认。');
  expect(screen.queryByText('relocation.commit')).toBeNull();
  expect(screen.getByText('relocation.check')).toBeTruthy();
});

it('says the confirmation failed in its own words when the server names no reason', async () => {
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : { ...plan, blocker_count: 0, anomaly_count: 0 });
  answerPosts(jsonResponse(refusal('internal'), { status: 500 }));
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.commit'));
  expect((await screen.findByRole('alert')).textContent).toBe('relocation.commitFailed');
  expect(screen.queryByText('relocation.commit')).toBeNull();
});

it('explains a refused check in the server\'s words, and an unreachable server in its own', async () => {
  answerPosts(jsonResponse(refusal('relocation_check_queued', '这个资料库已经排着一次检查，请等它结束后查看结果。'), { status: 409 }));
  render(<RelocationModal library={library} initialTarget="/new" onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.check'));
  expect((await screen.findByRole('alert')).textContent).toBe('这个资料库已经排着一次检查，请等它结束后查看结果。');

  answerPosts(offline);
  fireEvent.click(screen.getByText('relocation.check'));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('relocation.checkError'));
});

it('allows confirmed policy changes and keeps a prepared recovery locked', async () => {
  const policyPlan = { ...plan, blocker_count: 0, anomaly_count: 0, policy_count: 2 };
  const operation = { id: 18, plan_id: 12, status: 'prepared', series_count: 1, book_count: 2, code: 'relocation_policy_recovery_conflict' };
  answerGets((url) => url.includes('details') ? { items: [], total: 0 } : url.includes('relocation-operations') ? operation : url.includes('tasks/live') ? { runs: [] } : policyPlan);
  answerPosts(operation);
  render(<RelocationModal library={library} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByText('relocation.commit'));
  await screen.findByText('relocation.operation.prepared');
  expect(screen.getByText('relocation.outcome.relocation_policy_recovery_conflict')).toBeTruthy();
  expect(screen.queryByText('relocation.check')).toBeNull();
  expect(screen.queryByText('relocation.commit')).toBeNull();
  expect((screen.getByRole('textbox') as HTMLInputElement).closest('fieldset')?.disabled).toBe(true);
});
