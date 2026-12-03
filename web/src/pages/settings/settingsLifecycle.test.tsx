/** @vitest-environment jsdom */
import { useLayoutEffect, useRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SettingsProvider, useSettings } from '../../features/settings-editor';
import { fetchStub, hang, jsonResponse, networkError, responseHandled, timeoutError, type FetchStub } from '../../test/fetchStub';
import { SettingsConnectionsPage } from './SettingsConnectionsPage';
import { SettingsKOReaderPage } from './SettingsKOReaderPage';
import { useConnectionTest } from '../../features/settings-actions/ConnectionTestingProvider';
import { useKOReaderDiagnostics, useKOReaderEditing } from '../../features/koreader-settings/KOReaderProvider';
import { koreaderAccount, koreaderDiagnostics, koreaderSystem } from '../../test/fixtures';
const mocks = vi.hoisted(() => ({ toast: vi.fn(), t: (key: string, values?: { url?: string }) => values?.url ? `${key}: ${values.url}` : key }));
vi.mock('../../components/ToastProvider', () => ({ useToast: () => ({ showToast: mocks.toast }) }));
vi.mock('../../i18n/LocaleProvider', () => ({ useI18n: () => ({ t: mocks.t }), getClientLocale: () => 'en-US', translateInLocale: (_locale: string, key: string) => key }));
const config = { server: {}, database: {}, library: {}, cache: {}, logging: {}, scanner: { workers: 4 }, tasks: {}, llm: { provider: 'old' }, protocols: {}, koreader: { enabled: false, base_path: '/koreader', match_mode: 'binary_hash', allow_registration: false, path_ignore_extension: false } };
const status = koreaderSystem({ ...config.koreader, path_match_depth: 0 });
const devices = koreaderDiagnostics();
const valid = { valid: true, issues: [] };
const versionChanged = '设置已在别处保存过（比如另一个标签页），请重新载入后再改。';
const conflict = () => jsonResponse({ code: 'version_changed', error: versionChanged }, { status: 409 });
function envelope(served: object = config, etag = '"one"') {
 return jsonResponse({ config: served, validation: valid, capabilities: {} }, { headers: { ETag: etag } });
}
function Consumer() {
 const { config, loading, setConfig, hasSectionChanges, hasSectionConflict, discardSection } = useSettings();
 const connection = useConnectionTest();
 const diagnostics = useKOReaderDiagnostics();
 const editor = useKOReaderEditing();
 if (loading || !config) return <span>Loading</span>;
 return <><output>Ready</output><output aria-label="Account action">{String(diagnostics.accountActionId)}</output><output aria-label="Published KOReader path">{diagnostics.koreaderStatus?.base_path}</output><output aria-label="KOReader dirty">{String(hasSectionChanges('koreader'))}</output><output aria-label="KOReader conflict">{String(hasSectionConflict('koreader'))}</output><output aria-label="KOReader path errors">{editor.koreaderFieldErrors('koreader.base_path').join('|')}</output><button onClick={() => void discardSection('koreader')}>Reload KOReader</button><input aria-label="Provider" value={config.llm.provider} onChange={(event) => setConfig({ ...config, llm: { ...config.llm, provider: event.target.value } })} /><button onClick={() => void connection.handleTestLLM()}>Test connection</button><output aria-label="Connection result">{connection.llmTestResult}</output><button onClick={() => void diagnostics.fetchKOReaderDevices()}>Load devices</button><output aria-label="Device count">{diagnostics.koreaderDevices?.summary.device_count}</output><input aria-label="KOReader path" value={editor.koreaderForm?.base_path || ''} onChange={(event) => editor.setKOReaderForm({ ...editor.koreaderForm!, base_path: event.target.value })} /><button onClick={() => void editor.saveKOReader()}>Save KOReader</button><button onClick={() => void diagnostics.handleToggleKOReaderAccount(koreaderAccount(1, { username: 'reader', enabled: false }))}>Toggle account</button></>;
}
let stub: FetchStub;
const koreaderSaves = () => stub.requests('POST', '/api/system/koreader');
beforeEach(() => {
 vi.clearAllMocks();
 stub = fetchStub();
 stub.on('GET', '/api/system/config', envelope());
 stub.on('GET', '/api/system/koreader', jsonResponse(status, { headers: { ETag: '"one"' } }));
 stub.on('GET', '/api/system/koreader/accounts', []);
 stub.on('GET', '/api/system/koreader/unmatched', []);
 stub.on('GET', '/api/system/koreader/devices', devices);
});
afterEach(cleanup);
it('keeps the production KOReader page usable after saving and refreshing device diagnostics', async () => {
 render(<SettingsProvider><SettingsKOReaderPage /></SettingsProvider>);
 const path = await screen.findByDisplayValue('/koreader');
 fireEvent.change(path, { target: { value: '/saved' } });
 stub.on('POST', '/api/system/koreader', jsonResponse({ ...status, base_path: '/saved' }, { headers: { ETag: '"two"' } }));
 stub.on('GET', '/api/system/config', envelope({ ...config, koreader: { ...config.koreader, base_path: '/saved' } }, '"two"'));
 stub.on('GET', '/api/system/koreader/devices', { ...devices, summary: { ...devices.summary, device_count: 2 } });
 fireEvent.click(screen.getByText('settings.koreader.save'));
 await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.koreaderSaved', 'success'));
 await waitFor(() => expect(screen.getByDisplayValue('/saved')).toBeTruthy());
 expect(await screen.findByText('2')).toBeTruthy();
 expect(screen.getByText('settings.koreader.devicesTitle')).toBeTruthy();
 const [save] = koreaderSaves();
 expect(save.body).toEqual(expect.objectContaining({ base_path: '/saved' }));
 expect(save.headers.get('If-Match')).toBe('"one"');
 const [refresh] = stub.requests('GET', '/api/system/koreader/devices');
 expect(refresh.query.get('limit')).toBe('20');
 expect(stub.requests('GET', '/api/system/koreader/unmatched')[0].query.get('limit')).toBe('12');
});
it('does not show a late connection result under a newly edited provider', async () => {
 const gate = Promise.withResolvers<Response>();
 stub.on('POST', '/api/system/test-llm', () => gate.promise);
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 fireEvent.click(await screen.findByText('Test connection'));
 await waitFor(() => expect(stub.requests('POST', '/api/system/test-llm')).toHaveLength(1));
 expect(stub.requests('POST', '/api/system/test-llm')[0].body).toEqual({ provider: 'old', prompt: 'settings.ai.defaultTestPrompt' });
 fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'new' } });
 await act(async () => gate.resolve(jsonResponse({ response: 'old provider result' })));
 expect(screen.getByLabelText('Connection result').textContent).toBe('');
 expect(mocks.toast).not.toHaveBeenCalledWith('settings.toast.llmTestSucceeded', 'success');
});

