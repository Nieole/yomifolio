/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettingsMCPPage } from './SettingsMCPPage';
import { SettingsProvider } from '../../features/settings-editor';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/en-US';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: true, user: { id: 1 } }) }));
// 页面现在会读服务器配置（mcp 分区）并渲染站内说明，凭据用例只关心凭据接口，故把两者一并替换。
vi.mock('../../features/mcp-docs', () => ({ docHtml: () => '<h1>Client setup guide</h1>' }));
const row = { id: 'credential', user_id: 1, name: 'Catalogue', library_ids: [7], capabilities: ['read', 'cleanup'], revoked: false };
const config = { server: {}, database: {}, library: {}, cache: {}, logging: {}, scanner: {}, tasks: {}, llm: {}, protocols: {}, koreader: {}, mcp: { public_url: 'https://library.example.com', allow_lan_http: false } };
let stub: FetchStub;
beforeEach(() => {
 stub = fetchStub();
 stub.on('GET', '/api/system/config', jsonResponse({ config, validation: { valid: true, issues: [] }, capabilities: {} }, { headers: { ETag: '"one"' } }));
 stub.on('GET', '/api/system/koreader', config.koreader);
 stub.on('GET', '/api/system/koreader/accounts', []);
 stub.on('GET', '/api/mcp/credentials', [row]);
 stub.on('GET', '/api/users', [{ id: 1, username: 'owner' }]);
 stub.on('GET', '/api/libraries', [{ id: 7, name: 'Comics' }]);
});
afterEach(() => { cleanup(); window.localStorage.clear(); });
function setup() { render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}><SettingsProvider><SettingsMCPPage /></SettingsProvider></LocaleProvider>); }
it('issues independent scoped credentials and shows the secret only until dismissed', async () => {
 stub.on('POST', '/api/mcp/credentials', { ...row, id: 'new', name: 'Research', token: 'one-time-secret' }); setup();
 await screen.findByText('Catalogue');
 fireEvent.change(screen.getByLabelText('Credential name'), { target: { value: 'Research' } });
 fireEvent.click(screen.getByLabelText('Comics'));
 fireEvent.click(screen.getByRole('button', { name: 'Issue credential' }));
 await screen.findByText('one-time-secret');
 expect(stub.requests('POST', '/api/mcp/credentials').map((req) => req.body)).toEqual([{ user_id: 1, name: 'Research', library_ids: [7], capabilities: ['read'] }]);
 fireEvent.click(screen.getByRole('button', { name: 'Dismiss secret' }));
 expect(screen.queryByText('one-time-secret')).toBeNull();
});
it('narrows from the authoritative result and revokes without a list reload', async () => {
 stub.on('PATCH', '/api/mcp/credentials/credential', { ...row, capabilities: ['read'] });
 stub.on('DELETE', '/api/mcp/credentials/credential', { revoked: true }); setup(); await screen.findByText('Catalogue');
 fireEvent.click(screen.getByRole('button', { name: 'Narrow restrictions' }));
 fireEvent.click(screen.getByLabelText('Cleanup'));
 fireEvent.click(screen.getByRole('button', { name: 'Save restrictions' }));
 await waitFor(() => expect(stub.requests('PATCH', '/api/mcp/credentials/credential')).toHaveLength(1));
 expect(stub.requests('PATCH', '/api/mcp/credentials/credential')[0].body).toEqual(expect.objectContaining({ capabilities: ['read'] }));
 await waitFor(() => expect(screen.queryByRole('button', { name: 'Save restrictions' })).toBeNull());
 fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
 fireEvent.click(screen.getByRole('button', { name: 'Confirm revocation' }));
 await screen.findByText('Revoked');
 expect(stub.requests('DELETE', '/api/mcp/credentials/credential')).toHaveLength(1);
 expect(stub.requests('GET', '/api/mcp/credentials')).toHaveLength(1);
});
it('keeps existing restrictions on conflict and shows the server explanation', async () => {
 stub.on('PATCH', '/api/mcp/credentials/credential', jsonResponse({ error: 'Restrictions changed; reload and retry' }, { status: 409 })); setup(); await screen.findByText('Catalogue');
 fireEvent.click(screen.getByRole('button', { name: 'Narrow restrictions' }));
 fireEvent.click(screen.getByLabelText('Cleanup')); fireEvent.click(screen.getByRole('button', { name: 'Save restrictions' }));
 expect((await screen.findByRole('alert')).textContent).toBe('Restrictions changed; reload and retry');
 expect(screen.getByRole('button', { name: 'Save restrictions' })).toBeTruthy();
});
it('shows the localized fallback when the credential list cannot be reached', async () => {
 stub.on('GET', '/api/mcp/credentials', jsonResponse({}, { status: 500 })); setup();
 expect((await screen.findByRole('alert')).textContent).toBe(messages['mcp.failed']);
});
it('offers only the capabilities a credential can still carry', async () => {
 setup(); await screen.findByText('Catalogue');
 const offered = ['Read', 'Metadata write', 'Scan control', 'Cleanup'];
 for (const label of offered) expect(screen.getByLabelText(label)).toBeTruthy();
 expect(screen.queryByLabelText('Internal LLM')).toBeNull();
 expect(screen.queryByText(/Internal LLM/)).toBeNull();
});
