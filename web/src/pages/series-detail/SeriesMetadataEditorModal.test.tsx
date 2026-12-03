/**
 * @vitest-environment jsdom
 *
 * 守系列元数据编辑弹窗的标签、作者输入在输入法组字期间把回车交给输入法：选词的回车不能把半截拼音加进列表。
 */

import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { SeriesEditForm, SeriesFormField, SeriesFormValue } from '../../features/series-metadata/draft';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { SeriesMetadataEditorModal } from './SeriesMetadataEditorModal';

afterEach(cleanup);

function Editor() {
  const [form, setForm] = useState<SeriesEditForm>({ tagsInput: [], authorsInput: [] });
  return (
    <SeriesMetadataEditorModal
      open
      allTags={[]}
      allAuthors={[]}
      editForm={form}
      lockedFields={new Set()}
      conflict={false}
      onClose={() => {}}
      onSave={() => {}}
      onToggleLock={() => {}}
      onFormChange={(field: SeriesFormField, value: SeriesFormValue) => setForm((prev) => ({ ...prev, [field]: value }))}
    />
  );
}

function renderEditor() {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <Editor />
    </LocaleProvider>,
  );
}

const fields = [
  ['tag', 'series.editor.tagPlaceholder'],
  ['author', 'series.editor.authorPlaceholder'],
] as const;

describe.each(fields)('the %s input', (_name, placeholder) => {
  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }],
  ])('leaves a composing Enter (%s) to the input method', (_label, composing) => {
    renderEditor();
    const input = screen.getByPlaceholderText(zhCN[placeholder]) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "re'xue" } });

    expect(fireEvent.keyDown(input, { key: 'Enter', ...composing })).toBe(true);

    expect(input.value).toBe("re'xue");
    expect(screen.queryByText("re'xue", { selector: 'span' })).toBeNull();
  });

  it('adds the typed text on a plain Enter', () => {
    renderEditor();
    const input = screen.getByPlaceholderText(zhCN[placeholder]) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '热血' } });

    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);

    expect(input.value).toBe('');
    expect(screen.getByText('热血', { selector: 'span' })).toBeTruthy();
  });
});
