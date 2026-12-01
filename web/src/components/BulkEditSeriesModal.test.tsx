/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { messages } from '../i18n/locales/zh-CN';
import { ApplicationSessionProvider, useLibraryRefresh } from '../session/ApplicationSessionProvider';
import { fetchStub, jsonResponse, networkError, type FetchStub } from '../test/fetchStub';
import BulkEditSeriesModal from './BulkEditSeriesModal';

beforeEach(() => { vi.stubGlobal('EventSource', class { close() {} }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Projection() { return <output data-testid="catalog-version">{useLibraryRefresh()}</output>; }

// stubEditor 应答标签候选与一次批量提交；reply 是提交的应答。
function stubEditor(reply: Parameters<FetchStub['on']>[2]): FetchStub {
  return fetchStub()
    .on('GET', '/api/tags/all', [{ name: '热血' }, { name: '治愈' }])
    .on('POST', '/api/series/bulk-edit', reply);
}

function renderEditor(onSuccess = vi.fn()) {
  const onClose = vi.fn(); const onError = vi.fn();
  render(<ApplicationSessionProvider identity="reader" isAdmin={false}><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
    <Projection /><BulkEditSeriesModal seriesIds={[8, 9]} onClose={onClose} onSuccess={onSuccess} onError={onError} />
  </LocaleProvider></ApplicationSessionProvider>);
  fireEvent.change(screen.getByPlaceholderText(messages['bulkEdit.publisherPlaceholder']), { target: { value: 'Publisher' } });
  fireEvent.click(screen.getByText(messages['bulkEdit.apply']));
  return { onClose, onSuccess, onError };
}

it('offers the library tags as suggestions and submits only the filled-in changes', async () => {
  const stub = stubEditor({ updated: 2, committed: true, committed_series_ids: [8, 9], refresh_failed_series_ids: [] });
  const { onSuccess } = renderEditor();
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(2));
  const options = [...document.querySelectorAll('#bulk-edit-tag-options option')].map((option) => option.getAttribute('value'));
  expect(options).toEqual(['热血', '治愈']);
  const [req] = stub.requests('POST', '/api/series/bulk-edit');
  expect(req.headers.get('Content-Type')).toBe('application/json');
  expect(req.body).toEqual({ series_ids: [8, 9], add_tags: [], remove_tags: [], publisher: 'Publisher' });
});

it('reports committed metadata and later statistics warnings while refreshing consumers', async () => {
  stubEditor({ updated: 2, committed: true, committed_series_ids: [8, 9], refresh_failed_series_ids: [9] });
  const { onClose, onSuccess, onError } = renderEditor();
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(2));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onError).toHaveBeenCalledWith(messages['bulkEdit.savedRefreshFailed']);
  await waitFor(() => expect(screen.getByTestId('catalog-version').textContent).not.toBe('0'));
});

it('keeps an uncommitted failure editable and does not announce changes', async () => {
  stubEditor(jsonResponse({ error: 'Write rejected', updated: 0, committed: false, committed_series_ids: [] }, { status: 500 }));
  const { onClose, onSuccess, onError } = renderEditor();
  await waitFor(() => expect(onError).toHaveBeenCalledWith('Write rejected'));
  expect(onClose).not.toHaveBeenCalled();
  expect(onSuccess).not.toHaveBeenCalled();
  expect(screen.getByTestId('catalog-version').textContent).toBe('0');
  expect((screen.getByPlaceholderText(messages['bulkEdit.publisherPlaceholder']) as HTMLInputElement).value).toBe('Publisher');
});

it('keeps the editor open with the localized failure when the request never reaches the server', async () => {
  stubEditor(networkError());
  const { onClose, onSuccess, onError } = renderEditor();
  await waitFor(() => expect(onError).toHaveBeenCalledWith(messages['bulkEdit.failed']));
  expect(onClose).not.toHaveBeenCalled();
  expect(onSuccess).not.toHaveBeenCalled();
  expect(screen.getByTestId('catalog-version').textContent).toBe('0');
});

it('retains known committed work from an error response and refreshes its consumers', async () => {
  stubEditor(jsonResponse({ error: 'Later step failed', updated: 2, committed_series_ids: [8] }, { status: 500 }));
  const { onClose, onSuccess, onError } = renderEditor();
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(1));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onError).toHaveBeenCalledWith(`${messages['bulkEdit.savedLaterFailed']}: Later step failed`);
  await waitFor(() => expect(screen.getByTestId('catalog-version').textContent).not.toBe('0'));
});

it('reports actual affected IDs and keeps callback faults separate from saving', async () => {
  stubEditor({ updated: 4, committed: true, committed_series_ids: [8], refresh_failed_series_ids: [] });
  const onSuccess = vi.fn(() => { throw new Error('view refresh failed'); });
  const { onClose, onError } = renderEditor(onSuccess);
  await waitFor(() => expect(onError).toHaveBeenCalledWith(messages['bulkEdit.savedRefreshFailed']));
  expect(onSuccess).toHaveBeenCalledWith(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onError).not.toHaveBeenCalledWith(messages['bulkEdit.failed']);
});

describe('tag input during IME composition', () => {
  function renderTagInput() {
    fetchStub().on('GET', '/api/tags/all', []);
    render(<ApplicationSessionProvider identity="reader" isAdmin={false}><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      <BulkEditSeriesModal seriesIds={[8]} onClose={vi.fn()} onSuccess={vi.fn()} onError={vi.fn()} />
    </LocaleProvider></ApplicationSessionProvider>);
    const input = screen.getByPlaceholderText(messages['bulkEdit.addTagsPlaceholder']) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "re'xue" } });
    return input;
  }
  const chips = () => screen.queryAllByRole('button', { name: messages['common.remove'] });

  it.each([
    ['Enter', { isComposing: true }],
    ['Enter', { keyCode: 229 }],
    [',', { isComposing: true }],
    [',', { keyCode: 229 }],
  ])('leaves %s with %o to the input method', (key, init) => {
    const input = renderTagInput();
    const notPrevented = fireEvent.keyDown(input, { key, ...init });
    expect(notPrevented).toBe(true);
    expect(input.value).toBe("re'xue");
    expect(chips()).toHaveLength(0);
  });

  it.each(['Enter', ','])('still turns the typed text into a tag on a plain %s', (key) => {
    const input = renderTagInput();
    fireEvent.change(input, { target: { value: '热血' } });
    const notPrevented = fireEvent.keyDown(input, { key });
    expect(notPrevented).toBe(false);
    expect(input.value).toBe('');
    expect(screen.getByText('热血')).toBeTruthy();
    expect(chips()).toHaveLength(1);
  });
});

it('aborts the tag suggestion read still in flight when the dialog closes', async () => {
  const stub = fetchStub().on('GET', '/api/tags/all', () => new Promise(() => {}));
  const dialog = (open: boolean) => (
    <ApplicationSessionProvider identity="reader" isAdmin={false}><LocaleProvider initialLocale="zh-CN" initialMessages={messages} fallbackMessages={messages}>
      {open ? <BulkEditSeriesModal seriesIds={[8, 9]} onClose={vi.fn()} onSuccess={vi.fn()} onError={vi.fn()} /> : null}
    </LocaleProvider></ApplicationSessionProvider>
  );
  const view = render(dialog(true));
  await waitFor(() => expect(stub.requests('GET', '/api/tags/all')).toHaveLength(1));

  view.rerender(dialog(false));

  expect(stub.requests('GET', '/api/tags/all')[0].signal?.aborted).toBe(true);
});
