import { useCallback, useLayoutEffect, useReducer, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isImeComposing } from '../../utils/keyboard';
import { ToastOutlet } from '../ToastProvider';
import { trackOpenModal } from './openModals';

interface ModalDialogProps {
  open: boolean;
  /** 用户要求关闭（Esc、浏览器自己关掉了弹窗）。关不关由调用方决定：不把 open 改成 false，弹窗就留着。 */
  onClose: () => void;
  /** 每次打开后焦点的落点。省略时沿用浏览器打开模态 dialog 时的默认聚焦。 */
  initialFocus?: () => HTMLElement | null;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-label'?: string;
  children: ReactNode;
}

// dialog 只承担模态行为，外观全由里面的内容画：铺满视口、透明，去掉浏览器给的边框、内边距、底色与尺寸上限。
// 不设 display，关着时仍由浏览器的 dialog:not([open]) 隐藏。overflow: hidden 让 dialog 与 ::backdrop
// 都成为滚动容器，overscroll-behavior 才对它们生效，滚轮不会串到背后的页面。
const dialogClassName =
  'fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-hidden overscroll-contain border-0 bg-transparent p-0 text-inherit backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-transparent';

/**
 * ModalDialog 是全站模态弹窗共用的原生 `<dialog>`：用 showModal() 打开，焦点限制、背景失效、Esc、
 * 关闭后焦点归还与多层叠放都交给浏览器。打开期间计入 isAnyModalOpen，并带一个提示出口（ToastOutlet）。
 * 输入法组字期间的 Esc 归输入法，不当作关闭请求。
 */
export function ModalDialog({ open, onClose, initialFocus, children, ...aria }: ModalDialogProps) {
  // 回调经 ref 读最新值，挂载 dialog 的 ref 回调才能保持稳定：调用方普遍传内联箭头，ref 回调一变，
  // React 就会先关再开一次 dialog，打字时焦点被抢回开头。
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const initialFocusRef = useRef(initialFocus);
  initialFocusRef.current = initialFocus;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [, rerender] = useReducer((count: number) => count + 1, 0);

  const show = useCallback((dialog: HTMLDialogElement) => {
    dialog.showModal();
    initialFocusRef.current?.()?.focus();
  }, []);

  const attach = useCallback(
    (dialog: HTMLDialogElement) => {
      dialogRef.current = dialog;
      // 每次打开从「未组字」起算：组字中的输入框被卸载时收不到 compositionend。
      let composing = false;
      // 最近一次 Esc 按下属于输入法。Safari 先派发 compositionend 再派发这次按键，只剩 keyCode 229 认得出。
      let imeEscape = false;
      const handleCompositionStart = () => {
        composing = true;
      };
      const handleCompositionEnd = () => {
        composing = false;
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        imeEscape = event.key === 'Escape' && isImeComposing(event);
      };
      const handleCancel = (event: Event) => {
        const forIme = composing || imeEscape;
        imeEscape = false;
        // 不可取消的 cancel 之后浏览器照样关闭，交给 close 那一路转交，一次按键只调一次 onClose。
        if (!event.cancelable) return;
        event.preventDefault();
        if (!forIme) onCloseRef.current();
      };
      // 浏览器可以不让拦、直接关闭（连按 Esc 而期间没有别的用户操作时，cancel 不可取消或不派发）。仍转交 onClose；
      // 调用方没关，就在接下来的渲染里重新打开。dialog 已经重新打开（StrictMode 先拆再装）则不是关闭。
      const handleClose = () => {
        if (dialog.open) return;
        onCloseRef.current();
        rerender();
      };
      dialog.addEventListener('compositionstart', handleCompositionStart, true);
      dialog.addEventListener('compositionend', handleCompositionEnd, true);
      dialog.addEventListener('keydown', handleKeyDown, true);
      dialog.addEventListener('cancel', handleCancel);
      dialog.addEventListener('close', handleClose);
      const untrack = trackOpenModal(dialog);
      show(dialog);
      return () => {
        dialog.removeEventListener('compositionstart', handleCompositionStart, true);
        dialog.removeEventListener('compositionend', handleCompositionEnd, true);
        dialog.removeEventListener('keydown', handleKeyDown, true);
        dialog.removeEventListener('cancel', handleCancel);
        dialog.removeEventListener('close', handleClose);
        untrack();
        dialogRef.current = null;
        // 在 dialog 离开文档之前关掉它：浏览器只在 close() 时把焦点还给打开弹窗的元素，直接移除不会。
        dialog.close();
      };
    },
    [show],
  );

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) show(dialog);
  });

  if (!open) return null;

  return createPortal(
    <dialog ref={attach} className={dialogClassName} {...aria}>
      {children}
      <ToastOutlet />
    </dialog>,
    document.body,
  );
}
