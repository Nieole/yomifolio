/**
 * @vitest-environment jsdom
 *
 * 守共享弹窗壳 ModalShell 留给自己的那几条契约，全站弹窗都套在它上面：以原生模态 dialog 打开；
 * 开没开只由调用方的 open 决定（Esc 与浏览器自己的关闭都转交 onClose，调用方不关就不关）；
 * 打开时焦点落在第一个输入框、外壳重渲染不抢焦点；组字中的 Esc 归输入法；打开期间全局快捷键让位。
 * 焦点限制、焦点归还、多层叠放与背后不滚动归浏览器，在真浏览器验收里验。
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { isShownModal } from '../../test/dialogStub';
import { ModalShell } from './ModalShell';
import { isAnyModalOpen } from './openModals';

// ModalShell 依赖 useI18n 取关闭按钮的 aria-label；这里只需要一个能返回 key 的桩。
vi.mock('../../i18n/LocaleProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

describe('ModalShell 的打开方式', () => {
  it('以模态 dialog 打开，按标题命名', () => {
    render(
      <ModalShell open onClose={() => {}} title="标题">
        <button type="button">inside</button>
      </ModalShell>,
    );

    const dialog = screen.getByRole('dialog', { name: '标题' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(isShownModal(dialog)).toBe(true);
  });
});

// 搜索弹窗与资料库表单都是这个形态：头部有关闭按钮，正文第一个控件是输入框。
function inputModal(onClose: () => void = () => {}, open = true) {
  return (
    <ModalShell open={open} onClose={onClose} title="标题">
      <input type="text" aria-label="关键词" />
      <button type="button">提交</button>
    </ModalShell>
  );
}

describe('ModalShell 的初始焦点', () => {
  it('打开时焦点落在第一个可输入控件，而不是头部的关闭按钮', () => {
    render(inputModal());

    expect(document.activeElement).toBe(screen.getByLabelText('关键词'));
  });

  it('没有输入控件时落在第一个可聚焦元素', () => {
    render(
      <ModalShell open onClose={() => {}} title="标题" showCloseButton={false}>
        <button type="button">first</button>
        <button type="button">last</button>
      </ModalShell>,
    );

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'first' }));
  });

  it('外层每次渲染都传一个新的 onClose，焦点也不会被从用户点进的控件上抢走', () => {
    const { rerender } = render(inputModal(() => {}));

    // 搜索词是外壳的 state，打字必然让外壳重渲染，内联箭头每次都是新引用。
    const submit = screen.getByRole('button', { name: '提交' });
    submit.focus();
    rerender(inputModal(() => {}));

    expect(document.activeElement).toBe(submit);
  });
});

// 浏览器把 Esc（以及手机上的返回手势）变成 dialog 上的一次 cancel 事件；jsdom 不会，这里直接派发。
function requestClose(dialog: HTMLElement): boolean {
  return fireEvent(dialog, new Event('cancel', { cancelable: true }));
}

describe('ModalShell 的开关只由调用方的 open 决定', () => {
  it('Esc 发出的 cancel 转交 onClose，调用方关掉后弹窗消失', () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      return inputModal(() => setOpen(false), open);
    }
    render(<Harness />);

    const notPrevented = requestClose(screen.getByRole('dialog'));

    expect(notPrevented).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('调用方不关，cancel 之后弹窗照样开着', () => {
    const onClose = vi.fn();
    render(inputModal(onClose));
    const dialog = screen.getByRole('dialog');

    requestClose(dialog);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(isShownModal(dialog)).toBe(true);
  });

  it('浏览器绕过 cancel 直接关掉弹窗时也转交 onClose，调用方不关就重新以模态打开', async () => {
    const onClose = vi.fn();
    render(inputModal(onClose));
    const dialog = screen.getByRole('dialog') as HTMLDialogElement;

    await act(async () => {
      dialog.close();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(isShownModal(dialog)).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText('关键词'));
  });

  it('浏览器不让拦的那次 Esc（cancel 不可取消、随后直接关闭）只转交一次 onClose', async () => {
    const onClose = vi.fn();
    render(inputModal(onClose));
    const dialog = screen.getByRole('dialog') as HTMLDialogElement;

    await act(async () => {
      fireEvent(dialog, new Event('cancel', { cancelable: false }));
      dialog.close();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(isShownModal(dialog)).toBe(true);
  });

  it('StrictMode 下先拆再装一遍，弹窗不会把这次重装当成关闭', async () => {
    const onClose = vi.fn();
    render(<StrictMode>{inputModal(onClose)}</StrictMode>);

    await act(async () => {});

    expect(onClose).not.toHaveBeenCalled();
    expect(isShownModal(screen.getByRole('dialog'))).toBe(true);
  });

  it('浏览器直接关掉、调用方也随之关闭时，弹窗消失且不再打开', async () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      return inputModal(() => setOpen(false), open);
    }
    render(<Harness />);
    const dialog = screen.getByRole('dialog') as HTMLDialogElement;

    await act(async () => {
      dialog.close();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(dialog.open).toBe(false);
  });
});

describe('ModalShell 在输入法组字期间', () => {
  it('从 compositionstart 到 compositionend 之间的 cancel 被拦下、不关弹窗，组字结束后照常转交', () => {
    const onClose = vi.fn();
    render(inputModal(onClose));
    const dialog = screen.getByRole('dialog');
    const input = screen.getByLabelText('关键词');

    // 不派发按键：组字中的关闭请求也可能来自返回手势，没有一个 isComposing 的 keydown 可看。
    fireEvent.compositionStart(input);
    expect(requestClose(dialog)).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    expect(isShownModal(dialog)).toBe(true);

    fireEvent.compositionEnd(input);
    requestClose(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // Safari 先派发 compositionend、再派发确认用的按键，那时 isComposing 已被清掉，只剩 keyCode 229。
  it('带 keyCode 229 的 Esc 之后的 cancel 归输入法，不关弹窗；按键交还输入法、不被 preventDefault', () => {
    const onClose = vi.fn();
    render(inputModal(onClose));
    const dialog = screen.getByRole('dialog');
    const input = screen.getByLabelText('关键词');

    expect(fireEvent.keyDown(input, { key: 'Escape', keyCode: 229 })).toBe(true);
    requestClose(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Escape' });
    requestClose(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('重新打开时从「未组字」起算：组字中被关掉的弹窗，下次打开 Esc 照常关闭', () => {
    const onClose = vi.fn();
    const { rerender } = render(inputModal(onClose));
    fireEvent.compositionStart(screen.getByLabelText('关键词'));

    rerender(inputModal(onClose, false));
    rerender(inputModal(onClose, true));
    requestClose(screen.getByRole('dialog'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('isAnyModalOpen', () => {
  function twoLayers(outer: boolean, inner: boolean) {
    return (
      <>
        <ModalShell open={outer} onClose={() => {}} title="外层">
          <button type="button">outer</button>
        </ModalShell>
        <ModalShell open={inner} onClose={() => {}} title="内层">
          <button type="button">inner</button>
        </ModalShell>
      </>
    );
  }

  it('有弹窗开着时为真，全部关掉、或开着的弹窗被卸载后为假', () => {
    const { rerender, unmount } = render(twoLayers(false, false));
    expect(isAnyModalOpen()).toBe(false);

    rerender(twoLayers(true, true));
    expect(isAnyModalOpen()).toBe(true);

    rerender(twoLayers(true, false));
    expect(isAnyModalOpen()).toBe(true);

    rerender(twoLayers(false, false));
    expect(isAnyModalOpen()).toBe(false);

    rerender(twoLayers(true, false));
    unmount();
    expect(isAnyModalOpen()).toBe(false);
  });
});
