import { PersonalFavorite } from '../../components/PersonalFavorite';
import { ArrivalCount } from '../RecentShelf';
import { mangaFilterTo } from './hooks/libraryQuery';
import { memo, useState } from 'react';
import { ModalShell } from '../../components/ui/ModalShell';
import { Link } from 'react-router-dom';
import { BookOpen, Star, ImageIcon, MoreHorizontal } from 'lucide-react';
import { useI18n } from '../../i18n/LocaleProvider';
import type { SeriesListItem } from '../../api/generated';
import type { ExternalSeriesCoverage, ViewMode } from './types';
import type { ScrapeProvider } from '../../hooks/useScrapeProviders';

interface LibraryCardProps {
  series: SeriesListItem;
  source?: string;
  isSelectionMode: boolean;
  isSelected: boolean;
  rescanning: boolean;
  scrapingActive: boolean;
  viewMode?: ViewMode;
  onRead: (series: SeriesListItem) => void;
  onCardClick: (series: SeriesListItem) => void;
  onToggleFavorite: (event: React.MouseEvent, series: SeriesListItem) => void;
  onRescan: (event: React.MouseEvent, series: SeriesListItem) => void;
  onChooseScrapeProvider: (series: SeriesListItem, provider: string) => void;
  scrapeProviders?: ScrapeProvider[];
  externalStatus?: ExternalSeriesCoverage;
  externalSessionActive: boolean;
  // 精选由管理员维护，读者只能看到已入选的标记。
  canManage: boolean;
}

