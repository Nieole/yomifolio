import { useLayoutEffect, useRef } from 'react';

import { isEditable, isImeComposing } from '../../utils/keyboard';
import { isAnyModalOpen } from '../ui/openModals';
import { shortcutDestinations } from './shortcutDestinations';

interface LayoutShortcutHandlers {
  isAdmin: boolean;
  onOpenSearch: () => void;
  onOpenShortcuts: () => void;
  onCloseDrawer?: () => void;
  onToggleSidebar: () => void;
  onNavigate: (path: string) => void;
}

export function useLayoutShortcuts(handlers: LayoutShortcutHandlers) {
  // 用 ref 持有最新回调，使 keydown 监听器只安装一次（不随每次渲染重装），又总能调用到最新的处理函数。
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  // 搜索框一挂载就能接收斜杠，首帧与监听器安装之间不能留空档。
  useLayoutEffect(() => {
    let pendingPrefix: string | null = null;
    let pendingTimer: number | null = null;
    const clearPrefix = () => {
      pendingPrefix = null;
      if (pendingTimer) {
        window.clearTimeout(pendingTimer);
        pendingTimer = null;
      }
    };
    const handler = (e: KeyboardEvent) => {
      const h = handlersRef.current;
      if (e.defaultPrevented || isImeComposing(e) || isAnyModalOpen() || isEditable(e.target)
        || e.metaKey || e.ctrlKey || e.altKey || e.repeat) {
        clearPrefix();
        return;
      }
      // ? 与 / 都只认 KeyboardEvent.key 给出的字符，不掺 shiftKey：key 给的是字符而非物理键，
      // 用户真打出问号时 key 就是 ?；掺进 shiftKey 会把德语 QWERTZ 的 Shift+7 这类打出的 / 误判成 ?。
      if (e.key === '?') {
        e.preventDefault();
        h.onOpenShortcuts();
        clearPrefix();
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        const input = document.querySelector<HTMLInputElement>('main input[data-page-search]:enabled');
        input?.focus();
        if (document.activeElement !== input) h.onOpenSearch();
        clearPrefix();
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        h.onToggleSidebar();
        clearPrefix();
        return;
      }
      if (pendingPrefix === 'g') {
        const key = e.key.toLowerCase();
        const destination = shortcutDestinations(h.isAdmin).find(entry => entry.key === key);
        if (destination) {
          e.preventDefault();
          h.onNavigate(destination.path);
        }
        clearPrefix();
        return;
      }
      if (e.key === 'g') {
        pendingPrefix = 'g';
        if (pendingTimer) window.clearTimeout(pendingTimer);
        pendingTimer = window.setTimeout(clearPrefix, 1200);
      }
    };
    // 浮层在 document 接住 Esc，页面选择在 window 只处理尚未消费的按键。
    const closeDrawer = (event: KeyboardEvent) => {
      const close = handlersRef.current.onCloseDrawer;
      if (!close || event.key !== 'Escape' || event.defaultPrevented || event.repeat
        || isAnyModalOpen() || isImeComposing(event)) return;
      event.preventDefault();
      close();
    };
    document.addEventListener('keydown', closeDrawer);
    window.addEventListener('keydown', handler);
    return () => {
      document.removeEventListener('keydown', closeDrawer);
      window.removeEventListener('keydown', handler);
      if (pendingTimer) window.clearTimeout(pendingTimer);
    };
  }, []);
}
