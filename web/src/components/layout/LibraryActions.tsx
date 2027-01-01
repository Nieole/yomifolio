import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ClipboardCheck, Download, Eraser, FolderOpen, HardDrive, History, LibraryBig, RefreshCw, Settings, Trash2, Wrench } from 'lucide-react';
import { useI18n } from '../../i18n/LocaleProvider';
import { LibraryActionsPopover } from './LibraryActionsPopover';
import type { Library } from './types';

interface Props {
  library: Library;
  anchor: HTMLButtonElement;
  dismiss: () => void;
  close: () => void;
  scan: () => void;
  history: () => void;
  force: () => void;
  edit: () => void;
  prepare: () => void;
  cleanup: () => void;
  relocate: () => void;
  remove: () => void;
}

export function LibraryActions({ library, anchor, dismiss, close, scan, history, force, edit, prepare, cleanup, relocate, remove }: Props) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [more, setMore] = useState(false);
  const { id, name, relocation_protected: protectedPath } = library;
  const path = '/library/' + id;
  const row = 'flex w-full min-h-11 items-center gap-3 px-4 py-2 text-sm text-left hover:bg-gray-700 focus-visible:outline-offset-[-2px] focus-visible:outline-komgaPrimary';
  function action(label: string, Icon: typeof History, run: string | (() => void), color = 'text-gray-100') {
    return <button className={row + ' ' + color} onClick={() => {
      close();
      if (typeof run === 'string') navigate(run);
      else run();
    }}><Icon className="size-4 shrink-0" />{label}</button>;
  }
  return (
    <LibraryActionsPopover anchor={anchor} label={t('layout.libraryActions.title') + ' · ' + name} onClose={dismiss}>
      <div className="px-4 py-3 font-semibold text-white wrap-anywhere bg-gray-900">{name}</div>
      {protectedPath && <div className="text-amber-200 bg-amber-950/40">
        <p className="px-4 pt-3 text-sm font-semibold">{t('relocation.protection.active')}</p>
        <p className="px-4 py-1 text-xs">{t('relocation.protection.explanation')}</p>
        {action(t('restoration.open'), Wrench, path + '?restoration=1', 'text-amber-200')}
      </div>}
      <div className="divide-y divide-gray-700">
        <div>
          {action(t('layout.libraryActions.open'), LibraryBig, path)}
          {action(t('folder.mode'), FolderOpen, path + '?view=folders')}
        </div>
        <div>
          {action(t('layout.libraryActions.scanIncremental'), RefreshCw, scan)}
          {action(t('layout.libraryActions.scanFull'), RefreshCw, force)}
          {action(t('layout.libraryActions.scans'), History, history)}
        </div>
        <div>
          {action(t('layout.libraryActions.edit'), Settings, edit)}
          {action(t('layout.sidebar.organize'), ClipboardCheck, '/organize?library_id=' + id)}
        </div>
        <div>
          {action(t('home.external.title'), HardDrive, path + '?external=1')}
        </div>
        <div>
          <button aria-expanded={more} onClick={() => setMore(!more)} className={row + ' text-gray-200'}>
            <Wrench className="size-4" />{t('layout.libraryActions.more')}
            <ChevronDown className={'size-4 ml-auto ' + (more ? 'rotate-180' : '')} />
          </button>
          {more && <div className="bg-gray-900/60">
            {action(t('layout.libraryActions.prefetch'), Download, prepare)}
            {!protectedPath && action(t('layout.libraryActions.cleanup'), Eraser, cleanup)}
            {action(t('layout.libraryActions.relocate'), FolderOpen, relocate)}
          </div>}
        </div>
        <div>{action(t('layout.libraryActions.delete'), Trash2, remove, 'text-red-300')}</div>
      </div>
    </LibraryActionsPopover>
  );
}
