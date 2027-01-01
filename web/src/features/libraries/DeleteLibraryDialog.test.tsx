/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fetchStub, jsonResponse, networkError, responseHandled } from '../../test/fetchStub';
import { libraryConflict, libraryDeletion, refusal } from '../../test/libraryFixtures';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/zh-CN';
import { ApplicationSessionProvider, useLibraryRefresh } from '../../session/ApplicationSessionProvider';
import { DeleteLibraryDialog } from './DeleteLibraryDialog';

const BUSY = '资料库正在使用，未删除。请结束列出的工作后重试。';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function dialog(onDeleted: (...args: unknown[]) => void) {
 return render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><DeleteLibraryDialog library={{ id: 7, name: 'Library seven' }} onClose={vi.fn()} onDeleted={onDeleted} /></LocaleProvider>);
}
function withImpact() {
 return fetchStub().on('GET', '/api/libraries/8/removal-impact', networkError()).on('GET', '/api/libraries/7/removal-impact', { library_id: 7, name: 'Library seven', path: '/seven', series: 2, books: 3, custom_fields: 1, progress: 1, relocation_protected: false });
}
const confirmDelete = async () => {
 await screen.findByText('/seven');
 fireEvent.click(screen.getByText(messages['layout.libraryActions.confirmDelete']));
};