it.each([
 ['why the LLM refused the test, in the interface language', jsonResponse({ code: 'llm_model_not_found', error: 'LLM 服务上找不到这个模型：请检查模型名；用 Ollama 时要先拉取模型。' }, { status: 500 }), 'common.errorPrefix: LLM 服务上找不到这个模型：请检查模型名；用 Ollama 时要先拉取模型。'],
 ['the localized fallback when the test times out', timeoutError(), 'common.errorPrefix: settings.toast.llmTestFallback'],
])('shows %s', async (_label, reply, shown) => {
 stub.on('POST', '/api/system/test-llm', reply);
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 fireEvent.click(await screen.findByText('Test connection'));
 await waitFor(() => expect(screen.getByLabelText('Connection result').textContent).toBe(shown));
 expect(mocks.toast).toHaveBeenCalledWith('settings.toast.llmTestFailed', 'error');
});

// StartOnArrival 在配置到达的那次提交里、被动 effect 运行之前发起连接测试：用户在按钮刚出现时就点下去，就是这个时序。
function StartOnArrival() {
 const { config } = useSettings();
 const { handleTestLLM, llmTestResult } = useConnectionTest();
 const started = useRef(false);
 useLayoutEffect(() => {
  if (!config || started.current) return;
  started.current = true;
  void handleTestLLM();
 }, [config, handleTestLLM]);
 return <output aria-label="Connection result">{llmTestResult}</output>;
}
it('keeps a connection test started right as its input appears', async () => {
 stub.on('POST', '/api/system/test-llm', { response: 'pong' });
 render(<SettingsProvider><StartOnArrival /></SettingsProvider>);
 await waitFor(() => expect(stub.requests('POST', '/api/system/test-llm')).toHaveLength(1));
 await waitFor(() => expect(screen.getByLabelText('Connection result').textContent).toBe('pong'));
 expect(mocks.toast).toHaveBeenCalledWith('settings.toast.llmTestSucceeded', 'success');
});

