/**
 * @vitest-environment jsdom
 *
 * 守系列自定义字段的读写：打开时读出已有字段，保存时整体替换并跳过空字段名，失败时提示原因；
 * 换系列时中止上一个系列的读取，它迟到的字段不画到新系列上。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { ToastProvider } from '../../components/ToastProvider';
import { fetchStub, jsonResponse, responseHandled } from '../../test/fetchStub';
import { SeriesCustomFieldsEditor } from './SeriesCustomFieldsEditor';

function renderEditor() {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <ToastProvider>
        <SeriesCustomFieldsEditor seriesId={3} />
      </ToastProvider>
    </LocaleProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SeriesCustomFieldsEditor', () => {
  it('loads the saved fields and saves them back without the unnamed rows', async () => {
    const stub = fetchStub()
      .on('GET', '/api/series/3/custom-fields', [{ key: 'ISBN', value: '978-7' }])
      .on('PUT', '/api/series/3/custom-fields', [{ key: 'ISBN', value: '978-7' }]);
    renderEditor();
    expect(await screen.findByDisplayValue('ISBN')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: zhCN['customFields.add'] }));
    fireEvent.click(screen.getByRole('button', { name: zhCN['customFields.save'] }));

    expect(await screen.findByText(zhCN['customFields.saved'])).toBeTruthy();
    const [req] = stub.requests('PUT', '/api/series/3/custom-fields');
    expect(req.headers.get('Content-Type')).toBe('application/json');
    expect(req.body).toEqual({ fields: [{ key: 'ISBN', value: '978-7' }] });
  });

  it('shows the fields as the server kept them after a save', async () => {
    fetchStub()
      .on('GET', '/api/series/3/custom-fields', [])
      .on('PUT', '/api/series/3/custom-fields', [{ key: '位置', value: 'B2' }]);
    renderEditor();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: zhCN['customFields.add'] })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: zhCN['customFields.add'] }));
    fireEvent.change(screen.getByPlaceholderText(zhCN['customFields.keyPlaceholder']), { target: { value: '  位置 ' } });
    fireEvent.click(screen.getByRole('button', { name: zhCN['customFields.save'] }));

    expect(await screen.findByText(zhCN['customFields.saved'])).toBeTruthy();
    expect(screen.getByDisplayValue('位置')).toBeTruthy();
    expect(screen.getByDisplayValue('B2')).toBeTruthy();
  });

  it('starts empty when the fields cannot be read', async () => {
    const stub = fetchStub().on('GET', '/api/series/3/custom-fields', jsonResponse({ error: 'boom' }, { status: 500 }));
    renderEditor();

    await vi.waitFor(() => expect(stub.requests('GET', '/api/series/3/custom-fields')).toHaveLength(1));
    expect(screen.queryAllByPlaceholderText(zhCN['customFields.keyPlaceholder'])).toHaveLength(0);
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('switching series aborts the previous read and never draws its late fields on the new series', async () => {
    const late = Promise.withResolvers<unknown>();
    const stub = fetchStub()
      .on('GET', '/api/series/3/custom-fields', () => late.promise)
      .on('GET', '/api/series/4/custom-fields', [{ key: '位置', value: '书架 B' }]);
    const editor = (seriesId: number) => (
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
        <ToastProvider><SeriesCustomFieldsEditor seriesId={seriesId} /></ToastProvider>
      </LocaleProvider>
    );
    const view = render(editor(3));
    view.rerender(editor(4));
    expect(await screen.findByDisplayValue('位置')).toBeTruthy();

    const [old] = stub.requests('GET', '/api/series/3/custom-fields');
    expect(old.signal?.aborted).toBe(true);
    await act(async () => {
      late.resolve([{ key: 'ISBN', value: '978-7' }]);
      await responseHandled(old);
    });
    expect(screen.queryByDisplayValue('ISBN')).toBeNull();
    expect(screen.getByDisplayValue('位置')).toBeTruthy();
  });

  it('reports why the save was refused', async () => {
    fetchStub()
      .on('GET', '/api/series/3/custom-fields', [])
      .on('PUT', '/api/series/3/custom-fields', jsonResponse({ error: '字段名重复' }, { status: 400 }));
    renderEditor();

    fireEvent.click(screen.getByRole('button', { name: zhCN['customFields.save'] }));

    expect(await screen.findByText('字段名重复')).toBeTruthy();
  });
});
