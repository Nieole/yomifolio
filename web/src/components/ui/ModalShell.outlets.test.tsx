/**
 * @vitest-environment jsdom
 *
 * 守弹窗之上的两类出口：提示进最上层弹窗自己的出口，且每条只在第一次出现的出口里播报；
 * 从弹窗里打开的锚定浮层挂进这个弹窗。破了的话，弹窗打开时提示和浮层落在弹窗之下，看不见也点不到，
 * 读屏软件要么读不到提示，要么同一条读两遍。
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider, useToast } from '../ToastProvider';
import { AnchoredPopover } from './AnchoredPopover';
import { ModalShell } from './ModalShell';

vi.mock('../../i18n/LocaleProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

function ToastButton({ label, text }: { label: string; text: string }) {
  const { showToast } = useToast();
  return (
    <button type="button" onClick={() => showToast(text)}>
      {label}
    </button>
  );
}

// 两个弹窗在页面里的先后固定为「甲」在前、「乙」在后；谁先打开由各个用例自己决定。
interface Layers {
  first?: boolean;
  second?: boolean;
}

function page({ first = false, second = false }: Layers) {
  return (
    <ToastProvider>
      <ToastButton label="页面里的按钮" text="页面提示" />
      <ModalShell open={first} onClose={() => {}} title="甲">
        <ToastButton label="甲里的按钮" text="甲的提示" />
      </ModalShell>
      <ModalShell open={second} onClose={() => {}} title="乙">
        <ToastButton label="乙里的按钮" text="乙的提示" />
      </ModalShell>
    </ToastProvider>
  );
}

function renderPage(initial: Layers = {}) {
  const view = render(page(initial));
  return { setLayers: (next: Layers) => view.rerender(page(next)) };
}

function press(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }));
}

// 提示所在的出口：离它最近的 live 区域。
function outletOf(text: string): HTMLElement | null {
  return screen.getByText(text).closest<HTMLElement>('[aria-live]');
}

// 弹窗那一层：打开时铺满视口、装着遮罩与面板的根元素。
function layerOf(dialogTitle: string): HTMLElement | null {
  return screen.getByRole('dialog', { name: dialogTitle }).closest<HTMLElement>('[data-modal-layer]');
}

function isAnnounced(text: string): boolean {
  return screen.getByText(text).closest('[aria-hidden="true"]') === null;
}

describe('提示出口', () => {
  it('没有弹窗时，提示在页面的状态区域里播报', () => {
    renderPage();
    press('页面里的按钮');

    expect(screen.getByRole('status').textContent).toContain('页面提示');
    expect(isAnnounced('页面提示')).toBe(true);
  });

  it('弹窗打开时，提示进这个弹窗自己的出口并在那里播报', () => {
    renderPage({ first: true });
    press('甲里的按钮');

    expect(layerOf('甲')?.contains(outletOf('甲的提示'))).toBe(true);
    expect(isAnnounced('甲的提示')).toBe(true);
  });

  it('叠了两层时，提示进后打开的那层，不看弹窗在页面里的先后', () => {
    const { setLayers } = renderPage({ second: true });
    setLayers({ first: true, second: true });
    press('乙里的按钮');

    expect(layerOf('甲')?.contains(outletOf('乙的提示'))).toBe(true);
    expect(isAnnounced('乙的提示')).toBe(true);
  });

  it('关掉弹窗后，提示回到页面的出口照常显示，但不再播报', () => {
    const { setLayers } = renderPage({ first: true });
    press('甲里的按钮');
    setLayers({});

    expect(screen.getByRole('status', { hidden: true }).contains(screen.getByText('甲的提示'))).toBe(true);
    expect(isAnnounced('甲的提示')).toBe(false);
  });

  it('弹窗打开前就挂着的提示挪进弹窗的出口，但不再播报', () => {
    const { setLayers } = renderPage();
    press('页面里的按钮');
    setLayers({ first: true });

    expect(layerOf('甲')?.contains(outletOf('页面提示'))).toBe(true);
    expect(isAnnounced('页面提示')).toBe(false);
  });

  it('上层关掉、回到下层时，提示也不在下层重新播报', () => {
    const { setLayers } = renderPage({ first: true });
    press('甲里的按钮');
    setLayers({ first: true, second: true });
    setLayers({ first: true });

    expect(layerOf('甲')?.contains(outletOf('甲的提示'))).toBe(true);
    expect(isAnnounced('甲的提示')).toBe(false);
  });

  it('提示和关闭弹窗出自同一次操作时，提示在页面的出口里播报', () => {
    function SaveAndClose() {
      const [open, setOpen] = useState(true);
      const { showToast } = useToast();
      return (
        <ModalShell open={open} onClose={() => setOpen(false)} title="编辑">
          <button
            type="button"
            onClick={() => {
              showToast('已保存');
              setOpen(false);
            }}
          >
            保存
          </button>
        </ModalShell>
      );
    }
    render(
      <ToastProvider>
        <SaveAndClose />
      </ToastProvider>,
    );
    press('保存');

    expect(screen.getByRole('status').textContent).toContain('已保存');
    expect(isAnnounced('已保存')).toBe(true);
  });

  it('提示和打开弹窗出自同一次操作时，提示在弹窗的出口里播报', () => {
    function NotifyAndOpen() {
      const [open, setOpen] = useState(false);
      const { showToast } = useToast();
      return (
        <>
          <button
            type="button"
            onClick={() => {
              showToast('已开始');
              setOpen(true);
            }}
          >
            开始
          </button>
          <ModalShell open={open} onClose={() => setOpen(false)} title="进度">
            <p>进行中</p>
          </ModalShell>
        </>
      );
    }
    render(
      <ToastProvider>
        <NotifyAndOpen />
      </ToastProvider>,
    );
    press('开始');

    expect(layerOf('进度')?.contains(outletOf('已开始'))).toBe(true);
    expect(isAnnounced('已开始')).toBe(true);
  });
});

describe('锚定浮层出口', () => {
  beforeEach(() => {
    // jsdom 不做布局：给所有元素一个非零尺寸，浮层才不会因为「锚点不可见」立刻自己关掉。
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 40, 20));
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
      unobserve() {}
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function MenuButton() {
    const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
    return (
      <>
        <button type="button" onClick={(event) => setAnchor(event.currentTarget)}>
          更多操作
        </button>
        {anchor ? (
          <AnchoredPopover anchor={anchor} label="操作菜单" onClose={() => setAnchor(null)} className="">
            <button type="button">删除</button>
          </AnchoredPopover>
        ) : null}
      </>
    );
  }

  it('从弹窗里打开的浮层挂在这个弹窗里', () => {
    render(
      <ModalShell open onClose={() => {}} title="编辑">
        <MenuButton />
      </ModalShell>,
    );
    press('更多操作');

    expect(layerOf('编辑')?.contains(screen.getByRole('group', { name: '操作菜单' }))).toBe(true);
  });

  it('从页面上打开的浮层仍挂到 body', () => {
    render(<MenuButton />);
    press('更多操作');

    expect(screen.getByRole('group', { name: '操作菜单' }).parentElement).toBe(document.body);
  });
});
