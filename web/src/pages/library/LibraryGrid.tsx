import { useEffect, useRef } from 'react';
import { useI18n } from '../../i18n/LocaleProvider';
import { LibraryCard } from './LibraryCard';
import type { SeriesListItem } from '../../api/generated';
import type { ExternalSeriesCoverage, ViewMode } from './types';
import type { ScrapeProvider } from '../../hooks/useScrapeProviders';

interface LibraryGridProps {
  series: SeriesListItem[];
  sources?: ReadonlyMap<number, string>;
  loading: boolean;
  isSelectionMode: boolean;
  selectedSeriesIds: Set<number>;
  rescanningId: number | null;
  scrapingSeriesId: number | null;
  externalSeriesMap: Record<number, ExternalSeriesCoverage>;
  externalSessionActive: boolean;
  // 透传给卡片：刮削、重扫与收藏在后端都是管理员专属。
  canManage: boolean;
  hasMore: boolean;
  paginationMode: 'paged' | 'infinite';
  viewMode: ViewMode;
  onRead: (series: SeriesListItem) => void;
  onAuthor: (name: string) => void;
  onCardClick: (series: SeriesListItem) => void;
  onToggleFavorite: (event: React.MouseEvent, series: SeriesListItem) => void;
  onRescan: (event: React.MouseEvent, series: SeriesListItem) => void;
  onChooseScrapeProvider: (series: SeriesListItem, provider: string) => void;
  scrapeProviders: ScrapeProvider[];
  onLoadMore: () => void;
}

export function LibraryGrid({
  series,
  sources,
  loading,
  isSelectionMode,
  selectedSeriesIds,
  rescanningId,
  scrapingSeriesId,
  externalSeriesMap,
  externalSessionActive,
  canManage,
  hasMore,
  paginationMode,
  viewMode,
  onRead,
  onAuthor,
  onCardClick,
  onToggleFavorite,
  onRescan,
  onChooseScrapeProvider,
  scrapeProviders,
  onLoadMore,
}: LibraryGridProps) {
  const { t } = useI18n();
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (paginationMode !== 'infinite') return;
    const node = sentinelRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (active && entry.isIntersecting && hasMore && !loading) {
            onLoadMore();
            return;
          }
        }
      },
      { rootMargin: '300px 0px' },
    );
    observer.observe(node);
    return () => { active = false; observer.disconnect(); };
  }, [paginationMode, hasMore, loading, onLoadMore]);

  if (loading && series.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-40">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-komgaPrimary mb-4" />
        <div className="text-gray-400 font-medium">{t('common.loading')}</div>
      </div>
    );
  }
  if (series.length === 0) {
    return null;
  }

  // 网格：大图 minmax(180px)；紧凑 minmax(120px) 更多列；列表：单列纵向信息行。
  const containerClass =
    viewMode === 'list'
      ? 'flex flex-col gap-2 min-h-[600px]'
      : viewMode === 'compact'
        ? 'grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3 sm:gap-4 min-h-[600px] items-start'
        : 'grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4 sm:gap-6 min-h-[600px] items-start';

  return (
    <div className={`relative transition-opacity duration-300 ${loading ? 'opacity-40 pointer-events-none' : 'opacity-100'}`}>
      <div className={containerClass}>
        {series.map((s) => (
          <LibraryCard
            key={s.id}
            series={s}
            source={sources && (sources.get(s.library_id) || '#' + s.library_id)}
            isSelectionMode={isSelectionMode}
            isSelected={selectedSeriesIds.has(s.id)}
            rescanning={rescanningId === s.id}
            scrapingActive={scrapingSeriesId === s.id}
            viewMode={viewMode}
            externalStatus={externalSeriesMap[s.id]}
            externalSessionActive={externalSessionActive}
            canManage={canManage}
            onRead={onRead}
            onAuthor={onAuthor}
            onCardClick={onCardClick}
            onToggleFavorite={onToggleFavorite}
            onRescan={onRescan}
            onChooseScrapeProvider={onChooseScrapeProvider}
            scrapeProviders={scrapeProviders}
          />
        ))}
      </div>
      {paginationMode === 'infinite' && (
        <div ref={sentinelRef} className="h-12 w-full" aria-hidden="true" />
      )}
    </div>
  );
}
