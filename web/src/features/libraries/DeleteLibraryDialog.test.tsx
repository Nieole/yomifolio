/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fetchStub, jsonResponse, networkError } from '../../test/fetchStub';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/zh-CN';
import { DeleteLibraryDialog } from './DeleteLibraryDialog';

afterEach(cleanup);
function dialog(onDeleted: (...args: unknown[]) => void) {
 return render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><DeleteLibraryDialog library={{ id: '7', name: 'Library seven' }} onClose={vi.fn()} onDeleted={onDeleted} /></LocaleProvider>);
}
it('keeps the library and explains readers and shared work until a retry commits', async () => {
 let attempts = 0;
 const stub = fetchStub().on('DELETE', '/api/libraries/7', () => {
  attempts++;
  if (attempts === 1) return jsonResponse({ error: 'busy', code: 'library_busy', conflicts: [{ reason: 'wait_for_reads', library_id: 7 }, { run_id: 12, library_id: 7, library_ids: [7, 8], scope: 'system', status: 'running' }] }, { status: 409 });
  return { status: 'deleted', deleted: true };
 });
 const deleted = vi.fn();
 dialog(deleted);
 fireEvent.click(screen.getByText(messages['layout.libraryActions.confirmDelete']));
 await screen.findByText(messages['libraryDelete.readers']);
 expect(screen.getByText(messages['libraryDelete.sharedWork'].replace('{{id}}', '12'))).toBeTruthy();
 expect(deleted).not.toHaveBeenCalled();
 expect(screen.getByRole('dialog')).toBeTruthy();
 fireEvent.click(screen.getByText(messages['layout.libraryActions.confirmDelete']));
 await waitFor(() => expect(deleted).toHaveBeenCalledTimes(1));
 expect(stub.requests('DELETE', '/api/libraries/7')).toHaveLength(2);
});
it('reports watcher restoration failure while preserving the deletion target', async () => {
 fetchStub().on('DELETE', '/api/libraries/7', jsonResponse({ code: 'library_delete_failed', warnings: ['watcher_restore_failed'] }, { status: 500 }));
 const deleted = vi.fn();
 dialog(deleted);
 fireEvent.click(screen.getByText(messages['layout.libraryActions.confirmDelete']));
 expect(await screen.findByText(messages['libraryDelete.restoreFailed'])).toBeTruthy();
 expect(deleted).not.toHaveBeenCalled();
 expect(screen.getByRole('dialog')).toBeTruthy();
});

it('ignores a late delete response after the target changes', async () => {
 let finish: (() => void) | undefined;
 fetchStub().on('DELETE', '/api/libraries/7', () => new Promise(resolve => {
  finish = () => resolve({ deleted: true, status: 'deleted' });
 }));
 const deleted = vi.fn();
 const view = dialog(deleted);
 fireEvent.click(screen.getByText(messages['layout.libraryActions.confirmDelete']));
 await waitFor(() => expect(finish).toBeDefined());
 view.rerender(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><DeleteLibraryDialog library={{ id: '8', name: 'Library eight' }} onClose={vi.fn()} onDeleted={deleted} /></LocaleProvider>);
 await act(async () => { finish?.(); });
 expect(deleted).not.toHaveBeenCalled();
 expect(screen.getByText(/Library eight/)).toBeTruthy();
});

it('keeps cancellation and exit facts visible when draining times out', async () => {
 fetchStub().on('DELETE', '/api/libraries/7', jsonResponse({ code: 'library_busy', deleted: false, drain_timed_out: true, cancellation_requested: [14, 15], exited_runs: [14], cancellation_failed: [15], conflicts: [{ run_id: 15, reason: 'wait_for_exit' }] }, { status: 409 }));
 const deleted = vi.fn();
 dialog(deleted);
 fireEvent.click(screen.getByText(messages['layout.libraryActions.confirmDelete']));
 expect(await screen.findByText(/已请求取消运行 #14/)).toBeTruthy();
 expect(screen.getByText(/运行 #14 已退出访问/)).toBeTruthy();
 expect(screen.getByText(messages['libraryDelete.cancellationFailed'].replace('{{id}}', '15'))).toBeTruthy();
 expect(screen.getByText(messages['libraryDelete.finishing'].replace('{{id}}', '15'))).toBeTruthy();
 expect(screen.getByText(messages['libraryDelete.timedOut'])).toBeTruthy();
 expect(screen.getByText(/不会自动重新执行/)).toBeTruthy();
 expect(deleted).not.toHaveBeenCalled();
});

it('hands off an already committed deletion even if later work failed', async () => {
 fetchStub().on('DELETE', '/api/libraries/7', jsonResponse({ deleted: true, warnings: ['access_retirement_failed'] }, { status: 500 }));
 const deleted = vi.fn();
 dialog(deleted);
 fireEvent.click(screen.getByText(messages['layout.libraryActions.confirmDelete']));
 await waitFor(() => expect(deleted).toHaveBeenCalledWith({ id: '7', name: 'Library seven' }, ['access_retirement_failed']));
 expect(screen.queryByText(messages['layout.toast.deleteFailed'])).toBeNull();
});

it.each([
 ['the delete was cancelled', jsonResponse({ code: 'library_delete_cancelled' }, { status: 409 }), 'libraryDelete.cancelled'],
 ['the server cannot be reached', networkError(), 'layout.toast.deleteFailed'],
] as const)('keeps the library and explains when %s', async (_case, reply, message) => {
 fetchStub().on('DELETE', '/api/libraries/7', reply);
 const deleted = vi.fn();
 dialog(deleted);
 fireEvent.click(screen.getByText(messages['layout.libraryActions.confirmDelete']));
 expect(await screen.findByText(messages[message])).toBeTruthy();
 expect(deleted).not.toHaveBeenCalled();
});
