import { useId, type KeyboardEvent } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useI18n } from '../i18n/LocaleProvider';
import { ModalDialog } from './ui/ModalDialog';
import { isImeComposing } from '../utils/keyboard';
import { shortcutDestinations } from './layout/shortcutDestinations';

interface ShortcutEntry {
  keys: string[];
  labelKey: string;
}

interface ShortcutGroup {
  titleKey: string;
  entries: ShortcutEntry[];
}

function shortcutGroups(isAdmin: boolean): ShortcutGroup[] {
  return [
    {
      titleKey: 'shortcuts.group.global',
      entries: [
        { keys: ['?'], labelKey: 'shortcuts.global.openPanel' },
        { keys: ['Ctrl / ⌘ + K'], labelKey: 'shortcuts.global.search' },
        { keys: ['Esc'], labelKey: 'shortcuts.global.close' },
        { keys: ['/'], labelKey: 'shortcuts.library.search' },
        { keys: ['Home'], labelKey: 'shortcuts.library.jumpFirst' },
        { keys: ['End'], labelKey: 'shortcuts.library.jumpLast' },
        { keys: ['['], labelKey: 'shortcuts.global.toggleSidebar' },
      ],
    },
    {
      titleKey: 'shortcuts.group.navigation',
      entries: shortcutDestinations(isAdmin).map(({ key, labelKey }) => ({ keys: ['g', key], labelKey })),
    },
    {
      titleKey: 'shortcuts.group.library',
      entries: [
        { keys: ['e'], labelKey: 'shortcuts.library.toggleSelection' },
        { keys: ['Esc'], labelKey: 'shortcuts.library.exitSelection' },
      ],
    },
  ];
}

interface ShortcutsPanelProps {
  open: boolean;
  isAdmin?: boolean;
  onClose: () => void;
}

export function ShortcutsPanel({ open, onClose, isAdmin = false }: ShortcutsPanelProps) {
  const { t } = useI18n();
  const titleId = useId();
  const descriptionId = useId();

  // 打开期间全局快捷键整体让位，打开面板的 ? 由面板自己接住，仍是开关。要截住冒泡：真实按键在两个监听之间
  // 会清空微任务，React 在那时就卸掉了面板，window 上的快捷键监听再看到这个 ? 会把面板重新打开。
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.repeat || isImeComposing(event) || event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return (
    <ModalDialog open={open} onClose={onClose} aria-labelledby={titleId} aria-describedby={descriptionId}>
      <div
        className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-xs sm:p-4"
        onClick={onClose}
        onKeyDown={handleKeyDown}
      >
        {/* 可被点击聚焦：点在面板的文字上时焦点留在面板里，? 仍由这里接住。它也是打开时浏览器给焦点的落点，
            本身不可操作，不画焦点框。 */}
        <div
          tabIndex={-1}
          className="w-full h-[100dvh] sm:h-auto max-w-3xl sm:max-h-[90dvh] flex flex-col sm:rounded-2xl border-0 sm:border border-gray-800 bg-gray-950 shadow-2xl overflow-hidden outline-none"
          onClick={(e) => e.stopPropagation()}
        >
          <header className="flex items-center justify-between border-b border-gray-800 px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="rounded-lg border border-komgaPrimary/30 bg-komgaPrimary/10 p-2 text-komgaPrimary">
                <Keyboard className="h-4 w-4" />
              </span>
              <div>
                <h2 id={titleId} className="text-sm font-semibold text-white">{t('shortcuts.title')}</h2>
                <p id={descriptionId} className="text-xs text-gray-500">{t('shortcuts.description')}</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="rounded-md p-1.5 text-gray-500 hover:bg-gray-800 hover:text-white transition"
              aria-label={t('common.close')}
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="grid gap-4 p-5 sm:grid-cols-2 overflow-y-auto min-h-0">
            {shortcutGroups(isAdmin).map((group) => (
              <section key={group.titleKey} className="rounded-xl border border-gray-800 bg-gray-900/40 p-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                  {t(group.titleKey)}
                </h3>
                <ul className="mt-2 space-y-1.5">
                  {group.entries.map((entry) => (
                    <li key={entry.labelKey} className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-gray-300">{t(entry.labelKey)}</span>
                      <span className="flex items-center gap-1">
                        {entry.keys.map((key, idx) => (
                          <span key={idx} className="flex items-center gap-1">
                            {idx > 0 && <span className="text-[10px] text-gray-600">{t('shortcuts.then')}</span>}
                            <kbd className="min-w-7 rounded-sm border border-gray-700 bg-gray-900 px-1.5 py-0.5 text-center font-mono text-[10px] text-gray-300">
                              {key}
                            </kbd>
                          </span>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <footer className="border-t border-gray-800 px-5 py-3 text-[11px] text-gray-500">
            {t('shortcuts.footerHint')}
          </footer>
        </div>
      </div>
    </ModalDialog>
  );
}
