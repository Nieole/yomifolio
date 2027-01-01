import { LibraryMode } from './FolderBrowser';
import { MangaScope } from './MangaScope';
import { ArrowDown, ArrowUp, Grid3x3, HardDrive, LayoutGrid, LayoutList, Search, GitBranch } from 'lucide-react';
import { useI18n } from '../../i18n/LocaleProvider';
import type { LayoutOutletContext } from '../../components/layout/types';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { SeriesSortFieldValues } from '../../api/generated';
import type { ViewMode } from './types';

interface LibraryHeaderProps {
  libraryId: string;
  onLibraryChange?: (id: string) => void;
  totalSeries: number;
  hasSeries: boolean;
  isSelectionMode: boolean;
  allCurrentPageSelected: boolean;
  selectedCount: number;
  infinite: boolean;
  loadedCount: number;
  onSelectMatching?: () => void;
  selecting: boolean;
  sortByField: string;
  sortDir: string;
  searchValue: string;
  externalSessionActive: boolean;
  // 外部库传输是纯管理员功能（会话接口本身也已收为管理员专属）。
  // 给普通用户显示这个入口只会让他们点进去吃 403。
  canUseExternal: boolean;
  viewMode: ViewMode;
  onSearchChange: (value: string) => void;
  onToggleSelectionMode: () => void;
  onToggleSelectCurrentPage: () => void;
  onSortFieldChange: (value: string) => void;
  onToggleSortDir: () => void;
  onOpenExternal: () => void;
  onViewModeChange: (mode: ViewMode) => void;
}

