/**
 * 打开中的原生模态弹窗登记表，由 ModalDialog 登记：全局快捷键在有弹窗打开时整体让位。
 * 弹窗之间的叠放、键盘归属与背景失效都交给浏览器，这里只计数。
 */

const openModals = new Set<HTMLDialogElement>();

/** trackOpenModal 登记一个打开中的弹窗，返回注销函数。 */
export function trackOpenModal(dialog: HTMLDialogElement): () => void {
  openModals.add(dialog);
  return () => {
    openModals.delete(dialog);
  };
}

export function isAnyModalOpen(): boolean {
  return openModals.size > 0;
}
