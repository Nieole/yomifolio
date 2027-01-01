import { createPortal } from 'react-dom';
import { useLayoutEffect, useState, useSyncExternalStore, type SyntheticEvent } from 'react';

// 窄屏抽屉始终显示完整文字，短边很窄的触屏横置时仍用手机底栏。
const desktop = '(min-width: 48rem) and (min-height: 32rem), (min-width: 48rem) and (pointer: fine)';
function subscribeDesktop(notify: () => void) {
  const query = window.matchMedia?.(desktop);
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
}
export function useDesktopSidebar() {
  return useSyncExternalStore(subscribeDesktop, () => window.matchMedia?.(desktop).matches ?? true);
}

export function useIconLabel(label: string, enabled: boolean) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    if (!anchor) return;
    const update = () => {
      const rect = anchor.getBoundingClientRect();
      setTop(Math.min(window.innerHeight - 20, Math.max(20, rect.top + rect.height / 2)));
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [anchor]);
  const hide = () => setAnchor(null);
  const show = (event: SyntheticEvent<HTMLElement>) => setAnchor(event.currentTarget);
  return {
    events: enabled ? { onFocus: show, onBlur: hide, onMouseEnter: show, onMouseLeave: hide } : {},
    tooltip: enabled && anchor && createPortal(
      <span role="tooltip" className="pointer-events-none fixed left-20 z-50 -translate-y-1/2 rounded-md bg-gray-800 px-3 py-2 text-sm text-white shadow-lg" style={{ top }}>
        {label}
      </span>, document.body),
  };
}