export function LibraryHeader({
  libraryId,
  onLibraryChange,
  totalSeries,
  hasSeries,
  isSelectionMode,
  allCurrentPageSelected,
  selectedCount,
  infinite,
  loadedCount,
  onSelectMatching,
  selecting,
  sortByField,
  sortDir,
  searchValue,
  externalSessionActive,
  canUseExternal,
  viewMode,
  onSearchChange,
  onToggleSelectionMode,
  onToggleSelectCurrentPage,
  onSortFieldChange,
  onToggleSortDir,
  onOpenExternal,
  onViewModeChange,
}: LibraryHeaderProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const layout = useOutletContext<LayoutOutletContext | null>();
  const name = layout?.libraries.find(library => library.id === Number(libraryId))?.name;

  const viewModes: { mode: ViewMode; icon: typeof LayoutGrid; label: string }[] = [
    { mode: 'grid', icon: LayoutGrid, label: t('library.view.grid') },
    { mode: 'compact', icon: Grid3x3, label: t('library.view.compact') },
    { mode: 'list', icon: LayoutList, label: t('library.view.list') },
  ];

  return (
    <div className="mb-6 flex flex-col gap-4 border-b border-gray-800/30 pb-4">
      <nav aria-label={t('library.breadcrumb')} className="flex items-center gap-2 text-sm text-gray-400">
        <Link to="/" className="hover:underline">{t('layout.sidebar.overview')}</Link>
        <span aria-hidden>/</span>
        <Link to="/libraries" className="hover:underline">{t('layout.sidebar.libraries')}</Link>
      </nav>
      <div className="flex flex-col gap-4">
        <div className="min-w-0">
          <h1 className="[overflow-wrap:anywhere] text-2xl sm:text-3xl font-bold text-white tracking-tight mb-1">{onLibraryChange ? t('layout.sidebar.allManga') : name || t('home.toolbar.title')}</h1>
          <p className="text-gray-400 text-xs sm:text-sm">{t(onLibraryChange ? 'home.pagination.totalSeries' : 'home.toolbar.resultCount', { count: totalSeries })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full justify-start">
          {onLibraryChange && <MangaScope libraryId={libraryId} onLibraryChange={onLibraryChange} />}
          {!onLibraryChange && <LibraryMode id={libraryId} />}
          <div className="relative w-full sm:flex-1 sm:min-w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
            <input
              data-page-search
              type="search"
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t('library.search.placeholder')}
              aria-label={t('library.search.placeholder')}
              className="w-full rounded-lg border border-gray-700 bg-gray-900 px-9 py-1.5 text-sm text-white outline-hidden placeholder:text-gray-500 transition-colors focus:border-komgaPrimary"
            />
            <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 hidden rounded-sm border border-gray-700 bg-gray-800 px-1.5 py-0.5 text-[10px] font-medium text-gray-400 sm:inline">
              /
            </kbd>
          </div>
          {canUseExternal && (
          <button
            onClick={onOpenExternal}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors ${
              externalSessionActive
                ? 'border-komgaPrimary bg-komgaPrimary/10 text-komgaPrimary'
                : 'border-white/10 bg-transparent text-gray-400 hover:border-white/20 hover:text-white'
            }`}
            title={t('home.external.title')}
          >
            <HardDrive className="h-4 w-4" />
            <span className="hidden sm:inline">{t('home.external.title')}</span>
          </button>
          )}
          {hasSeries && !onLibraryChange && (
            <button
              onClick={() => navigate(`/libraries/${libraryId}/franchise-graph`)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs sm:text-sm font-medium text-gray-400 hover:border-white/20 hover:text-white transition-colors bg-transparent shrink-0"
              title={t('library.franchise.title')}
            >
              <GitBranch className="h-4 w-4" />
              <span className="hidden sm:inline">{t('library.franchise.title')}</span>
            </button>
          )}
          {(hasSeries || isSelectionMode) && (
            <button
              onClick={onToggleSelectionMode}
              className={`px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors border shrink-0 ${
                isSelectionMode
                  ? 'bg-komgaPrimary border-komgaPrimary text-white shadow-md'
                  : 'bg-transparent border-white/10 text-gray-400 hover:border-white/20 hover:text-white'
              }`}
            >
              {isSelectionMode ? t('home.toolbar.cancelSelection') : t('home.toolbar.batchActions')}
            </button>
          )}
          {isSelectionMode && hasSeries && (
            <button
              onClick={onToggleSelectCurrentPage}
              className="px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors border border-white/10 text-gray-300 hover:border-white/20 hover:text-white bg-transparent"
            >
              {infinite
                ? t(allCurrentPageSelected ? 'home.toolbar.unselectLoaded' : 'home.toolbar.selectLoaded', { count: loadedCount })
                : t(allCurrentPageSelected ? 'home.toolbar.unselectPage' : 'home.toolbar.selectPage')}
            </button>
          )}
          {isSelectionMode && hasSeries && onSelectMatching && (
            <button
              disabled={selecting}
              onClick={onSelectMatching}
              className="rounded-lg border border-komgaPrimary/40 px-3 py-1.5 text-xs font-medium text-komgaPrimary hover:bg-komgaPrimary/10 disabled:opacity-60 sm:text-sm"
            >
              {selecting ? t('common.loading') : t('home.toolbar.selectMatching', { count: totalSeries })}
            </button>
          )}
          {isSelectionMode && (
            <span className="text-xs sm:text-sm text-komgaPrimary font-medium px-2">
              {t('home.toolbar.selectedCount', { count: selectedCount })}
            </span>
          )}
          {hasSeries && (
            <div className="inline-flex items-center rounded-lg border border-white/10 bg-komgaSurface p-0.5 shadow-xs ml-auto sm:ml-0">
              {viewModes.map(({ mode, icon: Icon, label }) => (
                <button
                  key={mode}
                  onClick={() => onViewModeChange(mode)}
                  className={`flex items-center justify-center rounded-md p-2.5 transition-colors ${
                    viewMode === mode
                      ? 'bg-komgaPrimary text-white shadow-xs'
                      : 'text-gray-400 hover:text-white'
                  }`}
                  title={label}
                  aria-label={label}
                  aria-pressed={viewMode === mode}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="text-xs sm:text-sm text-gray-400 font-medium sm:ml-0">{t('home.toolbar.sortBy')}</span>
            <select
              aria-label={t('home.toolbar.sortBy')}
              value={sortByField}
              onChange={(e) => onSortFieldChange(e.target.value)}
              className="bg-komgaSurface border border-white/10 text-gray-100 text-sm rounded-lg focus:ring-komgaPrimary focus:border-komgaPrimary block p-2 outline-hidden transition-colors cursor-pointer hover:border-white/20 shadow-xs"
            >
              {SeriesSortFieldValues.map((field) => <option key={field} value={field}>{t(`home.toolbar.sort.${field}`)}</option>)}
            </select>
            <button
              onClick={onToggleSortDir}
              className="p-2 bg-komgaSurface border border-white/10 hover:border-white/20 rounded-lg text-gray-400 hover:text-komgaPrimary transition-colors flex items-center justify-center shadow-xs"
              title={sortDir === 'asc' ? t('home.toolbar.sortAsc') : t('home.toolbar.sortDesc')}
            >
              {sortDir === 'asc' ? <ArrowUp className="w-5 h-5" /> : <ArrowDown className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
