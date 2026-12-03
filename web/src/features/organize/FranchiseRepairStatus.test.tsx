/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/zh-CN';
import { fetchStub } from '../../test/fetchStub';
import { franchiseState } from '../../test/fixtures';
import { FranchiseRepairStatus } from './FranchiseRepairStatus';

afterEach(() => { cleanup(); });
function show(isAdmin = true) {
 return render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><FranchiseRepairStatus isAdmin={isAdmin} /></LocaleProvider>);
}
it('distinguishes a first unavailable projection from a successful empty projection', async () => {
 let state = franchiseState({ available: false, stale: true, status: 'failed', desired_version: 2, applied_version: 0 });
 fetchStub().on('GET', '/api/franchise-state', () => state);
 const view = show(false);
 expect(await screen.findByText(messages['franchise.unavailableFailed'])).toBeTruthy();
 expect(screen.queryByRole('button')).toBeNull();
 view.unmount();
 state = franchiseState({ desired_version: 2, applied_version: 2 });
 await act(async () => { show(); });
 expect(screen.queryByRole('status')).toBeNull();
});
it('keeps old results identified as stale and retries immediately after a failure', async () => {
 let retried = false;
 const stub = fetchStub()
  .on('GET', '/api/franchise-state', () => franchiseState({ stale: !retried, status: retried ? 'current' : 'failed', desired_version: 2, applied_version: retried ? 2 : 1 }))
  .on('POST', '/api/system/rebuild-franchises', () => { retried = true; return franchiseState({ desired_version: 2, applied_version: 2 }); });
 show();
 expect(await screen.findByText(messages['franchise.failedStale'])).toBeTruthy();
 fireEvent.click(screen.getByText(messages['franchise.retry']));
 await vi.waitFor(() => expect(screen.queryByText(messages['franchise.failedStale'])).toBeNull());
 expect(stub.requests('POST', '/api/system/rebuild-franchises')).toHaveLength(1);
});
