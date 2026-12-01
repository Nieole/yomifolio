/** @vitest-environment jsdom */
/**
 * 资料库新增与编辑被拒时，表单弹窗里看到的说明：后端按界面语言给的话，加上拒绝详情里的字段问题
 * 或占着资料库的阅读与运行。草稿留在弹窗里，改了再存。
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fetchStub, jsonResponse, networkError, type FetchStub } from '../../test/fetchStub';
import { libraryConflict, libraryView, refusal } from '../../test/libraryFixtures';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { ApplicationSessionProvider } from '../../session/ApplicationSessionProvider';
import { LibraryFormModal } from './LibraryFormModal';
import { useLibraryManagement } from './useLibraryManagement';

const UNAVAILABLE = '资料库暂时不可用，请稍后重试。';
let stub: FetchStub;
beforeEach(() => {
  vi.stubGlobal('EventSource', class { close() {} });
  stub = fetchStub()
    .on('GET', '/api/libraries', [libraryView({ id: 1, name: 'Comics', path: '/comics' })])
    .on('GET', '/api/system/capabilities', {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const directory = {
  browsing: false, browseCurrent: '', browseParent: '', browseDirs: [], browseDrives: [], recentPaths: [], supportedScanFormats: 'cbz',
  onOpenDirectoryBrowser: () => {}, onCloseDirectoryBrowser: () => {}, onChooseCurrentDirectory: () => {}, onNavigateDirectory: () => {},
};

function Libraries({ onRelocation }: { onRelocation: (id: number, path: string) => void }) {
  const libraries = useLibraryManagement(true, onRelocation);
  return <>
    <button onClick={() => libraries.setShowAddModal(true)}>add</button>
    {libraries.libraries.map(lib => <button key={lib.id} onClick={() => libraries.openEditLibraryModal(lib.id)}>edit {lib.name}</button>)}
    <LibraryFormModal title="Add library" submitLabel="Add" submittingLabel="Adding" open={libraries.showAddModal} {...libraries.addForm.bindings} {...directory}
      onClose={() => libraries.setShowAddModal(false)} onSubmit={libraries.handleAddLibrary} />
    <LibraryFormModal title="Edit library" submitLabel="Save" submittingLabel="Saving" open={libraries.showEditModal} {...libraries.editForm.bindings} {...directory}
      onClose={() => libraries.setShowEditModal(false)} onSubmit={libraries.handleEditLibrarySubmit} />
  </>;
}

function mount(onRelocation = vi.fn()) {
  render(<LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}><ToastProvider>
    <ApplicationSessionProvider identity="1:admin" isAdmin><Libraries onRelocation={onRelocation} /></ApplicationSessionProvider>
  </ToastProvider></LocaleProvider>);
  return onRelocation;
}

// editTo opens the edit dialog of Comics, moves its path and saves; it returns the dialog.
async function editTo(path: string) {
  fireEvent.click(await screen.findByText('edit Comics'));
  const dialog = screen.getByRole('dialog', { name: 'Edit library' });
  fireEvent.change(within(dialog).getByPlaceholderText(messages['directoryPicker.placeholder']), { target: { value: path } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  return dialog;
}

it('names the reads and runs holding a busy library and keeps the draft for a retry', async () => {
  stub.on('PUT', '/api/libraries/1', jsonResponse(refusal('library_unavailable', UNAVAILABLE, { conflicts: [
    libraryConflict({ reason: 'wait_for_reads' }),
    libraryConflict({ run_id: 12, status: 'running' }),
    libraryConflict({ run_id: 13, status: 'queued' }),
  ] }), { status: 503, headers: { 'Retry-After': '1' } }));
  mount();
  const dialog = await editTo('/moved');
  const alert = await within(dialog).findByRole('alert');
  expect(within(alert).getByText(UNAVAILABLE)).toBeTruthy();
  expect(within(alert).getByText(messages['libraryConflict.readers'])).toBeTruthy();
  expect(within(alert).getByText(messages['libraryConflict.activeRun'].replace('{{id}}', '12'))).toBeTruthy();
  expect(within(alert).getByText(messages['libraryConflict.queuedRun'].replace('{{id}}', '13'))).toBeTruthy();
  expect((within(dialog).getByPlaceholderText(messages['directoryPicker.placeholder']) as HTMLInputElement).value).toBe('/moved');
  expect(stub.requests('PUT', '/api/libraries/1')[0].body).toMatchObject({ name: 'Comics', path: '/moved' });

  stub.on('PUT', '/api/libraries/1', { ...libraryView({ id: 1, name: 'Comics', path: '/moved' }), saved: true, watching: 'disabled', refresh_requested: true, warnings: [] });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit library' })).toBeNull());
});

it('lists each refused field of a new library', async () => {
  stub.on('POST', '/api/libraries', jsonResponse(refusal('library_invalid', '资料库设置有误，请按提示修改。', { issues: [
    { field: 'path', message: '路径不存在或不可访问。' },
    { field: 'scan_formats', message: '至少保留一个受支持的扫描格式。' },
  ] }), { status: 422 }));
  mount();
  fireEvent.click(await screen.findByText('add'));
  const dialog = screen.getByRole('dialog', { name: 'Add library' });
  fireEvent.change(within(dialog).getByPlaceholderText(messages['libraryForm.namePlaceholder']), { target: { value: 'New' } });
  fireEvent.change(within(dialog).getByPlaceholderText(messages['directoryPicker.placeholder']), { target: { value: '/missing' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
  const alert = await within(dialog).findByRole('alert');
  expect(within(alert).getByText('资料库设置有误，请按提示修改。')).toBeTruthy();
  expect(within(alert).getByText('路径不存在或不可访问。')).toBeTruthy();
  expect(within(alert).getByText('至少保留一个受支持的扫描格式。')).toBeTruthy();
});

it('hands a root change that needs relocation over to the relocation flow', async () => {
  stub.on('PUT', '/api/libraries/1', jsonResponse(refusal('relocation_required', '这个资料库已有记录，改根路径要走迁移，才能保留现有记录。'), { status: 409 }));
  const onRelocation = mount();
  await editTo('/moved');
  await waitFor(() => expect(onRelocation).toHaveBeenCalledWith(1, '/moved'));
  expect(screen.queryByRole('dialog', { name: 'Edit library' })).toBeNull();
  expect(await screen.findByText(messages['relocation.editRedirect'])).toBeTruthy();
});

it.each([
  ['relocation protection holds the library', jsonResponse(refusal('relocation_protected', '这个资料库处于迁移保护中，保留着缺失的记录；要恢复自动处理，请先显式恢复。'), { status: 409 }), '这个资料库处于迁移保护中，保留着缺失的记录；要恢复自动处理，请先显式恢复。'],
  ['the library is gone', jsonResponse(refusal('library_not_found', '资料库不存在。'), { status: 404 }), '资料库不存在。'],
  ['the server failed unexpectedly', jsonResponse(refusal('internal'), { status: 500 }), messages['layout.toast.editLibraryFailed']],
  ['the server cannot be reached', networkError(), messages['layout.toast.editLibraryFailed']],
] as const)('keeps the edit draft and explains when %s', async (_case, reply, text) => {
  stub.on('PUT', '/api/libraries/1', reply);
  mount();
  const dialog = await editTo('/moved');
  const alert = await within(dialog).findByRole('alert');
  expect(within(alert).getByText(text)).toBeTruthy();
  expect((within(dialog).getByPlaceholderText(messages['directoryPicker.placeholder']) as HTMLInputElement).value).toBe('/moved');
});