it('keeps the latest device diagnostics when earlier requests finish late', async () => {
 const finish: Array<PromiseWithResolvers<Response>> = [];
 stub.on('GET', '/api/system/koreader/devices', () => { const gate = Promise.withResolvers<Response>(); finish.push(gate); return gate.promise; });
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 fireEvent.click(await screen.findByText('Load devices'));
 fireEvent.click(screen.getByText('Load devices'));
 await waitFor(() => expect(finish).toHaveLength(2));
 await act(async () => finish[1].resolve(jsonResponse({ ...devices, summary: { ...devices.summary, device_count: 2 } })));
 expect(screen.getByLabelText('Device count').textContent).toBe('2');
 await act(async () => finish[0].resolve(jsonResponse({ ...devices, summary: { ...devices.summary, device_count: 1 } })));
 expect(screen.getByLabelText('Device count').textContent).toBe('2');
});

it('loads configuration independently while account diagnostics are unavailable', async () => {
 stub.on('GET', '/api/system/koreader/accounts', hang());
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 expect(await screen.findByText('Ready')).toBeTruthy();
});

it('does not let account diagnostics replace a dirty KOReader form or its version', async () => {
 stub.on('POST', '/api/system/koreader/accounts/1/toggle', {});
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('KOReader path'), { target: { value: '/local-draft' } });
 stub.on('GET', '/api/system/koreader', jsonResponse({ ...config.koreader, base_path: '/external' }, { headers: { ETag: '"two"' } }));
 fireEvent.click(screen.getByText('Toggle account'));
 await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.koreaderAccountToggled', 'success'));
 expect(stub.requests('POST', '/api/system/koreader/accounts/1/toggle')[0].body).toEqual({ enabled: true });
 expect((screen.getByLabelText('KOReader path') as HTMLInputElement).value).toBe('/local-draft');
 stub.on('POST', '/api/system/koreader', conflict());
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  fireEvent.click(screen.getByText('Save KOReader'));
  await waitFor(() => expect(koreaderSaves()).toHaveLength(1));
  expect(koreaderSaves()[0].headers.get('If-Match')).toBe('"one"');
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(versionChanged, 'error'));
  expect((screen.getByLabelText('KOReader path') as HTMLInputElement).value).toBe('/local-draft');
 } finally { log.mockRestore(); }
});

it('reports a refresh failure once when a later account action takes over an earlier one still refreshing', async () => {
 stub.on('POST', '/api/system/koreader/accounts/1/toggle', {});
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 await waitFor(() => expect(screen.getByLabelText('Published KOReader path').textContent).toBe('/koreader'));
 await responseHandled(stub.requests('GET', '/api/system/koreader/accounts')[0]);
 // 第一次操作之后的重取一直不答，直到被第二次操作的重取取代；第二次的重取全部失败。
 for (const path of ['/api/system/koreader', '/api/system/koreader/accounts', '/api/system/koreader/devices']) stub.on('GET', path, hang());
 fireEvent.click(screen.getByText('Toggle account'));
 await waitFor(() => expect(stub.requests('GET', '/api/system/koreader/devices')).toHaveLength(1));
 for (const path of ['/api/system/koreader', '/api/system/koreader/accounts', '/api/system/koreader/devices']) stub.on('GET', path, networkError());
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  fireEvent.click(screen.getByText('Toggle account'));
  await waitFor(() => expect(stub.requests('GET', '/api/system/koreader/devices')).toHaveLength(2));
  // 两次操作的重取都结束之后，账号操作的进行中标记才清掉。
  await waitFor(() => expect(screen.getByLabelText('Account action').textContent).toBe('null'));
  expect(mocks.toast.mock.calls.filter(([key]) => key === 'settings.toast.koreaderAccountToggled')).toHaveLength(2);
  expect(mocks.toast.mock.calls.filter(([key]) => key === 'settings.toast.configRefreshFailed')).toHaveLength(1);
 } finally { log.mockRestore(); }
});

