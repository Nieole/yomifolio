/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SettingsMetadataOperationsPage } from './SettingsMetadataOperationsPage';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/en-US';
import { messages as zhMessages } from '../../i18n/locales/zh-CN';
import { fetchStub, jsonResponse, networkError, type FetchStub, type StubReply, type StubRequest } from '../../test/fetchStub';
import { ApplicationSessionProvider, useLibraryRefresh } from '../../session/ApplicationSessionProvider';
const mocks = vi.hoisted(() => ({ admin: true }));
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: mocks.admin, user: { id: 1 } }) }));
const state = { title: null, summary: null, publisher: null, status: null, rating: null, tags: [], links: [] };
const row = { version: 1, id: 'op1', request_key: 'request', actor: { user_id: 1, credential_id: 'agent1' }, series_id: 7, library_id: 1, kind: 'enrich', created_at: '2026-11-16T00:00:00Z', outcome: 'changed', reason: '', before: state, after: { ...state, summary: 'Space journey' }, fields: [{ field: 'summary', changed: true, reason: 'Same edition', sources: [{ source: 'bangumi', metadata: { SourceURL: 'https://bgm.tv/subject/1' } }] }], applied: false, replayed: false };
function setup() { return render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><SettingsMetadataOperationsPage /></LocaleProvider>); }
let stub: FetchStub;
const operations = (reply: StubReply) => stub.on('GET', '/api/mcp/operations', reply);
const cleanupLookup = (reply: StubReply) => stub.on('GET', /^\/api\/mcp\/cleanups\/[^/]+$/, reply);
const undo = (reply: StubReply) => stub.on('POST', '/api/mcp/operations/op1/undo', reply);
const clean = (reply: StubReply) => stub.on('POST', '/api/mcp/operations/op1/cleanup', reply);
const bodies = (method: string, path: string) => stub.requests(method, path).map((req) => req.body);
// inTurn answers the n-th matching request with the n-th reply and repeats the last one after that.
function inTurn(...replies: StubReply[]): StubReply {
 let served = 0;
 return (req: StubRequest) => {
  const reply = replies[Math.min(served++, replies.length - 1)];
  return typeof reply === 'function' ? reply(req) : reply;
 };
}
// Plain-HTTP LAN pages are not a secure context: browsers expose getRandomValues but no randomUUID.
function insecureContextCrypto() { const real = globalThis.crypto; vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) }); }
const compliantRequestKey = /^[\x20-\x7e]{1,80}$/;
beforeEach(() => { stub = fetchStub(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); mocks.admin = true; });
it('shows complete field evidence and adopts the authoritative undo result', async () => {
 operations({ operations: [row] });
 undo({ ...row, id: 'undo1', kind: 'undo', parent_id: 'op1', applied: true });
 setup(); await screen.findByText('Space journey');
 expect(screen.getByText('Same edition')).toBeTruthy(); expect(screen.getByRole('link', { name: 'bangumi' }).getAttribute('href')).toBe('https://bgm.tv/subject/1');
 fireEvent.click(screen.getByRole('button', { name: 'Undo operation' }));
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByText('Undone'); expect(bodies('POST', '/api/mcp/operations/op1/undo')).toEqual([{ request_key: expect.any(String) }]);
});
it('undoes over plain HTTP with a compliant request key', async () => {
 insecureContextCrypto();
 operations({ operations: [row] });
 undo({ ...row, id: 'undo1', kind: 'undo', parent_id: 'op1', applied: true });
 setup(); await screen.findByText('Space journey');
 fireEvent.click(screen.getByRole('button', { name: 'Undo operation' }));
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByText('Undone');
 expect(bodies('POST', '/api/mcp/operations/op1/undo')).toEqual([{ request_key: expect.stringMatching(compliantRequestKey) }]);
});
it('reports conflicts without pretending restoration succeeded', async () => {
 operations({ operations: [row] }); undo({ ...row, id: 'conflict', outcome: 'conflict', applied: false });
 setup(); await screen.findByText('Space journey'); fireEvent.click(screen.getByRole('button', { name: 'Undo operation' })); fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByRole('status'); expect(screen.queryByText('Undone')).toBeNull();
});
it('shows the server explanation when the undo is refused', async () => {
 operations({ operations: [row] }); undo(jsonResponse({ error: 'Series is locked for editing' }, { status: 409 }));
 setup(); await screen.findByText('Space journey'); fireEvent.click(screen.getByRole('button', { name: 'Undo operation' })); fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 expect((await screen.findByRole('alert')).textContent).toBe('Series is locked for editing');
 expect(screen.queryByText('Undone')).toBeNull();
});
it('aborts the operation history read still in flight when the page is left', async () => {
 operations(() => new Promise(() => {}));
 const view = setup();
 expect(stub.requests('GET', '/api/mcp/operations')).toHaveLength(1);
 view.unmount();
 expect(stub.requests('GET', '/api/mcp/operations')[0].signal?.aborted).toBe(true);
});
it('does not query or render the management page for regular accounts', () => { mocks.admin = false; setup(); expect(stub.calls).toHaveLength(0); expect(screen.queryByText('Metadata operations')).toBeNull(); });
it('appends a server cursor page without duplicating an existing receipt', async () => {
 operations((req: StubRequest) => req.query.get('before') === '12' ? { operations: [row, { ...row, id: 'op2', series_id: 8 }] } : { operations: [row], next_before: 12 });
 setup(); await screen.findByText('Space journey');
 fireEvent.click(screen.getByRole('button', { name: messages['audit.more'] }));
 await screen.findByText(/#8/);
 const pages = stub.requests('GET', '/api/mcp/operations');
 expect(pages.map((req) => req.url.search)).toEqual(['', '?before=12']);
 expect(screen.getAllByText('Space journey')).toHaveLength(2);
});
it('retains the same request identity when a network failure makes undo uncertain', async () => {
 operations({ operations: [row] });
 undo(inTurn(networkError(), { ...row, id: 'undo-retry', kind: 'undo', parent_id: 'op1', applied: false, replayed: true }));
 setup(); await screen.findByText('Space journey');
 fireEvent.click(screen.getByRole('button', { name: 'Undo operation' }));
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 expect((await screen.findByRole('alert')).textContent).toBe(messages['audit.failed']);
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByText('Undone');
 const [first, retry] = bodies('POST', '/api/mcp/operations/op1/undo');
 expect(retry).toEqual(first);
});
it('shows retained cover comparison and warns that undo also restores text subject to current locks', async () => {
 const cover = { book_id: 8, path: 'ab/original.png', locked: false, automatic: true };
 operations({ operations: [{ ...row, old_cover_material: 'metadata-covers/old.png', new_cover_material: 'metadata-covers/new.jpg', before: { ...state, cover }, after: { ...state, summary: 'Space journey', cover: { ...cover, path: 'metadata-covers/new.jpg' } }, fields: [{ field: 'cover', changed: true, reason: 'Upright complete artwork', sources: [] }, ...row.fields] }] });
 setup();
 expect((await screen.findByRole('img', { name: 'Previous cover' })).getAttribute('src')).toBe('/api/thumbnails/metadata-covers/old.png');
 expect(screen.getByRole('img', { name: 'Selected cover' }).getAttribute('src')).toBe('/api/thumbnails/metadata-covers/new.jpg');
 expect(screen.getByText('Upright complete artwork')).toBeTruthy();
 expect(screen.getByText(/Cover and text are restored together/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button', { name: 'Undo operation' }));
 expect(screen.getAllByText(/later manual cover/).length).toBeGreaterThan(0);
});
it('shows the authoritative cover undo in reverse direction and marks only successful restoration undone', async () => {
 const cover = { book_id: 8, path: 'metadata-covers/new.jpg', locked: false, automatic: true };
 const original = { ...row, old_cover_material: 'metadata-covers/old.png', new_cover_material: 'metadata-covers/new.jpg', before: { ...state, cover: { ...cover, path: 'ab/original.png' } }, after: { ...state, cover, summary: 'Space journey' }, fields: [{ field: 'cover', changed: true, reason: 'Compared artwork', sources: [] }, ...row.fields] };
 operations({ operations: [original] });
 undo({ ...original, id: 'undo-cover', kind: 'undo', parent_id: original.id, before: original.after, after: { ...state, cover: { ...cover, path: original.old_cover_material } }, applied: true });
 setup(); await screen.findByRole('img', { name: 'Previous cover' });
 fireEvent.click(screen.getByRole('button', { name: 'Undo operation' }));
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByText('Undone');
 expect(screen.getAllByRole('img', { name: 'Previous cover' })[0].getAttribute('src')).toBe('/api/thumbnails/metadata-covers/new.jpg');
 expect(screen.getAllByRole('img', { name: 'Selected cover' })[0].getAttribute('src')).toBe('/api/thumbnails/metadata-covers/old.png');
 expect(screen.queryByRole('button', { name: 'Undo operation' })).toBeNull();
});
it('does not present a failed cover undo as a restored image or discard the original undo option', async () => {
 const original = { ...row, old_cover_material: 'metadata-covers/old.png', new_cover_material: 'metadata-covers/new.jpg', fields: [{ field: 'cover', changed: true, reason: 'Compared artwork', sources: [] }] };
 operations({ operations: [original] });
 undo({ ...original, id: 'failed-cover', kind: 'undo', parent_id: original.id, outcome: 'failed', before: original.after, after: original.after, fields: [{ ...original.fields[0], changed: false }], applied: false });
 setup(); await screen.findByRole('img', { name: 'Previous cover' });
 fireEvent.click(screen.getByRole('button', { name: 'Undo operation' }));
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByRole('status');
 expect(screen.queryByText('Undone')).toBeNull();
 expect(screen.getAllByRole('img')).toHaveLength(2);
 expect(screen.getByRole('button', { name: 'Undo operation' })).toBeTruthy();
});

it('shows series-local author names and roles before and after correction and safe undo', async () => {
 const authorRow = { ...row, before: { ...state, authors: [{ name: 'Alias', role: 'Artist' }] }, after: { ...state, authors: [{ name: 'Canonical', role: 'Writer' }] }, fields: [{ ...row.fields[0], field: 'authors', reason: 'Published credit confirms pen name' }] };
 operations({ operations: [authorRow] });
 undo({ ...authorRow, id: 'author-undo', kind: 'undo', outcome: 'conflict' });
 setup();
 await screen.findByText('Alias · Artist');
 expect(screen.getByText('Canonical · Writer')).toBeTruthy();
 expect(screen.getByText('Authors')).toBeTruthy();
 expect(screen.getByText('Published credit confirms pen name')).toBeTruthy();
 fireEvent.click(screen.getByRole('button', { name: 'Undo operation' }));
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByRole('status');
 expect(screen.queryByText('Undone')).toBeNull();
});

it('distinguishes partial acceptance, supplement-and-close and complete rejection without undoing accepted fields', async () => {
 const adjudication = { proposal_id: 21, mode: 'partial', reason: 'Verified missing description', status: 'pending', accepted: true };
 operations({ operations: [
  { ...row, id: 'partial', adjudication },
  { ...row, id: 'closed', adjudication: { ...adjudication, mode: 'reject', status: 'supplemented_closed', reason: 'Discard only remaining differences' }, outcome: 'no-change', fields: [] },
  { ...row, id: 'rejected', adjudication: { ...adjudication, mode: 'reject', status: 'rejected', accepted: false, reason: 'Wrong edition' }, outcome: 'no-change', fields: [] },
 ] });
 setup();
 await screen.findByText('Partially applied; still pending');
 expect(screen.getByText('Supplemented; remaining differences closed')).toBeTruthy();
 expect(screen.getByText('All differences rejected')).toBeTruthy();
 expect(screen.getByText('Discard only remaining differences')).toBeTruthy();
 expect(screen.getAllByRole('button', { name: 'Undo operation' })).toHaveLength(1);
 expect(screen.getByText('Space journey')).toBeTruthy();
});
it.each([
 ['en-US', messages, 'Some content accepted; remaining differences rejected', 'All differences rejected', 'Conflict'],
 ['zh-CN', zhMessages, '已接受部分内容，剩余差异已拒绝', '全部差异已拒绝', '冲突'],
] as const)('shows rejected acceptance facts alongside the conflict outcome in %s', async (locale, translations, acceptedLabel, rejectedLabel, conflictLabel) => {
 const adjudication = { proposal_id: 21, mode: 'supplement_and_close', reason: 'Already manually rejected', status: 'rejected' };
 operations({ operations: [
  { ...row, id: 'accepted-rejected', adjudication: { ...adjudication, accepted: true }, outcome: 'conflict', fields: [] },
  { ...row, id: 'pure-rejected', adjudication: { ...adjudication, accepted: false }, outcome: 'no-change', fields: [] },
  { ...row, id: 'pending', adjudication: { ...adjudication, status: 'pending', accepted: false }, outcome: 'no-change', fields: [] },
  { ...row, id: 'applied', adjudication: { ...adjudication, status: 'applied', accepted: true }, outcome: 'no-change', fields: [] },
 ] });
 render(<LocaleProvider initialLocale={locale} initialMessages={translations} fallbackMessages={messages}><SettingsMetadataOperationsPage /></LocaleProvider>);
 const accepted = await screen.findByText(acceptedLabel);
 const conflict = within(accepted.closest('section')!);
 expect(conflict.getByRole('heading', { name: new RegExp(conflictLabel) })).toBeTruthy();
 expect(conflict.queryByText(rejectedLabel)).toBeNull();
 expect(screen.getAllByText(rejectedLabel)).toHaveLength(1);
 expect(screen.getByText(translations['audit.proposal.pending'])).toBeTruthy();
 expect(screen.getByText(translations['audit.proposal.applied'])).toBeTruthy();
 expect(screen.queryByText(translations['audit.proposal.supplemented_closed'])).toBeNull();
 expect(screen.queryByRole('button', { name: translations['audit.undo'] })).toBeNull();
});
it('warns of permanent rollback loss and cleans without a per-batch confirmation workflow', async () => {
 operations({ operations: [row] });
 clean({ id: 'cleanup1', operation_id: row.id, outcome: 'partial', undo_unavailable: true, materials: [{ key: 'metadata-covers/old.png', outcome: 'failed' }] });
 setup(); await screen.findByText('Space journey');
 expect(screen.getByText(/permanently discards rollback snapshots/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button', { name: 'Clean rollback material' }));
 await screen.findByText(/Some files could not be reclaimed/);
 expect(bodies('POST', '/api/mcp/operations/op1/cleanup')).toEqual([{ request_key: expect.any(String) }]);
 expect(screen.queryByRole('button', { name: 'Undo operation' })).toBeNull();
 expect(screen.queryByText('Space journey')).toBeNull();
 expect(screen.getByText(/Undo unavailable/)).toBeTruthy();
});
it('cleans over plain HTTP with a compliant request key', async () => {
 insecureContextCrypto();
 operations({ operations: [row] });
 clean({ id: 'cleanup1', operation_id: row.id, outcome: 'complete', undo_unavailable: true, materials: [] });
 setup(); await screen.findByText('Space journey');
 fireEvent.click(screen.getByRole('button', { name: 'Clean rollback material' }));
 await screen.findByText(/Rollback material cleaned/);
 expect(bodies('POST', '/api/mcp/operations/op1/cleanup')).toEqual([{ request_key: expect.stringMatching(compliantRequestKey) }]);
});
it('keeps cleanup retry identity after an uncertain network result and never claims lossless recovery', async () => {
 operations({ operations: [row] });
 clean(inTurn(networkError(), { id: 'cleanup2', operation_id: row.id, outcome: 'complete', undo_unavailable: true, materials: [] }));
 setup(); await screen.findByText('Space journey');
 fireEvent.click(screen.getByRole('button', { name: 'Clean rollback material' }));
 expect((await screen.findByRole('alert')).textContent).toBe(messages['audit.failed']);
 fireEvent.click(screen.getByRole('button', { name: 'Clean rollback material' }));
 await screen.findByText(/Rollback material cleaned/);
 const [first, retry] = bodies('POST', '/api/mcp/operations/op1/cleanup');
 expect(retry).toEqual(first);
});

it('recovers pending cleanup from durable cleaned_by after full unmount and resumes the original key', async () => {
 const isolated = { ...row, undo_unavailable: true, cleaned_by: 'cleanup-persisted', fields: [] };
 const pending = { id: 'cleanup-persisted', operation_id: row.id, outcome: 'pending', undo_unavailable: true, retry_request_key: 'original-server-key', materials: [] };
 operations({ operations: [isolated] });
 cleanupLookup(pending);
 setup();
 await screen.findByText(messages['audit.cleanup.pending']);
 cleanup(); // component-local request maps cannot survive a reload
 setup();
 await screen.findByText(messages['audit.cleanup.pending']);
 expect(screen.queryByRole('button', { name: 'Undo operation' })).toBeNull();
 clean(inTurn(networkError(), { ...pending, outcome: 'complete', replayed: true }));
 fireEvent.click(screen.getByRole('button', { name: 'Resume cleanup' }));
 await screen.findByRole('alert');
 fireEvent.click(screen.getByRole('button', { name: 'Resume cleanup' }));
 await screen.findByText(messages['audit.cleanup.complete']);
 expect(bodies('POST', '/api/mcp/operations/op1/cleanup')).toEqual([
  { request_key: 'original-server-key' },
  { request_key: 'original-server-key' },
 ]);
 expect(screen.queryByRole('button', { name: 'Resume cleanup' })).toBeNull();
});

it('groups durable lookups by cleanup identity without applying its retry key to another target', async () => {
 const isolated = { ...row, undo_unavailable: true, cleaned_by: 'shared-result', fields: [] };
 operations({ operations: [isolated, { ...isolated, id: 'op2', series_id: 8 }] });
 cleanupLookup({ id: 'shared-result', operation_id: 'op1', outcome: 'pending', retry_request_key: 'only-op1', materials: [] });
 setup();
 await screen.findAllByText(messages['audit.cleanup.pending']);
 expect(stub.requests('GET', '/api/mcp/cleanups/shared-result')).toHaveLength(1);
 expect(screen.getAllByRole('button', { name: 'Resume cleanup' })).toHaveLength(1);
 expect(screen.queryByRole('button', { name: 'Clean rollback material' })).toBeNull();
});

it('inspects another actor pending receipt without allocating a substitute retry key', async () => {
 operations({ operations: [{ ...row, undo_unavailable: true, cleaned_by: 'agent-cleanup', fields: [] }] });
 cleanupLookup({ id: 'agent-cleanup', operation_id: row.id, outcome: 'pending', materials: [] });
 setup(); await screen.findByText(messages['audit.cleanup.pending']);
 expect(screen.queryByRole('button', { name: 'Resume cleanup' })).toBeNull();
 expect(screen.queryByRole('button', { name: 'Clean rollback material' })).toBeNull();
 expect(stub.calls.filter((req) => req.method === 'POST')).toHaveLength(0);
});

it('allows a failed durable result lookup to be retried without claiming completion', async () => {
 operations({ operations: [{ ...row, undo_unavailable: true, cleaned_by: 'cleanup3', fields: [] }] });
 cleanupLookup(inTurn(networkError(), { id: 'cleanup3', operation_id: row.id, outcome: 'pending', retry_request_key: 'key3', materials: [] }));
 setup(); await screen.findByRole('alert');
 expect(screen.queryByText(messages['audit.cleanup.complete'])).toBeNull();
 fireEvent.click(screen.getByRole('button', { name: 'Reload cleanup result' }));
 await screen.findByRole('button', { name: 'Resume cleanup' });
 expect(stub.requests('GET', '/api/mcp/cleanups/cleanup3')).toHaveLength(2);
});
it.each([
 ['en-US', messages, 'Franchise relation: #7 → #9 · Sequel'],
 ['zh-CN', zhMessages, '作品群关系：#7 → #9 · 续作'],
] as const)('shows which franchise relation an agent added and why in %s', async (locale, translations, described) => {
 operations({ operations: [{ ...row, kind: 'relation', reason: 'Second volume afterword names it the sequel', before: state, after: state, fields: [], relation: { id: 3, source_series_id: 7, target_series_id: 9, relation_type: 'sequel' } }] });
 render(<LocaleProvider initialLocale={locale} initialMessages={translations} fallbackMessages={messages}><SettingsMetadataOperationsPage /></LocaleProvider>);
 expect(await screen.findByText(described)).toBeTruthy();
 expect(screen.getByText('Second volume afterword names it the sequel')).toBeTruthy();
});

// SeriesReader 是同一会话里读系列 #7 的消费者，显示它读到的刷新水位。
function SeriesReader() {
 return <output aria-label="Series refresh">{useLibraryRefresh({ seriesId: '7' })}</output>;
}
it('refreshes readers of the series only when an undo actually restored it', async () => {
 vi.stubGlobal('EventSource', class { close() {} });
 operations({ operations: [row] });
 undo(inTurn({ ...row, id: 'conflict', kind: 'undo', parent_id: 'op1', outcome: 'conflict', applied: false }, { ...row, id: 'undo1', kind: 'undo', parent_id: 'op1', applied: true }));
 render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><ApplicationSessionProvider identity="1:admin" isAdmin><SettingsMetadataOperationsPage /><SeriesReader /></ApplicationSessionProvider></LocaleProvider>);
 await screen.findByText('Space journey');
 fireEvent.click(screen.getByRole('button', { name: 'Undo operation' }));
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByRole('status');
 expect(screen.getByLabelText('Series refresh').textContent).toBe('0');

 fireEvent.click(screen.getAllByRole('button', { name: 'Undo operation' })[0]);
 fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
 await screen.findByText('Undone');
 expect(screen.getByLabelText('Series refresh').textContent).toBe('1');
});
