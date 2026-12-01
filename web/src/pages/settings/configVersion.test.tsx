/** @vitest-environment jsdom */
import { act, fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SettingsProvider, useSettings } from '../../features/settings-editor';
import { fetchStub, jsonResponse, networkError, type FetchStub } from '../../test/fetchStub';
import { SettingsPublicationNotice } from './SettingsPublicationNotice';
const mocks = vi.hoisted(() => ({ toast: vi.fn(), t: (key: string) => key }));
vi.mock('../../components/ToastProvider', () => ({ useToast: () => ({ showToast: mocks.toast }) }));
vi.mock('../../i18n/LocaleProvider', () => ({ useI18n: () => ({ t: mocks.t }), getClientLocale: () => 'en-US', translateInLocale: (_locale: string, key: string) => key }));
function Editor() {
 const { loading, config, setConfig, saveConfig, hasSectionChanges, hasSectionConflict, discardSection, fieldErrors } = useSettings();
 if (loading || !config) return <span>Loading</span>;
 return <><SettingsPublicationNotice /><output aria-label="Library conflict">{String(hasSectionConflict?.('library') ?? false)}</output><button onClick={() => void discardSection?.('library')}>Reload library</button><output aria-label="Library dirty">{String(hasSectionChanges('library'))}</output><output aria-label="Workers errors">{fieldErrors('scanner.workers').join('|')}</output><input aria-label="Workers" value={config.scanner.workers} onChange={(event) => setConfig({ ...config, scanner: { ...config.scanner, workers: Number(event.target.value) } })} /><input aria-label="API key" value={config.llm.api_key ?? ''} onChange={(event) => setConfig({ ...config, llm: { ...config.llm, api_key: event.target.value } })} /><input aria-label="Archive pool" value={config.scanner.archive_pool_size ?? ''} readOnly /><button onClick={() => void saveConfig('library')}>Save</button><button onClick={() => void saveConfig('media')}>Save media</button></>;
}
const config = { server: {}, database: {}, library: { storage_policies: [] }, cache: {}, logging: {}, scanner: { workers: 4 }, llm: { api_key: '__mm_secret_unchanged__' }, tasks: {}, protocols: {}, koreader: { enabled: false, base_path: '/koreader', match_mode: 'binary_hash' } };
const valid = { valid: true, issues: [] };
const versionChanged = '设置已在别处保存过（比如另一个标签页），请重新载入后再改。';
const conflict = () => jsonResponse({ code: 'version_changed', error: versionChanged }, { status: 409 });
function envelope(served: object = config, etag = '"version-one"') {
 return jsonResponse({ config: served, validation: valid, capabilities: {} }, { headers: { ETag: etag } });
}
let stub: FetchStub;
const saves = () => stub.requests('POST', '/api/system/config');
const configReads = () => stub.requests('GET', '/api/system/config').length;
beforeEach(() => {
 vi.clearAllMocks();
 stub = fetchStub();
 stub.on('GET', '/api/system/config', envelope());
 stub.on('GET', '/api/system/koreader', jsonResponse(config.koreader, { headers: { ETag: '"version-one"' } }));
 stub.on('GET', '/api/system/koreader/accounts', []);
 stub.on('POST', '/api/system/config', { validation: valid });
});
afterEach(cleanup);
it('keeps edits made while saving and advances only to the acknowledged save baseline', async () => {
 const gate = Promise.withResolvers<Response>();
 stub.on('POST', '/api/system/config', () => gate.promise);
 render(<SettingsProvider><Editor /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
 fireEvent.click(screen.getByText('Save'));
 await waitFor(() => expect(saves()).toHaveLength(1));
 stub.on('POST', '/api/system/config', { validation: valid });
 fireEvent.change(screen.getByLabelText('Workers'), { target: { value: '9' } });
 const saved = { ...config, scanner: { ...config.scanner, workers: 7 } };
 stub.on('GET', '/api/system/config', envelope(saved, '"version-two"'));
 await act(async () => gate.resolve(jsonResponse({ config: saved, validation: valid }, { headers: { ETag: '"version-two"' } })));
 await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.configSaved', 'success'));
 expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('9');
 expect(screen.getByLabelText('Library dirty').textContent).toBe('true');
 fireEvent.click(screen.getByText('Save'));
 await waitFor(() => expect(saves()).toHaveLength(2));
 expect(saves()[1].headers.get('If-Match')).toBe('"version-two"');
});
it('reports a saved configuration with pending restart instead of claiming immediate effects', async () => {
 stub.on('POST', '/api/system/config', { validation: valid, publication: { saved: true, published: true, version: '"version-two"', immediate: [], next_operation: ['scanner.workers'], restart_required: ['server.port'] } });
 render(<SettingsProvider><Editor /></SettingsProvider>);
 fireEvent.click(await screen.findByText('Save'));
 await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.configSavedRestart', 'success'));
 expect(screen.getByText('settings.publication.pendingRestart')).toBeTruthy();
 expect(screen.getByText('server.port')).toBeTruthy();
 expect(screen.getByText('scanner.workers')).toBeTruthy();
});

it('keeps a successful save distinct from a failed follow-up refresh', async () => {
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Editor /></SettingsProvider>);
  const save = await screen.findByText('Save');
  stub.on('GET', '/api/system/config', networkError());
  fireEvent.click(save);
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.configRefreshFailed', 'error'));
  expect(mocks.toast).not.toHaveBeenCalledWith('settings.toast.configSaveFailed', 'error');
 } finally { log.mockRestore(); }
});