it('keeps the KOReader draft and shows the server field errors when validation rejects the save', async () => {
 const rejected = { valid: false, issues: [{ field: 'koreader.base_path', message: 'base path must start with /' }] };
 const configInvalid = '设置没有通过校验，请按字段提示修改。';
 stub.on('POST', '/api/system/koreader', jsonResponse({ code: 'config_invalid', error: configInvalid, validation: rejected }, { status: 422 }));
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Consumer /></SettingsProvider>);
  fireEvent.change(await screen.findByLabelText('KOReader path'), { target: { value: 'relative' } });
  fireEvent.click(screen.getByText('Save KOReader'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(configInvalid, 'error'));
  expect(screen.getByLabelText('KOReader path errors').textContent).toBe('base path must start with /');
  expect((screen.getByLabelText('KOReader path') as HTMLInputElement).value).toBe('relative');
  expect(screen.getByLabelText('KOReader dirty').textContent).toBe('true');
  expect(screen.getByLabelText('KOReader conflict').textContent).toBe('false');
 } finally { log.mockRestore(); }
});

it('reports a KOReader save the server failed without claiming a conflict or invalid settings', async () => {
 stub.on('POST', '/api/system/koreader', jsonResponse({ code: 'internal' }, { status: 500 }));
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Consumer /></SettingsProvider>);
  fireEvent.change(await screen.findByLabelText('KOReader path'), { target: { value: '/kept' } });
  fireEvent.click(screen.getByText('Save KOReader'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.koreaderSaveFailed', 'error'));
  expect(screen.getByLabelText('KOReader conflict').textContent).toBe('false');
  expect((screen.getByLabelText('KOReader path') as HTMLInputElement).value).toBe('/kept');
 } finally { log.mockRestore(); }
});

it('shows why the server refused a new KOReader account', async () => {
 const taken = 'KOReader 用户名已存在';
 stub.on('POST', '/api/system/koreader/accounts', jsonResponse({ code: 'koreader_username_taken', error: taken }, { status: 409 }));
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><SettingsKOReaderPage /></SettingsProvider>);
  fireEvent.change(await screen.findByPlaceholderText('settings.koreader.newAccountPlaceholder'), { target: { value: 'reader' } });
  fireEvent.click(screen.getByText('settings.koreader.createAccount'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(taken, 'error'));
  expect(stub.requests('POST', '/api/system/koreader/accounts')[0].body).toEqual({ username: 'reader' });
  expect((screen.getByPlaceholderText('settings.koreader.newAccountPlaceholder') as HTMLInputElement).value).toBe('reader');
 } finally { log.mockRestore(); }
});

it('preserves KOReader edits made during a save and uses the acknowledged version next time', async () => {
 const gate = Promise.withResolvers<Response>();
 stub.on('POST', '/api/system/koreader', () => gate.promise);
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('KOReader path'), { target: { value: '/sent' } });
 fireEvent.click(screen.getByText('Save KOReader'));
 await waitFor(() => expect(koreaderSaves()).toHaveLength(1));
 fireEvent.change(screen.getByLabelText('KOReader path'), { target: { value: '/newer' } });
 const saved = { ...config.koreader, base_path: '/sent' };
 stub.on('GET', '/api/system/config', envelope({ ...config, koreader: saved }, '"two"'));
 await act(async () => gate.resolve(jsonResponse(saved, { headers: { ETag: '"two"' } })));
 expect((screen.getByLabelText('KOReader path') as HTMLInputElement).value).toBe('/newer');
 stub.on('POST', '/api/system/koreader', conflict());
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  fireEvent.click(screen.getByText('Save KOReader'));
  await waitFor(() => expect(koreaderSaves()).toHaveLength(2));
  expect(koreaderSaves()[1].headers.get('If-Match')).toBe('"two"');
 } finally { log.mockRestore(); }
});

it('keeps a committed KOReader save distinct from follow-up refresh failure', async () => {
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('KOReader path'), { target: { value: '/saved' } });
 stub.on('POST', '/api/system/koreader', jsonResponse({ ...config.koreader, base_path: '/saved' }, { headers: { ETag: '"two"' } }));
 stub.on('GET', '/api/system/config', networkError());
 stub.on('GET', '/api/system/koreader', networkError());
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  fireEvent.click(screen.getByText('Save KOReader'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.configRefreshFailed', 'error'));
  expect(mocks.toast).toHaveBeenCalledWith('settings.toast.koreaderSaved', 'success');
  expect(mocks.toast).not.toHaveBeenCalledWith('settings.toast.koreaderSaveFailed', 'error');
  expect((screen.getByLabelText('KOReader path') as HTMLInputElement).value).toBe('/saved');
  expect(screen.getByLabelText('KOReader dirty').textContent).toBe('false');
  expect(screen.getByLabelText('Published KOReader path').textContent).toBe('/saved');
  stub.on('POST', '/api/system/koreader', conflict());
  fireEvent.click(screen.getByText('Save KOReader'));
  await waitFor(() => expect(koreaderSaves()).toHaveLength(2));
  expect(koreaderSaves()[1].headers.get('If-Match')).toBe('"two"');
 } finally { log.mockRestore(); }
});

