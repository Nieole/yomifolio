import { BookOpen } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { LibraryView, SeriesListItem, SeriesPage } from '../api/generated';
import { useI18n } from '../i18n/LocaleProvider';
import { STATS_REFRESH } from '../session/refreshScopes';
import { InsightNotice } from './insights/InsightNotice';
import { useInsightPanel } from './insights/useInsightPanel';

export function ArrivalCount({ item }: { item: SeriesListItem }) {
  const { t } = useI18n();
  const count = item.arrival_count;
  if (!count) return null;
  const unit = item.arrival_unit === 'volume' || item.arrival_unit === 'chapter' ? item.arrival_unit : 'book';
  return <span className="block text-xs font-semibold text-komgaPrimary">
    {t(`arrival.${unit}`, { count })}
  </span>;
}

export function RecentShelf({ kind, libraries }: { kind: 'added' | 'updated'; libraries: LibraryView[] }) {
  const { t } = useI18n();
  const sort = kind === 'added' ? 'created' : 'content';
  const panel = useInsightPanel<SeriesPage>(`/api/series/search?libraryId=0&recent=${kind}&sortBy=${sort}_desc&limit=10`, { refresh: STATS_REFRESH });
  const title = t(`arrival.${kind}`);
  const all = `/manga?recent=${kind}&sort=${sort}&dir=desc`;
  const items = panel.data?.items ?? [];
  return <section aria-label={title} className="space-y-3">
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-semibold text-white"><Link to={all}>{title}</Link></h2>
      <Link className="py-2 text-sm text-komgaPrimary hover:underline" to={all}>{t('dashboard.libraries.viewAll')} →</Link>
    </div>
    <InsightNotice panel={panel} label={title} />
    {!panel.failed && !panel.pending && !items.length && <p className="text-sm text-gray-400">{t(`arrival.empty.${kind}`)}</p>}
    <div className="flex gap-4 overflow-x-auto pb-2">
      {items.map(item => <Link key={item.id} to={`/series/${item.id}`} className="w-28 shrink-0 space-y-1 sm:w-36">
        <div className="flex aspect-[1/1.4] items-center justify-center overflow-hidden rounded-xl bg-komgaSurface">
          {item.cover_path ? <img className="size-full object-cover" loading="lazy" alt="" src={`/api/thumbnails/${item.cover_path}`} /> : <BookOpen className="text-gray-500" />}
        </div>
        <span className="block truncate text-sm font-bold">{item.title || item.name}</span>
        <span className="block truncate text-xs text-gray-400">{libraries.find(lib => lib.id === item.library_id)?.name}</span>
        <ArrivalCount item={item} />
      </Link>)}
    </div>
  </section>;
}