it('sends the version belonging to the displayed server snapshot', async () => {
 render(<SettingsProvider><Editor /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
 fireEvent.click(screen.getByText('Save'));
 await waitFor(() => expect(saves()).toHaveLength(1));
 expect(saves()[0].body).toEqual(expect.objectContaining({ scanner: expect.objectContaining({ workers: 7 }) }));
 expect(saves()[0].headers.get('If-Match')).toBe('"version-one"');
});
it('retains the draft and says the version changed when another tab saved the settings first', async () => {
 stub.on('POST', '/api/system/config', conflict());
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Editor /></SettingsProvider>);
  fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(versionChanged, 'error'));
  expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('7');
  expect(screen.getByLabelText('Library conflict').textContent).toBe('true');
 } finally { log.mockRestore(); }
});

it('keeps the draft and shows the server field errors when validation rejects the save', async () => {
 const rejected = { valid: false, issues: [{ field: 'scanner.workers', message: 'workers must be between 1 and 64' }] };
 stub.on('POST', '/api/system/config', jsonResponse({ code: 'config_invalid', error: '设置没有通过校验，请按字段提示修改。', validation: rejected }, { status: 422 }));
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Editor /></SettingsProvider>);
  fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '700' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('设置没有通过校验，请按字段提示修改。', 'error'));
  expect(screen.getByLabelText('Workers errors').textContent).toBe('workers must be between 1 and 64');
  expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('700');
  expect(screen.getByLabelText('Library dirty').textContent).toBe('true');
  expect(screen.getByLabelText('Library conflict').textContent).toBe('false');
 } finally { log.mockRestore(); }
});

it('reports an unreachable server as a failed save without inventing a conflict', async () => {
 stub.on('POST', '/api/system/config', networkError());
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Editor /></SettingsProvider>);
  fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.configSaveFailed', 'error'));
  expect(screen.getByLabelText('Library conflict').textContent).toBe('false');
  expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('7');
 } finally { log.mockRestore(); }
});

it('retains the original version for a dirty library draft after another save reveals moved policies', async () => {
 const moved = { ...config, library: { storage_policies: [{ path: '/new-root', profile: 'hdd' }] } };
 stub.on('GET', '/api/system/config', () => configReads() === 1 ? envelope() : envelope(moved, '"version-two"'));
 stub.on('POST', '/api/system/config', () => saves().length === 1 ? { validation: valid } : conflict());
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Editor /></SettingsProvider>);
  fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
  fireEvent.click(screen.getByText('Save media'));
  await waitFor(() => expect(configReads()).toBe(2));
  expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('7');
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(versionChanged, 'error'));
  expect(saves()[1].headers.get('If-Match')).toBe('"version-one"');
 } finally { log.mockRestore(); }
});

it('keeps a conflict visible until explicitly discarding this section and reloads its version', async () => {
 stub.on('POST', '/api/system/config', conflict());
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Editor /></SettingsProvider>);
  fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(screen.getByLabelText('Library conflict').textContent).toBe('true'));
  expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('7');
  stub.on('POST', '/api/system/config', { validation: valid });
  stub.on('GET', '/api/system/config', envelope({ ...config, scanner: { workers: 11 } }, '"version-three"'));
  fireEvent.click(screen.getByText('Reload library'));
  await waitFor(() => expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('11'));
  expect(screen.getByLabelText('Library conflict').textContent).toBe('false');
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(saves()).toHaveLength(2));
  expect(saves()[1].headers.get('If-Match')).toBe('"version-three"');
 } finally { log.mockRestore(); }
});

it('accepts normalized saved fields without overwriting a field edited during the save', async () => {
 const gate = Promise.withResolvers<Response>();
 stub.on('POST', '/api/system/config', () => gate.promise);
 render(<SettingsProvider><Editor /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
 fireEvent.click(screen.getByText('Save'));
 await waitFor(() => expect(saves()).toHaveLength(1));
 fireEvent.change(screen.getByLabelText('Workers'), { target: { value: '9' } });
 const saved = { ...config, scanner: { workers: 7, archive_pool_size: 12 } };
 stub.on('GET', '/api/system/config', envelope(saved, '"two"'));
 await act(async () => gate.resolve(jsonResponse({ config: saved, validation: valid }, { headers: { ETag: '"two"' } })));
 await waitFor(() => expect((screen.getByLabelText('Archive pool') as HTMLInputElement).value).toBe('12'));
 expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('9');
});

it('does not rebase a dirty section when an unrelated save refreshes an unchanged server section', async () => {
 stub.on('GET', '/api/system/config', () => envelope(config, configReads() === 1 ? '"version-one"' : '"version-two"'));
 render(<SettingsProvider><Editor /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
 fireEvent.click(screen.getByText('Save media'));
 await waitFor(() => expect(configReads()).toBe(2));
 expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('7');
 fireEvent.click(screen.getByText('Save'));
 await waitFor(() => expect(saves()).toHaveLength(2));
 expect(saves()[1].headers.get('If-Match')).toBe('"version-one"');
});

it('saves only the selected section and retains unsaved credentials across the refresh', async () => {
 render(<SettingsProvider><Editor /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('Workers'), { target: { value: '7' } });
 fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'local-unsaved-key' } });
 fireEvent.click(screen.getByText('Save media'));
 await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.configSaved', 'success'));
 const [save] = saves();
 expect(save.body).toEqual(expect.objectContaining({ scanner: expect.objectContaining({ workers: 4 }), llm: expect.objectContaining({ api_key: '__mm_secret_unchanged__' }) }));
 expect((screen.getByLabelText('Workers') as HTMLInputElement).value).toBe('7');
 expect((screen.getByLabelText('API key') as HTMLInputElement).value).toBe('local-unsaved-key');
 expect(screen.getByLabelText('Library dirty').textContent).toBe('true');
});
