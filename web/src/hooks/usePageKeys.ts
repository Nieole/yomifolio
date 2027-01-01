import { useLayoutEffect } from 'react';
import { isAnyModalOpen } from '../components/ui/openModals';
import { isImeComposing, isEditable } from '../utils/keyboard';

export function usePageKeys(first?: () => void, last?: () => void) {
  useLayoutEffect(() => {
    if (!first || !last) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Home' && event.key !== 'End') return;
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        || isImeComposing(event) || isEditable(event.target) || isAnyModalOpen()) return;
      event.preventDefault();
      if (event.key === 'Home') first();
      else last();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [first, last]);
}