// React.memo：库页在扫描/刷新期重渲染时，props 未变的卡片直接跳过重算（回调已在 index.tsx memoize，
// series/externalStatus/布尔项均为稳定引用或原始值）。
export const LibraryCard = memo(function LibraryCard({
  series: s,
  source,
  isSelectionMode,
  isSelected,
  rescanning,
  scrapingActive,
  viewMode = 'grid',
  onRead,
  onCardClick,
  onToggleFavorite,
  onRescan,
  onChooseScrapeProvider,
  scrapeProviders,
  externalStatus,
  externalSessionActive,
  canManage,
}: LibraryCardProps) {
  const { t, formatDateTime } = useI18n();
  // 刮削菜单项：后端声明的可用源；未拿到时回退 Bangumi + LLM，保证菜单永不空。
  const scrapeMenuProviders =
    scrapeProviders && scrapeProviders.length > 0
      ? scrapeProviders
      : [
          { id: 'bangumi', name: t('series.header.bangumiRecommended'), description: '' },
          { id: 'llm', name: t('series.header.ollama'), description: '' },
        ];
  const [more, setMore] = useState(false);

  const externalTotal = externalStatus?.external_total_count ?? s.book_count;
  const externalMatched = externalStatus?.external_match_count ?? 0;
  const externalSyncStatus =
    externalStatus?.external_sync_status ??
    (externalMatched > 0
      ? externalMatched >= externalTotal && externalTotal > 0
        ? 'complete'
        : 'partial'
      : 'missing');
  const externalPercent = externalTotal > 0 ? Math.min(100, Math.round((externalMatched / externalTotal) * 100)) : 0;
  const externalStatusLabel =
    externalSyncStatus === 'complete'
      ? t('home.external.cardComplete')
      : externalSyncStatus === 'partial'
        ? t('home.external.cardPartial')
        : t('home.external.cardMissing');
  const externalStatusClass =
    externalSyncStatus === 'complete'
      ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
      : externalSyncStatus === 'partial'
        ? 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
        : 'bg-gray-800/60 text-gray-400 border border-white/10';

  const totalPages = s.total_pages;
  const readPages = s.read_pages;
  const progressPercent = totalPages > 0 ? Math.min(100, (readPages / totalPages) * 100) : 0;
  const fullyRead = totalPages > 0 && readPages >= totalPages;

  const displayName = s.title || s.name;
  const rating = s.rating !== null && s.rating > 0 ? s.rating : null;
  const list = viewMode === 'list';
  const details = viewMode !== 'compact' && (
    <div className="space-y-1 text-xs text-gray-400">
      {s.author_names?.length ? (
        <div className="flex flex-wrap gap-x-2">
          {s.author_names.map(author => (
            <Link key={author} className="max-w-full truncate py-1 text-komgaPrimary hover:underline"
              to={mangaFilterTo('author', author)} title={author}>{author}</Link>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>{s.volume_count > 0
          ? t('home.seriesCountsWithVolumes', { volumes: s.volume_count, books: s.book_count })
          : t('home.seriesCountsBooksOnly', { books: s.book_count })}</span>
        <span>{t('series.content.pageCount', { count: totalPages })}</span>
        {rating !== null && <span className="font-bold text-yellow-400">★ {rating.toFixed(1)}</span>}
      </div>
      {list && <div className="flex flex-wrap gap-x-2 [overflow-wrap:anywhere]">
        <span>{t('library.card.updated', { date: formatDateTime(s.updated_at, { dateStyle: 'medium' }) })}</span>
        {s.publisher && <span>{s.publisher}</span>}
        {!source && s.language && <span>{s.language}</span>}
        {!source && s.name !== displayName && <span>{s.name}</span>}
      </div>}
      {totalPages > 0 && (
        <div className="flex max-w-xs items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-gray-700">
            <div className={fullyRead ? 'h-full bg-green-500' : 'h-full bg-komgaPrimary'} style={{ width: `${progressPercent}%` }} />
          </div>
          <span>{Math.floor(progressPercent)}%</span>
        </div>
      )}
      {s.last_read_at && !!s.last_read_page && !fullyRead &&
        <div>{t('series.book.resumeToPage', { page: s.last_read_page })}</div>}
      {s.summary && <p className="line-clamp-2 [overflow-wrap:anywhere]">{s.summary}</p>}
    </div>
  );

  const favorite = s.is_favorite ? t('home.selection.removeFavorite') : t('home.selection.markFavorite');
  const seriesUrl = `/series/${s.id}`;
  return (
    <article aria-label={displayName} className={`relative min-w-0 rounded-xl border bg-komgaSurface
      ${list ? 'flex flex-wrap items-center gap-3 p-3' : ''}
      ${isSelected ? 'border-komgaPrimary ring-1 ring-komgaPrimary' : 'border-gray-800 hover:border-komgaPrimary/50'}`}>
      <Link to={seriesUrl} aria-label={t('common.cover')}
        className={`relative flex items-center justify-center overflow-hidden bg-gray-900 ${list ? 'h-24 w-16 shrink-0 rounded-md' : 'aspect-[1/1.4] rounded-t-xl'}`}>
        {s.cover_path
          ? <img src={`/api/thumbnails/${s.cover_path}`} alt={t('common.cover')} loading="lazy" className="absolute inset-0 size-full object-cover" />
          : <ImageIcon className="text-gray-700" />}
      </Link>
      <div className={list ? 'min-w-0 flex-1' : 'p-2'}>
        <Link to={seriesUrl} title={displayName}
          className="line-clamp-2 text-sm font-bold text-gray-200 hover:text-komgaPrimary [overflow-wrap:anywhere]">{displayName}</Link>
        {source && <p className="text-xs text-gray-400 [overflow-wrap:anywhere]">
          <span>{source}</span>{s.name !== displayName && <> · {s.name}</>}{s.language && <> · {s.language}</>}
        </p>}
        <ArrivalCount item={s} />
        {details}
        {externalSessionActive && (
          <div className="mt-3 rounded-lg border border-gray-800 bg-gray-950/70 px-1 py-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${externalStatusClass}`}>{externalStatusLabel}</span>
              <span className="text-[11px] font-medium text-gray-400">
                {externalMatched}/{externalTotal}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-800">
              <div
                className={`h-full transition-all ${
                  externalSyncStatus === 'complete'
                    ? 'bg-emerald-400'
                    : externalSyncStatus === 'partial'
                      ? 'bg-amber-400'
                      : 'bg-gray-500'
                }`}
                style={{ width: `${externalPercent}%` }}
              />
            </div>
          </div>
        )}
      </div>
      <div className={list ? 'flex w-full items-center gap-1 sm:w-auto' : 'flex flex-wrap items-center justify-between p-1'}>
        <label className={`flex size-10 cursor-pointer items-center justify-center rounded-full ${list ? '' : 'absolute left-1 top-1 bg-black/65'}`}>
          <input type="checkbox" aria-label={t('library.card.select', { name: displayName })} checked={isSelected}
            onChange={() => onCardClick(s)} className="size-5 cursor-pointer accent-komgaPrimary" />
        </label>
        {!isSelectionMode && <PersonalFavorite series={s} />}
        {!isSelectionMode && (canManage || s.is_favorite) && (
          <div className={list ? '' : 'absolute right-1 top-1 rounded-full bg-black/65'}>
            {canManage ? (
              <button title={favorite} aria-pressed={s.is_favorite} onClick={e => onToggleFavorite(e, s)}
                className="flex size-10 items-center justify-center rounded-full text-white hover:text-amber-400">
                <Star className={s.is_favorite ? 'size-5 fill-amber-400 text-amber-400' : 'size-5'} />
              </button>
            ) : <Star role="img" aria-label={t('series.header.siteFavorite')} className="m-2.5 size-5 fill-amber-400 text-amber-400" />}
          </div>
        )}
        {s.book_count > 0 && (
          <button className="inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-lg px-2 text-sm text-komgaPrimary hover:bg-gray-800"
            onClick={() => onRead(s)} title={t('library.card.read')} aria-label={t('library.card.read')}>
            <BookOpen className="size-5" />
            {viewMode !== 'compact' && t('library.card.read')}
          </button>
        )}
        <button className="ml-auto flex size-10 items-center justify-center rounded-full text-gray-300 hover:bg-gray-800"
          title={t('series.book.moreActions')} aria-haspopup="dialog" onClick={() => setMore(true)}>
          <MoreHorizontal className="size-5" />
        </button>
      </div>
      {more && (
        <ModalShell open size="compact" title={t('series.book.moreActions')} onClose={() => setMore(false)}>
          <div className="flex flex-col gap-2 text-sm">
            <strong className="[overflow-wrap:anywhere]">{displayName}</strong>
            <Link className="rounded-lg bg-gray-800 p-3 text-center" to={seriesUrl}>{t('common.details')}</Link>
            <button className="rounded-lg bg-gray-800 p-3 [overflow-wrap:anywhere]" onClick={() => { setMore(false); onCardClick(s); }}>
              {isSelected ? t('library.card.unselect') : t('library.card.choose')}
            </button>
            {canManage && (
              <>
                <button className="rounded-lg bg-gray-800 p-3 disabled:opacity-50" disabled={rescanning}
                  onClick={e => { setMore(false); onRescan(e, s); }}>{t('home.seriesRescan')}</button>
                <h4 className="mt-2 text-gray-400">{t('series.scrape.action')}</h4>
                <p className="leading-relaxed text-gray-400">{t('series.searchModal.sourceHint')}</p>
                {scrapeMenuProviders.map(provider => (
                  <button key={provider.id} disabled={scrapingActive} title={provider.id === 'llm' ? undefined : provider.description}
                    className="rounded-lg bg-gray-800 p-3 disabled:opacity-50"
                    onClick={() => { setMore(false); onChooseScrapeProvider(s, provider.id); }}>{provider.id === 'llm' ? t('series.header.ollama') : provider.name}</button>
                ))}
              </>
            )}
          </div>
        </ModalShell>
      )}
    </article>
  );
});
