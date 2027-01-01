import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { BookOpen, Star } from 'lucide-react';
import type { SeriesPage } from '../../api/generated';
import { sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { useI18n } from '../../i18n/LocaleProvider';
import { useBrowseEntry } from '../../session/BrowseHistoryProvider';
import type { LayoutOutletContext } from '../../components/layout/types';

export function StaffPicks() {
  const { t } = useI18n();
  const entry = useBrowseEntry();
  const layout = useOutletContext<LayoutOutletContext | null>();
  const libraries = new Map(layout?.libraries.map(lib => [lib.id, lib.name]));
  const [page, setPage] = useState(entry?.staffPicksPage ?? 1);
  const [result, setResult] = useState<SeriesPage>();
  const [failed, setFailed] = useState(false);
  const request = useLatestRequest({ scope: page, refresh: { area: 'catalog' }, onRefresh: () => load() });
  const load = useCallback(() => {
    setFailed(false);
    void request.run(signal => sendJSON<SeriesPage>('GET', '/api/series/search', {
      signal, query: { libraryId: 0, staffPicks: true, page, limit: 30, sortBy: 'name_asc' },
    }), {
      onSuccess: data => {
        if (!data.items.length && page > 1) setPage(1);
        else setResult(data);
      },
      onError: () => setFailed(true),
    });
  }, [page, request]);

  useEffect(() => {
    if (entry) entry.staffPicksPage = page;
    load();
  }, [entry, load, page]);

  if (failed) return (
    <div role="alert" className="lg:col-span-2 text-gray-300">
      {t('collections.picksFailed')}
      <button className="ml-3 text-komgaPrimary" onClick={load}>{t('common.retry')}</button>
    </div>
  );
  if (result?.page !== page) return <p role="status">{t('common.loading')}</p>;

  return (
    <section className="min-w-0 lg:col-span-2">
      <h2 className="flex items-center gap-2 text-sm text-gray-300">
        <Star className="size-5 shrink-0 fill-amber-400 text-amber-400" />
        {t('collections.picksIntro')} · {t('common.seriesCount', { count: result.total })}
      </h2>
      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
        {result.items.map(item => (
          <Link key={item.id} to={`/series/${item.id}`} className="min-w-0 text-sm text-gray-200 hover:text-komgaPrimary">
            <div className="mb-2 grid aspect-2/3 place-items-center overflow-hidden rounded-xl border border-gray-800 bg-gray-900">
              {item.cover_path
                ? <img src={`/api/thumbnails/${item.cover_path}`} alt="" loading="lazy" className="size-full object-cover" />
                : <BookOpen className="size-8 text-gray-600" />}
            </div>
            <p className="truncate">{item.title || item.name}</p>
            <p className="truncate text-xs text-gray-400">{libraries.get(item.library_id)}</p>
          </Link>
        ))}
      </div>
      {(page > 1 || result.has_more) && (
        <div className="mt-4 flex items-center justify-center gap-4 text-sm text-white">
          <button className="p-3 disabled:opacity-40" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('home.pagination.prev')}</button>
          {page}
          <button className="p-3 disabled:opacity-40" disabled={!result.has_more} onClick={() => setPage(page + 1)}>{t('home.pagination.next')}</button>
        </div>
      )}
    </section>
  );
}