it('keeps the library in use, names the readers and shared work holding it, and deletes on a later retry', async () => {
 let attempts = 0;
 const stub = withImpact().on('DELETE', '/api/libraries/7', () => {
  attempts++;
  if (attempts === 1) return jsonResponse(refusal('library_busy', BUSY, libraryDeletion({ library_id: 7, watcher_restored: true, conflicts: [
   libraryConflict({ reason: 'wait_for_reads', library_id: 7 }),
   libraryConflict({ run_id: 17, library_id: 7, can_cancel: false, status: 'running', reason: 'wait_for_completion' }),
   libraryConflict({ run_id: 12, library_id: 7, library_ids: [7, 8], scope: 'system', status: 'running' }),
  ] })), { status: 409 });
  return libraryDeletion({ deleted: true, library_id: 7 });
 });
 const deleted = vi.fn();
 dialog(deleted);
 await confirmDelete();
 expect(await screen.findByText(BUSY)).toBeTruthy();
 expect(screen.getByText(messages['libraryConflict.readers'])).toBeTruthy();
 expect(screen.getByText(messages['libraryDelete.sharedWork'].replace('{{id}}', '12'))).toBeTruthy();
 expect(screen.getByText(/运行 #17 无法取消/)).toBeTruthy();
 expect(screen.getByText('已恢复文件监听。')).toBeTruthy();
 expect(deleted).not.toHaveBeenCalled();
 expect(screen.getByRole('dialog')).toBeTruthy();
 await confirmDelete();
 await waitFor(() => expect(deleted).toHaveBeenCalledWith({ id: 7, name: 'Library seven' }, []));
 expect(stub.requests('DELETE', '/api/libraries/7')).toHaveLength(2);
});

it('reports a failed deletion and the file watching it could not restore, keeping the target', async () => {
 withImpact().on('DELETE', '/api/libraries/7', jsonResponse(refusal('library_delete_failed', '删除资料库失败，资料库未删除。', libraryDeletion({ library_id: 7, warnings: ['watcher_restore_failed'] })), { status: 500 }));
 const deleted = vi.fn();
 dialog(deleted);
 await confirmDelete();
 expect(await screen.findByText('删除资料库失败，资料库未删除。')).toBeTruthy();
 expect(screen.getByText(messages['libraryDelete.restoreFailed'])).toBeTruthy();
 expect(deleted).not.toHaveBeenCalled();
 expect(screen.getByRole('dialog')).toBeTruthy();
});

it('ignores a late delete response after the target changes', async () => {
 let finish: (() => void) | undefined;
 const stub = withImpact().on('DELETE', '/api/libraries/7', () => new Promise(resolve => {
  finish = () => resolve(libraryDeletion({ deleted: true, library_id: 7 }));
 }));
 const deleted = vi.fn();
 const view = dialog(deleted);
 await confirmDelete();
 await waitFor(() => expect(finish).toBeDefined());
 view.rerender(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><DeleteLibraryDialog library={{ id: 8, name: 'Library eight' }} onClose={vi.fn()} onDeleted={deleted} /></LocaleProvider>);
 await act(async () => { finish?.(); await responseHandled(stub.requests('DELETE', '/api/libraries/7')[0]); });
 expect(deleted).not.toHaveBeenCalled();
 expect(screen.getByText(/Library eight/)).toBeTruthy();
});

it('keeps cancellation and exit facts visible when draining times out', async () => {
 withImpact().on('DELETE', '/api/libraries/7', jsonResponse(refusal('library_busy', BUSY, libraryDeletion({
  library_id: 7, drain_timed_out: true, cancellation_requested: [14, 15], exited_runs: [14], cancellation_failed: [15],
  conflicts: [libraryConflict({ run_id: 15, library_id: 7, reason: 'wait_for_exit' })],
 })), { status: 409 }));
 const deleted = vi.fn();
 dialog(deleted);
 await confirmDelete();
 expect(await screen.findByText(/已请求取消运行 #14/)).toBeTruthy();
 expect(screen.getByText(BUSY)).toBeTruthy();
 expect(screen.getByText(/运行 #14 已退出访问/)).toBeTruthy();
 expect(screen.getByText(messages['libraryDelete.cancellationFailed'].replace('{{id}}', '15'))).toBeTruthy();
 expect(screen.getByText(messages['libraryConflict.finishing'].replace('{{id}}', '15'))).toBeTruthy();
 expect(screen.getByText(messages['libraryDelete.timedOut'])).toBeTruthy();
 expect(screen.getByText(/不会自动重新执行/)).toBeTruthy();
 expect(deleted).not.toHaveBeenCalled();
});

it('hands off a deletion that committed even if later work failed', async () => {
 withImpact().on('DELETE', '/api/libraries/7', jsonResponse(refusal('library_delete_failed', '删除资料库失败，资料库未删除。', libraryDeletion({ library_id: 7, deleted: true, warnings: ['access_retirement_failed'] })), { status: 500 }));
 const deleted = vi.fn();
 dialog(deleted);
 await confirmDelete();
 await waitFor(() => expect(deleted).toHaveBeenCalledWith({ id: 7, name: 'Library seven' }, ['access_retirement_failed']));
 expect(screen.queryByRole('alert')).toBeNull();
});

it.each([
 ['the deletion was cancelled', jsonResponse(refusal('library_delete_cancelled', '删除请求已取消，资料库未删除。', libraryDeletion({ library_id: 7 })), { status: 408 }), '删除请求已取消，资料库未删除。'],
 ['the library is already gone', jsonResponse(refusal('library_not_found', '资料库不存在。'), { status: 404 }), '资料库不存在。'],
 ['the server failed unexpectedly', jsonResponse(refusal('internal'), { status: 500 }), messages['layout.toast.deleteFailed']],
 ['the server cannot be reached', networkError(), messages['layout.toast.deleteFailed']],
] as const)('keeps the library and explains when %s', async (_case, reply, text) => {
 withImpact().on('DELETE', '/api/libraries/7', reply);
 const deleted = vi.fn();
 dialog(deleted);
 await confirmDelete();
 expect(await screen.findByText(text)).toBeTruthy();
 expect(deleted).not.toHaveBeenCalled();
});

// 删除提交了（包括删掉之后收尾出错的那种），资料库列表、别的资料库页与审核都要刷新：失效不看弹窗还在不在。
it.each([
 ['deleted cleanly', libraryDeletion({ deleted: true, library_id: 7 })],
 ['deleted, though later work failed', jsonResponse(refusal('library_delete_failed', '删除资料库失败，资料库未删除。', libraryDeletion({ library_id: 7, deleted: true, warnings: ['access_retirement_failed'] })), { status: 500 })],
] as const)('refreshes the library list and the review queues once the library is %s, even after the dialog closed', async (_case, reply) => {
 vi.stubGlobal('EventSource', class { close() {} });
 const answer = Promise.withResolvers<Response>();
 withImpact().on('DELETE', '/api/libraries/7', () => answer.promise);
 const deleted = vi.fn();
 function Revisions() {
  return <output data-testid="revisions">{`${useLibraryRefresh({ area: 'catalog' })}/${useLibraryRefresh({ area: 'reviews' })}`}</output>;
 }
 const page = (open: boolean) => <LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
  <ApplicationSessionProvider identity="1:admin" isAdmin>
   <Revisions />
   <DeleteLibraryDialog library={open ? { id: 7, name: 'Library seven' } : null} onClose={vi.fn()} onDeleted={deleted} />
  </ApplicationSessionProvider>
 </LocaleProvider>;
 const view = render(page(true));
 await confirmDelete();
 view.rerender(page(false));
 act(() => answer.resolve(reply instanceof Response ? reply : jsonResponse(reply)));
 await waitFor(() => expect(screen.getByTestId('revisions').textContent).toBe('1/1'));
 expect(deleted).not.toHaveBeenCalled();
});
