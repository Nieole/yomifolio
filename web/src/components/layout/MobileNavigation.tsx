import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BarChart3, BookOpen, FolderHeart, FolderOpen, HardDriveDownload, History, Heart, ListOrdered, House, LibraryBig, UserRound } from 'lucide-react';
import { useI18n } from '../../i18n/LocaleProvider';
import { ModalShell } from '../ui/ModalShell';
import { UserMenu } from './UserMenu';

export function MobileNavigation({ management }: { management: ReactNode }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [menu, setMenu] = useState<'manga' | 'saved' | 'me'>();
  const close = () => setMenu(undefined);
  const section = pathname.split('/')[1];
  const manga = ['library', 'libraries', 'series', 'manga', 'collections'].includes(section);
  const me = ['history', 'offline', 'stats', 'organize', 'reviews', 'ops', 'maintenance', 'preferences', 'settings'].includes(section);
  const tab = 'flex min-h-14 flex-col items-center justify-center gap-1 text-xs text-gray-400 aria-[current=page]:text-komgaPrimary aria-[current=page]:bg-komgaPrimary/10';
  const destinations = menu === 'manga' ? [
    { to: '/manga', label: t('layout.sidebar.allManga'), Icon: LibraryBig },
    { to: '/libraries', label: t('layout.sidebar.libraries'), Icon: FolderOpen },
    { to: '/collections', label: t('layout.sidebar.collections'), Icon: FolderHeart },
  ] : menu === 'saved' ? [
    { to: '/favorites', label: t('favorites.title'), Icon: Heart },
    { to: '/reading-lists', label: t('layout.sidebar.readingLists'), Icon: ListOrdered },
  ] : [
    { to: '/history', label: t('history.title'), Icon: History },
    { to: '/offline', label: t('layout.sidebar.offlineShelf'), Icon: HardDriveDownload },
    { to: '/stats', label: t('layout.sidebar.stats'), Icon: BarChart3 },
  ];

  return (
    <nav data-mobile-nav aria-label={t('layout.mobile.navigation')} className="relative z-10 grid shrink-0 grid-cols-4 border-t border-gray-800 bg-komgaSurface pb-[env(safe-area-inset-bottom)]">
      <Link className={tab} to="/" aria-current={pathname === '/' ? 'page' : undefined}>
        <House className="size-5" />{t('layout.sidebar.overview')}
      </Link>
      <button className={tab} aria-haspopup="dialog" aria-current={manga ? 'page' : undefined} onClick={() => setMenu('manga')}>
        <BookOpen className="size-5" />{t('layout.mobile.manga')}
      </button>
      <button className={tab} aria-haspopup="dialog" onClick={() => setMenu('saved')} aria-current={['favorites', 'reading-lists'].includes(section) ? 'page' : undefined}>
        <Heart className="size-5" />{t('layout.mobile.saved')}
      </button>
      <button className={tab} aria-haspopup="dialog" aria-current={me ? 'page' : undefined} onClick={() => setMenu('me')}>
        <UserRound className="size-5" />{t('layout.mobile.me')}
      </button>
      <ModalShell open={!!menu} onClose={close} title={t(menu === 'manga' ? 'layout.mobile.manga' : menu === 'saved' ? 'layout.mobile.saved' : 'layout.mobile.me')} size="compact">
        {destinations.map(({ to, label, Icon }) => (
          <Link key={to} to={to} onClick={close} aria-current={pathname === to ? 'page' : undefined}
            className="flex min-h-12 items-center gap-3 rounded-lg px-4 text-sm text-gray-200 hover:bg-gray-800 aria-[current=page]:text-komgaPrimary">
            <Icon className="size-5" />{label}
          </Link>
        ))}
        {menu === 'me' && <>{management}<UserMenu inline onNavigate={close} /></>}
      </ModalShell>
    </nav>
  );
}