it('does not publish save results after the editing consumer unmounts', async () => {
 const gate = Promise.withResolvers<Response>();
 stub.on('POST', '/api/system/koreader', () => gate.promise);
 const view = render(<SettingsProvider><Consumer /></SettingsProvider>);
 fireEvent.click(await screen.findByText('Save KOReader'));
 await waitFor(() => expect(koreaderSaves()).toHaveLength(1));
 view.unmount();
 await act(async () => gate.resolve(jsonResponse(config.koreader, { headers: { ETag: '"two"' } })));
 expect(mocks.toast).not.toHaveBeenCalled();
});

it('disables both protocol toggles until the connections save completes', async () => {
 stub.on('GET', '/api/system/client-connections', { base_url: 'http://localhost', endpoints: [], status: { opds_enabled: false, mihon_enabled: false } });
 const gate = Promise.withResolvers<Response>();
 stub.on('POST', '/api/system/config', () => gate.promise);
 render(<SettingsProvider><Consumer /><SettingsConnectionsPage /></SettingsProvider>);
 await screen.findByText('Ready');
 const opds = await screen.findByRole('button', { name: 'OPDS' });
 const mihon = screen.getByRole('button', { name: 'Mihon' });
 fireEvent.click(opds);
 await waitFor(() => expect(stub.requests('POST', '/api/system/config')).toHaveLength(1));
 expect(stub.requests('POST', '/api/system/config')[0].body).toEqual(expect.objectContaining({ protocols: { opds: { enabled: true } } }));
 expect((opds as HTMLButtonElement).disabled).toBe(true);
 expect((mihon as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(mihon);
 expect(stub.requests('POST', '/api/system/config')).toHaveLength(1);
 expect(mocks.toast).not.toHaveBeenCalledWith('settings.connections.protocolEnabledToast', 'success');
 await act(async () => gate.resolve(jsonResponse({ validation: valid }, { headers: { ETag: '"two"' } })));
 await waitFor(() => expect((mihon as HTMLButtonElement).disabled).toBe(false));
 expect(mocks.toast.mock.calls.filter(([key]) => key === 'settings.connections.protocolEnabledToast')).toHaveLength(1);
});

it.each([
 ['an invalid configuration when validation rejects it', jsonResponse({ code: 'config_invalid', validation: { valid: false, issues: [] } }, { status: 422 }), 'settings.toast.configInvalid'],
 ['the server reason when the server explains the failure', jsonResponse({ error: 'boom' }, { status: 500 }), 'boom'],
 ['a failed save when the server cannot be reached', networkError(), 'settings.toast.configSaveFailed'],
])('reports a protocol toggle rejected as %s', async (_label, reply, toast) => {
 stub.on('GET', '/api/system/client-connections', { base_url: 'http://localhost', endpoints: [], status: { opds_enabled: false, mihon_enabled: false } });
 stub.on('POST', '/api/system/config', reply);
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><SettingsConnectionsPage /></SettingsProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'OPDS' }));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(toast, 'error'));
  expect(mocks.toast.mock.calls.filter(([, level]) => level === 'error')).toEqual([[toast, 'error']]);
  expect(mocks.toast).not.toHaveBeenCalledWith('settings.connections.protocolEnabledToast', 'success');
 } finally { log.mockRestore(); }
});

