/**
 * @vitest-environment jsdom
 *
 * 守全局搜索自带的 Ctrl+K / ⌘K 与弹窗的关系：和其它全局快捷键一样，有弹窗打开时让位，不再叠一个搜索弹窗。
 */

import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ModalShell } from '../ui/ModalShell';
import { MemoryRouter } from 'react-router-dom';
import { useGlobalSearch } from './useGlobalSearch';

// ModalShell 依赖 useI18n 取关闭按钮的 aria-label；这里只需要一个能返回 key 的桩。
vi.mock('../../i18n/LocaleProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

describe('useGlobalSearch 的 Ctrl+K', () => {
  it('没有弹窗时，Ctrl+K 打开搜索', () => {
    const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });

    act(() => {
      fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    });

    expect(result.current.isSearchModalOpen).toBe(true);
  });

  it('弹窗打开时，Ctrl+K 与 ⌘K 都不打开搜索', () => {
    const { result } = renderHook(() => useGlobalSearch(), { wrapper: MemoryRouter });
    render(
      <ModalShell open onClose={() => {}} title="弹窗">
        <button type="button">里面</button>
      </ModalShell>,
    );
    const inside = screen.getByRole('button', { name: '里面' });

    act(() => {
      fireEvent.keyDown(inside, { key: 'k', ctrlKey: true });
      fireEvent.keyDown(inside, { key: 'k', metaKey: true });
    });

    expect(result.current.isSearchModalOpen).toBe(false);
  });
});
