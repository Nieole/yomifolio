import { useEffect } from 'react';

import { isAnyModalOpen } from '../../../components/ui/openModals';
import { usePageKeys } from '../../../hooks/usePageKeys';
import { isEditable, isImeComposing } from '../../../utils/keyboard';

interface UseLibraryKeyboardParams {
  onJumpFirst?: () => void;
  onJumpLast?: () => void;
  onToggleSelection: () => void;
  onEscape: () => void;
}

export function useLibraryKeyboard({
  onJumpFirst,
  onJumpLast,
  onToggleSelection,
  onEscape,
}: UseLibraryKeyboardParams) {
  usePageKeys(onJumpFirst, onJumpLast);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      // 组字中的按键归输入法：在搜索框里组字时按的 Esc 只取消候选，不关抽屉、不清多选。
      if (event.defaultPrevented || event.repeat || isImeComposing(event)) return;
      if (isAnyModalOpen()) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditable(event.target) && event.key !== 'Escape') return;

      switch (event.key) {
        case 'e':
        case 'E':
          event.preventDefault();
          onToggleSelection();
          return;
        case 'Escape':
          onEscape();
          return;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onToggleSelection, onEscape]);
}
