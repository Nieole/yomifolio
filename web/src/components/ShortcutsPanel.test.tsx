/**
 * @vitest-environment jsdom
 *
 * 守快捷键面板作为模态弹窗的契约：以原生模态 dialog 打开、按标题命名；Esc 经 cancel 转交 onClose；
 * 打开期间全局快捷键让位，只有打开它的 ? 由面板自己接住、再按一次就关闭。
 * 焦点限制与关闭后的焦点归还归浏览器，在真浏览器验收里验。
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { isShownModal } from '../test/dialogStub';
import { ShortcutsPanel } from './ShortcutsPanel';
import { useLayoutShortcuts } from './layout/useLayoutShortcuts';
import { isAnyModalOpen } from './ui/openModals';

vi.mock('../i18n/LocaleProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

describe('ShortcutsPanel 的打开方式', () => {
  it('以模态 dialog 打开，按面板标题命名', () => {
    render(<ShortcutsPanel open onClose={() => {}} />);

    const dialog = screen.getByRole('dialog', { name: 'shortcuts.title' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(isShownModal(dialog)).toBe(true);
  });
});

function ControlledPanel() {
  const [open, setOpen] = useState(true);
  return <ShortcutsPanel open={open} onClose={() => setOpen(false)} />;
}

// 浏览器里一次 Esc 先派发 keydown，再在最上层的模态 dialog 上派发 cancel；jsdom 不会派发 cancel，这里照这个顺序手动派发。
function pressEscape(dialog: HTMLElement): boolean {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  return fireEvent(dialog, new Event('cancel', { cancelable: true }));
}

describe('ShortcutsPanel 的关闭', () => {
  it('Esc 经 cancel 转交 onClose，调用方关掉后面板消失', () => {
    render(<ControlledPanel />);

    const notPrevented = pressEscape(screen.getByRole('dialog'));

    expect(notPrevented).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('一次 Esc 只转交一次 onClose；调用方不关，面板就留着', () => {
    const onClose = vi.fn();
    render(<ShortcutsPanel open onClose={onClose} />);
    const dialog = screen.getByRole('dialog');

    pressEscape(dialog);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(isShownModal(dialog)).toBe(true);
  });
});

// 应用外壳的最小形态：全局快捷键 hook 与快捷键面板挂在同一棵树上，开关状态由外壳持有。
function Shell({ onOpenSearch = () => {}, onToggleSidebar = () => {}, onNavigate = () => {} }: {
  onOpenSearch?: () => void;
  onToggleSidebar?: () => void;
  onNavigate?: (path: string) => void;
}) {
  const [open, setOpen] = useState(true);
  useLayoutShortcuts({
    isAdmin: true,
    onOpenSearch,
    onOpenShortcuts: () => setOpen(true),
    onToggleSidebar,
    onNavigate,
  });
  return <ShortcutsPanel open={open} onClose={() => setOpen(false)} />;
}

describe('ShortcutsPanel 打开期间', () => {
  it('计入 isAnyModalOpen，全局快捷键让位：/、Ctrl+K、[、g s 都不响应', () => {
    const onOpenSearch = vi.fn();
    const onToggleSidebar = vi.fn();
    const onNavigate = vi.fn();
    render(<Shell onOpenSearch={onOpenSearch} onToggleSidebar={onToggleSidebar} onNavigate={onNavigate} />);
    // 浏览器打开模态 dialog 后焦点落在面板里，按键从那里冒泡上来。
    const inside = screen.getByRole('button', { name: 'common.close' });
    inside.focus();

    expect(isAnyModalOpen()).toBe(true);
    fireEvent.keyDown(inside, { key: '/' });
    fireEvent.keyDown(inside, { key: 'k', ctrlKey: true });
    fireEvent.keyDown(inside, { key: '[' });
    fireEvent.keyDown(inside, { key: 'g' });
    fireEvent.keyDown(inside, { key: 's' });

    expect(onOpenSearch).not.toHaveBeenCalled();
    expect(onToggleSidebar).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('再按一次 ? 关闭面板，关闭后 isAnyModalOpen 为假', () => {
    render(<Shell />);
    const inside = screen.getByRole('button', { name: 'common.close' });
    inside.focus();

    fireEvent.keyDown(inside, { key: '?', shiftKey: true });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isAnyModalOpen()).toBe(false);
  });
});
