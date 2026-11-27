/**
 * @vitest-environment jsdom
 *
 * 守资料库跳页框在输入法组字期间把回车交给输入法，不组字时回车照常跳页。
 */

import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { LibraryPagination } from './LibraryPagination';

afterEach(cleanup);

function renderPagination() {
  const onChangePage = vi.fn();
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <LibraryPagination
        paginationMode="paged"
        totalSeries={300}
        page={1}
        pageSize={30}
        pageCursorMap={{}}
        supportsCursor={false}
        lastLoadedPage={1}
        onChangePageSize={vi.fn()}
        onChangePage={onChangePage}
        onTogglePaginationMode={vi.fn()}
        onResetCursor={vi.fn()}
      />
    </LocaleProvider>,
  );
  const input = screen.getByRole('spinbutton') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '5' } });
  return { input, onChangePage };
}

it.each([
  ['isComposing', { isComposing: true }],
  ['keyCode 229', { keyCode: 229 }],
])('leaves a composing Enter (%s) in the jump box to the input method', (_label, composing) => {
  const { input, onChangePage } = renderPagination();

  expect(fireEvent.keyDown(input, { key: 'Enter', ...composing })).toBe(true);

  expect(onChangePage).not.toHaveBeenCalled();
  expect(input.value).toBe('5');
});

it('jumps to the typed page on a plain Enter', () => {
  const { input, onChangePage } = renderPagination();

  fireEvent.keyDown(input, { key: 'Enter' });

  expect(onChangePage).toHaveBeenCalledWith(5);
  expect(input.value).toBe('');
});
