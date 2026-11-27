/**
 * jsdom 没有实现 `HTMLDialogElement` 的 `showModal` / `close`。这份桩由 vitest 全局 setup 装上：
 * 只切换 `open` 属性并在关闭后派发 `close`，焦点限制、背景失效、Esc 这些浏览器行为不模拟，归真浏览器验收。
 * node 环境里没有 `HTMLDialogElement`，什么都不做；jsdom 自己实现了 `showModal` 时也让位。
 */

const modalDialogs = new WeakSet<Element>();

/** isShownModal 回答这个元素此刻是否经 `showModal()` 以模态打开着，相当于浏览器里的 `:modal`。 */
export function isShownModal(element: Element): boolean {
  return modalDialogs.has(element) && element.hasAttribute('open');
}

if (typeof HTMLDialogElement !== 'undefined' && !('showModal' in HTMLDialogElement.prototype)) {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      if (this.open) {
        if (modalDialogs.has(this)) return;
        throw new DOMException('The dialog is already open as a non-modal dialog.', 'InvalidStateError');
      }
      if (!this.isConnected) throw new DOMException('The dialog is not connected.', 'InvalidStateError');
      modalDialogs.add(this);
      this.setAttribute('open', '');
    },
    close(this: HTMLDialogElement) {
      if (!this.open) return;
      modalDialogs.delete(this);
      this.removeAttribute('open');
      // 浏览器把 close 排进任务队列，不在 close() 里同步派发。用微任务而不是定时器：假时钟冻不住它。
      queueMicrotask(() => this.dispatchEvent(new Event('close')));
    },
  });
}