it('refreshes the production KOReader setup URL after explicit conflict reload', async () => {
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  render(<SettingsProvider><Consumer /><SettingsKOReaderPage /></SettingsProvider>);
  fireEvent.change(await screen.findByLabelText('KOReader path'), { target: { value: '/local' } });
  stub.on('POST', '/api/system/koreader', conflict());
  fireEvent.click(screen.getByText('Save KOReader'));
  await waitFor(() => expect(screen.getByLabelText('KOReader conflict').textContent).toBe('true'));
  stub.on('GET', '/api/system/config', envelope({ ...config, koreader: { ...config.koreader, base_path: '/other-admin' } }, '"two"'));
  stub.on('GET', '/api/system/koreader', { ...status, base_path: '/other-admin' });
  fireEvent.click(screen.getByText('Reload KOReader'));
  await waitFor(() => expect(screen.getByLabelText('KOReader conflict').textContent).toBe('false'));
  expect((screen.getByLabelText('KOReader path') as HTMLInputElement).value).toBe('/other-admin');
  await waitFor(() => expect(screen.getByText(`settings.koreader.setupDescription: ${window.location.origin}/other-admin`)).toBeTruthy());
  expect(mocks.toast).not.toHaveBeenCalledWith('settings.toast.koreaderSaved', 'success');
 } finally { log.mockRestore(); }
});

function ProtocolConsumer() {
 const { loading, saveProtocols } = useSettings();
 const [result, setResult] = useState('');
 if (loading) return null;
 return <><button onClick={() => void saveProtocols('opds', true)}>Start OPDS</button><button onClick={() => void saveProtocols('mihon', true).then((value) => setResult(String(value?.committed)))}>Request Mihon</button><output aria-label="Mihon committed">{result}</output></>;
}
it('returns an explicit uncommitted result for a skipped protocol request', async () => {
 const gate = Promise.withResolvers<Response>();
 stub.on('POST', '/api/system/config', () => gate.promise);
 render(<SettingsProvider><ProtocolConsumer /></SettingsProvider>);
 fireEvent.click(await screen.findByText('Start OPDS'));
 await waitFor(() => expect(stub.requests('POST', '/api/system/config')).toHaveLength(1));
 fireEvent.click(screen.getByText('Request Mihon'));
 await waitFor(() => expect(screen.getByLabelText('Mihon committed').textContent).toBe('false'));
 expect(stub.requests('POST', '/api/system/config')).toHaveLength(1);
 await act(async () => gate.resolve(jsonResponse({ validation: valid })));
});
it('does not replace reloaded KOReader status with a late pre-reload response', async () => {
 const gate = Promise.withResolvers<Response>();
 stub.on('GET', '/api/system/koreader', () => gate.promise);
 render(<SettingsProvider><Consumer /><SettingsKOReaderPage /></SettingsProvider>);
 await screen.findByText('Ready');
 await waitFor(() => expect(stub.requests('GET', '/api/system/koreader')).toHaveLength(1));
 stub.on('GET', '/api/system/koreader', { ...status, base_path: '/reloaded' });
 fireEvent.click(screen.getByText('Reload KOReader'));
 await waitFor(() => expect(screen.getByLabelText('Published KOReader path').textContent).toBe('/reloaded'));
 await act(async () => gate.resolve(jsonResponse(status)));
 expect(screen.getByText(`settings.koreader.setupDescription: ${window.location.origin}/reloaded`)).toBeTruthy();
});
it('reports status refresh failure separately after acknowledging an explicit KOReader reload', async () => {
 render(<SettingsProvider><Consumer /></SettingsProvider>);
 fireEvent.change(await screen.findByLabelText('KOReader path'), { target: { value: '/local' } });
 await waitFor(() => expect(screen.getByLabelText('Published KOReader path').textContent).toBe('/koreader'));
 stub.on('GET', '/api/system/koreader', networkError());
 stub.on('GET', '/api/system/config', envelope({ ...config, koreader: { ...config.koreader, base_path: '/reloaded' } }, '"two"'));
 const log = vi.spyOn(console, 'error').mockImplementation(() => {});
 try {
  fireEvent.click(screen.getByText('Reload KOReader'));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('settings.toast.configRefreshFailed', 'error'));
  expect((screen.getByLabelText('KOReader path') as HTMLInputElement).value).toBe('/reloaded');
  expect(screen.getByLabelText('KOReader dirty').textContent).toBe('false');
  expect(mocks.toast).not.toHaveBeenCalledWith('settings.toast.koreaderSaved', 'success');
  expect(mocks.toast).not.toHaveBeenCalledWith('settings.toast.koreaderSaveFailed', 'error');
 } finally { log.mockRestore(); }
});
